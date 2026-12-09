import type { PluginMember } from '@erxes/plugin-sdk';
import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { type QuotationDay, quotationLines, quotations } from '#/db/schema/sales.ts';
import { writes } from '#/orpc.ts';
import { itineraryFor } from '../departures/departures.ts';
import { loadEnquiry, type EnquiryRow } from '../enquiries/model.ts';
import { moveEnquiry } from '../enquiries/enquiries.ts';
import { settingsOf } from '../settings/settings.ts';
import { conflict, Currency, Day, found, Id, Short, Tags, Text } from '../shared.ts';
import { daysOf } from '../tours/itineraries.ts';
import { DayInput } from '../tours/daySchema.ts';
import { loadTour } from '../tours/tours.ts';
import { inOrder } from '#/lib/sequence.ts';
import { lineCost, Markup, withMarkup } from './money.ts';
import {
  linesOf,
  loadQuotation,
  Quotation,
  quotationColumns,
  quotationLineColumns,
  type QuotationRow,
  quotationView,
} from './model.ts';

const Count = z.int().min(0).max(500);

/** A draft refuses nothing but itself: issued versions never change. */
export const loadDraft = async (tx: Tx, id: string) => {
  const quotation = await loadQuotation(tx, id, true);

  if (quotation.status !== 'draft') {
    throw conflict('An issued quotation never changes: revise it to make a new version');
  }

  return quotation;
};

/** The day fields a quotation keeps, from an itinerary's stored days. */
const asQuotationDays = (days: Awaited<ReturnType<typeof daysOf>>): QuotationDay[] =>
  days.map((day) => ({
    dayNumber: day.dayNumber,
    title: day.title,
    description: day.description,
    location: day.location,
    startTime: day.startTime,
    endTime: day.endTime,
    activities: day.activities,
    meals: day.meals,
    accommodation: day.accommodation,
    transport: day.transport,
    supplierId: day.supplierId,
    notes: day.notes,
  }));

/** The base tour's published programme, the starting point of a first option. */
const tourDays = async (tx: Tx, enquiry: EnquiryRow) => {
  if (!enquiry.tourId) return [];

  const itineraryId = await itineraryFor(tx, enquiry.tourId);

  return itineraryId ? asQuotationDays(await daysOf(tx, itineraryId)) : [];
};

/** The selling currency when none is given: the budget's, the base tour's, then the default. */
const currencyFor = async (tx: Tx, member: PluginMember, enquiry: EnquiryRow) =>
  enquiry.budgetCurrency ??
  (enquiry.tourId ? (await loadTour(tx, enquiry.tourId)).currency : null) ??
  (await settingsOf(tx, member.orgId)).defaultCurrency;

/** Sums the lines in the selling currency and prices them with the markup. */
export const retotal = async (tx: Tx, quotation: Pick<QuotationRow, 'id' | 'markupPercent'>) => {
  const lines = await linesOf(tx, quotation.id);
  // A line still waiting for its rate counts nothing yet; issuing waits for every rate.
  const costTotal = lines.reduce((sum, line) => sum + (line.costInSelling ?? 0), 0);

  const [saved] = await tx
    .update(quotations)
    .set({ costTotal, sellingTotal: withMarkup(costTotal, quotation.markupPercent) })
    .where(eq(quotations.id, quotation.id))
    .returning(quotationColumns);

  return found(saved, 'No such quotation');
};

/**
 * The lines priced again into a new selling currency. Each keeps its own amount and currency; a
 * line already in that currency counts at 1, and every other waits for a rate a member types.
 * Earlier versions keep the rates they were issued with.
 */
export const rerate = async (tx: Tx, quotationId: string, sellingCurrency: string) => {
  const lines = await linesOf(tx, quotationId);

  await inOrder(lines, (line) => {
    const same = line.currency === sellingCurrency;

    return tx
      .update(quotationLines)
      .set({
        exchangeRate: same ? '1' : null,
        costInSelling: same ? lineCost({ ...line, exchangeRate: '1', sellingCurrency }) : null,
      })
      .where(eq(quotationLines.id, line.id));
  });
};

/** A copy of another version's lines on `to`, at the rates they were entered with. */
export const copyLines = async (tx: Tx, member: PluginMember, from: string, to: string) => {
  const lines = await tx
    .select(quotationLineColumns)
    .from(quotationLines)
    .where(eq(quotationLines.quotationId, from));

  if (lines.length) {
    await tx.insert(quotationLines).values(
      lines.map(({ id: _id, quotationId: _from, ...line }) => ({
        ...line,
        orgId: member.orgId,
        quotationId: to,
      })),
    );
  }
};

