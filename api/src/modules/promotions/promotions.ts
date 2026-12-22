import { availableOn, checkChannel } from '../distribution/allocation.ts';
import { compileFilter } from '@erxes/plugin-sdk/filter';
import { and, eq } from 'drizzle-orm';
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
  listQuery,
  Money,
  Page,
  pageOf,
  searchSql,
  Short,
  sortedKeyset,
} from '../shared.ts';
import {
  loadPromotion,
  Promotion,
  PROMOTION_SORTABLE,
  PROMOTION_SORTS,
  PromoCode,
  promotionFilter,
  shownColumns,
  todayOf,
} from './model.ts';

const Terms = z.object({
  code: PromoCode,
  channelId: Id.nullable(),
  name: Short,
  kind: z.enum(PROMOTION_KINDS),
  percent: z.int().min(1).max(100).nullable(),
  amount: Money.min(1).nullable(),
  currency: Currency.nullable(),
  validFrom: Day.nullable(),
  validUntil: Day.nullable(),
  usageLimit: z.int().min(1).max(1_000_000).nullable(),
  perCustomerLimit: z.int().min(1).max(1000).nullable(),
  minSubtotal: Money.min(1).nullable(),
  tourId: Id.nullable(),
  active: z.boolean(),
});

type Terms = z.infer<typeof Terms>;

/** What a new code has unless it says otherwise: every tour, any day, no limits, on. */
const BLANK = {
  channelId: null,
  name: '',
  percent: null,
  amount: null,
  currency: null,
  validFrom: null,
  validUntil: null,
  usageLimit: null,
  perCustomerLimit: null,
  minSubtotal: null,
  tourId: null,
  active: true,
} satisfies Omit<Terms, 'code' | 'kind'>;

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

  await checkChannel(tx, kept.channelId);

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
      "List the organisation's promo codes with their uses and state today, searched, filtered and sorted, newest first",
  })
  .input(Page.extend({ ...listQuery(PROMOTION_SORTABLE), channelId: Id.optional() }))
  .output(z.object({ items: z.array(Promotion), nextCursor: z.string().nullable() }))
  .handler(async ({ input, context: { tx, member } }) => {
    const today = await todayOf(tx);
    const shown = shownColumns(today);

    const page = sortedKeyset(
      promotions,
      promotions.id,
      PROMOTION_SORTS,
      input.sort,
      { keys: [promotions.createdAt], order: 'desc' },
      input.cursor,
    );

    const rows = await tx
      .select(shown)
      .from(promotions)
      .where(
        and(
          availableOn(promotions.channelId, input.channelId),
          searchSql(input.search, promotions.code, promotions.name),
          compileFilter(promotionFilter(today), input.filter, { me: member.userId }),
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
  .input(Terms.partial().required({ code: true, kind: true }))
  .output(Promotion)
  .handler(async ({ input, context: { tx, member } }) => {
    const terms = await checked(tx, { ...BLANK, ...input });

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
  .input(Terms.partial().extend({ id: Id }))
  .output(Promotion)
  .handler(async ({ input: { id, ...input }, context: { tx, member } }) => {
    const before = await loadPromotion(tx, id);
    const { uses: _uses, state: _state, ...kept } = before;
    const terms = await checked(tx, Terms.parse({ ...kept, ...input }));

    if (before.uses && (terms.code !== before.code || terms.kind !== before.kind)) {
      throw conflict('A used promo code keeps its code and kind');
    }

    await tx
      .update(promotions)
      .set(terms)
      .where(eq(promotions.id, id))
      .catch(codeTaken(terms.code));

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
