import type { PluginMember } from '@erxes/plugin-sdk';
import { and, eq, lt, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { publishEvent, recordAudit } from '#/db/outbox.ts';
import { quotations } from '#/db/schema/sales.ts';
import { dayIn } from '#/lib/days.ts';
import { inOrder } from '#/lib/sequence.ts';
import { writes } from '#/orpc.ts';
import { moveEnquiry } from '../enquiries/enquiries.ts';
import { enquiryName, loadEnquiry } from '../enquiries/model.ts';
import { timezoneOf } from '../settings/settings.ts';
import { conflict, found, Id, Short } from '../shared.ts';
import { checkDays } from '../tours/itineraries.ts';
import { copyLines, loadDraft, retotal } from './drafts.ts';
import {
  linesOf,
  loadQuotation,
  Quotation,
  quotationColumns,
  quotationRef,
  type QuotationRow,
  quotationView,
} from './model.ts';
import { type Sentence, say } from '#/sentences.ts';

type Status = QuotationRow['status'];

type Move =
  | 'tms.quotation.issued'
  | 'tms.quotation.accepted'
  | 'tms.quotation.declined'
  | 'tms.quotation.superseded'
  | 'tms.quotation.not_selected'
  | 'tms.quotation.expired';

/** What each move says on the timeline, in a sentence core shows in the member's language. */
const SAID = {
  'tms.quotation.issued': 'quotationIssued',
  'tms.quotation.accepted': 'quotationAccepted',
  'tms.quotation.declined': 'quotationDeclined',
  'tms.quotation.superseded': 'quotationRevised',
  'tms.quotation.not_selected': 'quotationNotSelected',
  'tms.quotation.expired': 'quotationExpired',
} as const satisfies Record<Move, Sentence>;

/** Moves the quotation, and says so on the enquiry's timeline and in the audit log. */
const record = async (
  tx: Tx,
  orgId: string,
  member: PluginMember | null,
  quotation: QuotationRow,
  status: Status,
  type: Move,
  reason = '',
) => {
  const enquiry = await loadEnquiry(tx, quotation.enquiryId);
  const now = new Date();

  const [saved] = await tx
    .update(quotations)
    .set(
      status === 'issued'
        ? { status, issuedAt: now, issuedBy: member?.userId ?? null }
        : { status, decidedAt: now, decidedBy: member?.userId ?? null, declineReason: reason },
    )
    .where(eq(quotations.id, quotation.id))
    .returning(quotationColumns);

  const moved = found(saved, 'No such quotation');
  const reference = quotationRef(enquiry, moved);
  const label = `${enquiryName(enquiry)} · #${moved.option} · v${moved.version}`;

  await publishEvent(tx, {
    orgId,
    type,
    entityType: 'enquiry',
    entityId: enquiry.id,
    customerId: enquiry.customerId,
    payload: {
      enquiryId: enquiry.id,
      enquiryNumber: enquiry.number,
      quotationId: moved.id,
      option: moved.option,
      version: moved.version,
      total: moved.sellingTotal,
      currency: moved.currency,
      reason,
    },
    summary: say(SAID[type], { quotation: reference, reason: reason || '—' }),
    actorUserId: member?.userId ?? null,
  });
  await recordAudit(tx, {
    orgId,
    userId: member?.userId ?? null,
    action: type,
    targetType: 'tms.quotation',
    targetId: moved.id,
    targetLabel: label,
    changes: { status: { from: quotation.status, to: status }, ...(reason && { reason }) },
  });

  return moved;
};

const today = async (tx: Tx) => dayIn(await timezoneOf(tx));

/** Others of the enquiry in `status`, apart from `except`. */
const othersIn = (tx: Tx, quotation: QuotationRow, status: Status, sameOption: boolean) =>
  tx
    .select(quotationColumns)
    .from(quotations)
    .where(
      and(
        eq(quotations.enquiryId, quotation.enquiryId),
        eq(quotations.status, status),
        ne(quotations.id, quotation.id),
        sameOption ? eq(quotations.option, quotation.option) : undefined,
      ),
    )
    .for('update');

/**
 * Sends the draft: it needs a programme covering every day, a line, a price and a validity date
 * from today. The option's earlier issued version is superseded; the enquiry becomes quoted.
 */
const issue = writes(PERMISSIONS.quotationIssue)
  .route({
    summary:
      "Send a draft quotation to the customer: it freezes, the option's earlier issued version is superseded and the enquiry is quoted",
  })
  .input(z.object({ id: Id }))
  .output(Quotation)
  .handler(async ({ input, context: { tx, member } }) => {
    const draft = await retotal(tx, await loadDraft(tx, input.id));
    const enquiry = await loadEnquiry(tx, draft.enquiryId, true);

    if (enquiry.status === 'lost') throw conflict('Reopen the enquiry before issuing to it');

    if (!draft.days.length) throw conflict('Add the programme before issuing the quotation');

    checkDays(draft.days, Math.max(...draft.days.map((day) => day.dayNumber)));

    const lines = await linesOf(tx, draft.id);

    if (!lines.length || draft.sellingTotal <= 0) {
      throw conflict('Add the costs before issuing the quotation');
    }

    const unrated = lines.filter((line) => line.exchangeRate === null);

    if (unrated.length) {
      throw conflict(
        'Give lines {{lines}} their rate into {{currency}} before issuing: no rate is looked up',
        {
          lines: unrated.map((line) => line.position + 1).join(', '),
          currency: draft.currency,
        },
        { lines: unrated.map((line) => line.position + 1) },
      );
    }

    if (!draft.validUntil || draft.validUntil < (await today(tx))) {
      throw conflict('Give the quotation a validity date from today');
    }

    await inOrder(await othersIn(tx, draft, 'issued', true), (older) =>
      record(tx, member.orgId, member, older, 'superseded', 'tms.quotation.superseded'),
    );

    const issued = await record(tx, member.orgId, member, draft, 'issued', 'tms.quotation.issued');

    if (['new', 'in_progress'].includes(enquiry.status)) {
      await moveEnquiry(tx, member, enquiry, 'quoted');
    }

    return quotationView(tx, member, issued);
  });

/** The option's next version as a draft, copied from this one; this one stays as it was. */
const revise = writes(PERMISSIONS.quotationManage)
  .route({
    summary:
      'Start the next version of an issued, declined or expired quotation as a draft copy; the original stays as it was',
  })
  .input(z.object({ id: Id }))
  .output(Quotation)
  .handler(async ({ input, context: { tx, member } }) => {
    const source = await loadQuotation(tx, input.id, true);

    if (!['issued', 'declined', 'expired'].includes(source.status)) {
      throw conflict(
        'Only an issued, declined or expired quotation is revised',
        {},
        {
          status: source.status,
        },
      );
    }

    const [latest] = await tx
      .select({ version: sql<number>`max(${quotations.version})`.mapWith(Number) })
      .from(quotations)
      .where(and(eq(quotations.enquiryId, source.enquiryId), eq(quotations.option, source.option)));

    if ((latest?.version ?? 0) !== source.version) throw conflict('Revise the latest version');

    const { id: _id, createdAt: _c, updatedAt: _u, ...content } = source;

    const [saved] = await tx
      .insert(quotations)
      .values({
        ...content,
        orgId: member.orgId,
        version: source.version + 1,
        status: 'draft',
        issuedAt: null,
        issuedBy: null,
        decidedAt: null,
        decidedBy: null,
        declineReason: '',
        createdBy: member.userId,
      })
      .returning(quotationColumns);

    const draft = found(saved, 'The quotation was not saved');

    await copyLines(tx, member, source.id, draft.id);

    return quotationView(tx, member, await retotal(tx, draft));
  });

/** The issued quotation, locked; deciding it needs it still open and still valid. */
const loadIssued = async (tx: Tx, id: string) => {
  const quotation = await loadQuotation(tx, id, true);

  if (quotation.status !== 'issued') {
    throw conflict('This quotation is {{status}}, not waiting for an answer', {
      status: quotation.status,
    });
  }

  return quotation;
};

/**
 * The customer took it. It never changes again; the enquiry's other open options are not
 * selected (the customer didn't decline them), and the enquiry is accepted, ready to book.
 */
const accept = writes(PERMISSIONS.quotationIssue)
  .route({
    summary:
      "Record that the customer accepted an issued quotation: the enquiry's other open options are not selected and it is ready to book",
  })
  .input(z.object({ id: Id }))
  .output(Quotation)
  .handler(async ({ input, context: { tx, member } }) => {
    const quotation = await loadIssued(tx, input.id);
    const enquiry = await loadEnquiry(tx, quotation.enquiryId, true);

    if (enquiry.status === 'lost') throw conflict('Reopen the enquiry before accepting for it');

    if (quotation.validUntil && quotation.validUntil < (await today(tx))) {
      throw conflict('This quotation expired on {{day}}: revise it', {
        day: quotation.validUntil,
      });
    }

    await inOrder(await othersIn(tx, quotation, 'issued', false), (other) =>
      record(tx, member.orgId, member, other, 'not_selected', 'tms.quotation.not_selected'),
    );

    const accepted = await record(
      tx,
      member.orgId,
      member,
      quotation,
      'accepted',
      'tms.quotation.accepted',
    );

    await moveEnquiry(tx, member, enquiry, 'accepted');

    return quotationView(tx, member, accepted);
  });

const decline = writes(PERMISSIONS.quotationIssue)
  .route({
    summary: 'Record that the customer declined an issued quotation, with the reason',
  })
  .input(z.object({ id: Id, reason: Short.min(1) }))
  .output(Quotation)
  .handler(async ({ input, context: { tx, member } }) => {
    const quotation = await loadIssued(tx, input.id);

    return quotationView(
      tx,
      member,
      await record(
        tx,
        member.orgId,
        member,
        quotation,
        'declined',
        'tms.quotation.declined',
        input.reason,
      ),
    );
  });

/** Issued quotations past their validity date, by the organisation's calendar, expire. */
export const expireQuotations = (orgId: string) =>
  withOrg(orgId, async (tx) => {
    const due = await tx
      .select(quotationColumns)
      .from(quotations)
      .where(and(eq(quotations.status, 'issued'), lt(quotations.validUntil, await today(tx))))
      .for('update');

    await inOrder(due, (quotation) =>
      record(tx, orgId, null, quotation, 'expired', 'tms.quotation.expired'),
    );

    return due.length;
  });

export const quotationLifecycle = { issue, revise, accept, decline };