/**
 * A new option on the enquiry, version 1: empty, from the base tour's programme, or a copy of
 * another version (`copyOf`) with its days, lines and terms. Taking up work moves a new enquiry
 * to in progress.
 */
const create = writes(PERMISSIONS.quotationManage)
  .route({
    summary:
      "Start a new option on an enquiry as a draft version 1: empty, from a tour's programme, or a copy of another version",
  })
  .input(
    z.object({
      enquiryId: Id,
      label: Short.default(''),
      currency: Currency.optional(),
      copyOf: Id.optional(),
    }),
  )
  .output(Quotation)
  .handler(async ({ input, context: { tx, member } }) => {
    const enquiry = await loadEnquiry(tx, input.enquiryId, true);

    if (enquiry.status === 'lost' || enquiry.status === 'booked') {
      throw conflict('This enquiry is {{status}}: it takes no new quotations', {
        status: enquiry.status,
      });
    }

    const source = input.copyOf ? await loadQuotation(tx, input.copyOf) : null;

    if (source && source.enquiryId !== enquiry.id) throw conflict('Copy an option of this enquiry');

    const currency = input.currency ?? source?.currency ?? (await currencyFor(tx, member, enquiry));

    if (!currency) throw conflict('Pick the currency the quotation sells in');

    const [last] = await tx
      .select({ option: sql<number>`coalesce(max(${quotations.option}), 0)`.mapWith(Number) })
      .from(quotations)
      .where(eq(quotations.enquiryId, enquiry.id));

    const [saved] = await tx
      .insert(quotations)
      .values({
        orgId: member.orgId,
        enquiryId: enquiry.id,
        option: (last?.option ?? 0) + 1,
        version: 1,
        label: input.label || source?.label || '',
        currency,
        validUntil: source?.validUntil ?? null,
        adults: source?.adults ?? enquiry.adults,
        children: source?.children ?? enquiry.children,
        infants: source?.infants ?? enquiry.infants,
        markupPercent: source?.markupPercent ?? '0',
        days: source ? source.days : await tourDays(tx, enquiry),
        included: source?.included ?? [],
        excluded: source?.excluded ?? [],
        customerNotes: source?.customerNotes ?? '',
        createdBy: member.userId,
      })
      .returning(quotationColumns);

    const draft = found(saved, 'The quotation was not saved');

    if (source) {
      await copyLines(tx, member, source.id, draft.id);

      if (source.currency !== currency) await rerate(tx, draft.id, currency);
    }

    if (enquiry.status === 'new') await moveEnquiry(tx, member, enquiry, 'in_progress');

    return quotationView(tx, member, await retotal(tx, draft));
  });

/** A draft's terms and programme; its lines are saved on their own. */
const update = writes(PERMISSIONS.quotationManage)
  .route({
    summary:
      "Change a draft quotation's label, travellers, currency, markup, validity, programme, inclusions and notes",
  })
  .input(
    z.object({
      id: Id,
      label: Short.optional(),
      currency: Currency.optional(),
      validUntil: Day.nullable().optional(),
      adults: Count.optional(),
      children: Count.optional(),
      infants: Count.optional(),
      markupPercent: Markup.optional(),
      days: z.array(DayInput).max(500).optional(),
      included: Tags.optional(),
      excluded: Tags.optional(),
      internalNotes: Text.optional(),
      customerNotes: Text.optional(),
    }),
  )
  .output(Quotation)
  .handler(async ({ input: { id, ...fields }, context: { tx, member } }) => {
    const draft = await loadDraft(tx, id);
    const travellers = { ...draft, ...fields };

    if (travellers.adults + travellers.children + travellers.infants < 1) {
      throw conflict('A quotation is for at least one traveller');
    }

    const [saved] = await tx
      .update(quotations)
      .set(fields)
      .where(and(eq(quotations.id, id), eq(quotations.status, 'draft')))
      .returning(quotationColumns);

    const updated = found(saved, 'No such quotation');

    if (fields.currency && fields.currency !== draft.currency) {
      await rerate(tx, id, fields.currency);
    }

    return quotationView(tx, member, await retotal(tx, updated));
  });

const removeDraft = writes(PERMISSIONS.quotationManage)
  .route({
    summary: 'Delete a draft quotation; issued versions are kept',
  })
  .input(z.object({ id: Id }))
  .output(z.object({ id: z.string() }))
  .handler(async ({ input, context: { tx } }) => {
    const draft = await loadDraft(tx, input.id);

    await tx.delete(quotations).where(eq(quotations.id, draft.id));

    return { id: draft.id };
  });

export const quotationDrafts = { create, update, removeDraft };
