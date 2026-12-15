import { and, eq, ilike, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { type Tx, uniqueViolation } from '#/db/client.ts';
import { changedFields, recordAudit } from '#/db/outbox.ts';
import { tours } from '#/db/schema/catalog.ts';
import { PROMOTION_KINDS, promotions } from '#/db/schema/promotions.ts';
import { reads, writes } from '#/orpc.ts';
import {
  conflict,
  Currency,
  Day,
  found,
  Id,
  Money,
  Page,
  pageOf,
  Short,
  sortedKeyset,
} from '../shared.ts';
import {
  loadPromotion,
  Promotion,
  PROMOTION_STATES,
  PromoCode,
  shownColumns,
  todayOf,
} from './model.ts';

const Terms = z.object({
  code: PromoCode,
  name: Short.default(''),
  kind: z.enum(PROMOTION_KINDS),
  percent: z.int().min(1).max(100).nullable().default(null),
  amount: Money.min(1).nullable().default(null),
  currency: Currency.nullable().default(null),
  validFrom: Day.nullable().default(null),
  validUntil: Day.nullable().default(null),
  usageLimit: z.int().min(1).max(1_000_000).nullable().default(null),
  perCustomerLimit: z.int().min(1).max(1000).nullable().default(null),
  minSubtotal: Money.min(1).nullable().default(null),
  tourId: Id.nullable().default(null),
  active: z.boolean().default(true),
});

type Terms = z.infer<typeof Terms>;

/** The terms with only what their kind uses, refused when they don't add up. */
const checked = async (tx: Tx, terms: Terms) => {
  const kept = {
    ...terms,
    percent: terms.kind === 'percent' ? terms.percent : null,
    amount: terms.kind === 'amount' ? terms.amount : null,
  };

  if (kept.kind === 'percent' && kept.percent === null) {
    throw conflict('Give the percent the code takes off');
  }

  if (kept.kind === 'amount' && (kept.amount === null || !kept.currency)) {
    throw conflict('Give the amount the code takes off and its currency');
  }

  if (kept.minSubtotal !== null && !kept.currency) {
    throw conflict('Give the currency of the minimum booking');
  }

  if (kept.validFrom && kept.validUntil && kept.validFrom > kept.validUntil) {
    throw conflict('The code ends before it starts');
  }

  if (kept.tourId) {
    found(
      (await tx.select({ id: tours.id }).from(tours).where(eq(tours.id, kept.tourId)))[0],
      'No such tour',
    );
  }

  return kept;
};

const codeTaken = (code: string) => (error: unknown) => {
  if (uniqueViolation(error) === 'tms_promotions_org_code_key') {
    throw conflict('Another promo code is {{code}}', { code });
  }

  throw error;
};

const list = reads(PERMISSIONS.view)
  .route({
    summary:
      "List the organisation's promo codes with their uses and state today, newest first, by state or searched",
  })
  .input(Page.extend({ state: z.enum(PROMOTION_STATES).optional(), search: Short.optional() }))
  .output(z.object({ items: z.array(Promotion), nextCursor: z.string().nullable() }))
  .handler(async ({ input, context: { tx } }) => {
    const shown = shownColumns(await todayOf(tx));

    const page = sortedKeyset(
      promotions,
      promotions.id,
      {},
      undefined,
      { keys: [promotions.createdAt], order: 'desc' },
      input.cursor,
    );

    const term = input.search && `%${input.search}%`;

    const rows = await tx
      .select(shown)
      .from(promotions)
      .where(
        and(
          input.state ? sql`${shown.state} = ${input.state}` : undefined,
          term ? or(ilike(promotions.code, term), ilike(promotions.name, term)) : undefined,
          page.after,
        ),
      )
      .orderBy(...page.orderBy)
      .limit(input.limit + 1);

    return pageOf(rows, input.limit);
  });

const get = reads(PERMISSIONS.view)
  .route({ summary: 'Get one promo code with its uses and state today' })
  .input(z.object({ id: Id }))
  .output(Promotion)
  .handler(async ({ input, context: { tx } }) => loadPromotion(tx, input.id));

const create = writes(PERMISSIONS.priceManage)
  .route({
    summary:
      'Make a promo code: a percent off, or an amount off in one currency, with optional dates, tours, minimum and use limits; writes audit',
  })
  .input(Terms)
  .output(Promotion)
  .handler(async ({ input, context: { tx, member } }) => {
    const terms = await checked(tx, input);

    const [saved] = await tx
      .insert(promotions)
      .values({ ...terms, orgId: member.orgId, createdBy: member.userId })
      .returning({ id: promotions.id })
      .catch(codeTaken(terms.code));

    const shown = await loadPromotion(tx, saved?.id ?? '');

    await recordAudit(tx, {
      orgId: member.orgId,
      userId: member.userId,
      action: 'tms.promotion.created',
      targetType: 'promotion',
      targetId: shown.id,
      targetLabel: shown.code,
      changes: terms,
    });

    return shown;
  });

const update = writes(PERMISSIONS.priceManage)
  .route({
    summary:
      "Change a promo code's terms or switch it off; a used code keeps its code and kind; bookings priced with it keep their price; writes audit",
  })
  .input(Terms.extend({ id: Id }))
  .output(Promotion)
  .handler(async ({ input: { id, ...input }, context: { tx, member } }) => {
    const before = await loadPromotion(tx, id);
    const terms = await checked(tx, input);

    if (before.uses && (terms.code !== before.code || terms.kind !== before.kind)) {
      throw conflict('A used promo code keeps its code and kind');
    }

    await tx
      .update(promotions)
      .set(terms)
      .where(eq(promotions.id, id))
      .catch(codeTaken(terms.code));

    const { uses: _uses, state: _state, ...kept } = before;

    if (changedFields(kept, terms).length) {
      await recordAudit(tx, {
        orgId: member.orgId,
        userId: member.userId,
        action: 'tms.promotion.updated',
        targetType: 'promotion',
        targetId: id,
        targetLabel: terms.code,
        changes: { before: kept, after: terms },
      });
    }

    return loadPromotion(tx, id);
  });

export const promotionProcedures = { list, get, create, update };
