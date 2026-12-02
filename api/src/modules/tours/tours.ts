import type { PluginMember } from '@erxes/plugin-sdk';
import { compileFilter, type FilterFields } from '@erxes/plugin-sdk/filter';
import { type AnyColumn, and, eq, getTableColumns, ne, sql } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { type Tx, uniqueViolation, withOrg } from '#/db/client.ts';
import { changedFields, changedSummary, publishEvent } from '#/db/outbox.ts';
import {
  departures,
  itineraryDays,
  priceRules,
  TOUR_CODE_INDEX,
  TOUR_PRODUCT_INDEX,
  TOUR_STATUSES,
  tours,
} from '#/db/schema/catalog.ts';
import { callsCore, reads } from '#/orpc.ts';
import { listedOn } from '../distribution/allocation.ts';
import {
  CancellationPolicy,
  conflict,
  Currency,
  found,
  Id,
  listQuery,
  Name,
  Page,
  pageOf,
  PaymentTerms,
  searchSql,
  Short,
  sortedKeyset,
  Tags,
  Text,
} from '../shared.ts';
import { checkNewValues, NewValues, storeNew } from '../properties/properties.ts';
import { withTourCode } from './code.ts';
import { createProduct, productCopy, type ProductFields, updateProduct } from './product.ts';

const { orgId: _orgId, productSyncedAt: _syncedAt, ...columns } = getTableColumns(tours);

export const tourColumns = columns;

const {
  id: _dayId,
  orgId: _dayOrg,
  itineraryId: _dayItinerary,
  createdAt: _dayCreated,
  updatedAt: _dayUpdated,
  ...dayFields
} = getTableColumns(itineraryDays);

export const Tour = createSelectSchema(tours, {
  cancellationPolicy: CancellationPolicy,
  paymentTerms: PaymentTerms.nullable(),
}).omit({
  orgId: true,
  productSyncedAt: true,
});

export const TourCode = z.string().trim().min(1).max(40);

const Fields = z.object({
  code: TourCode,
  name: Name,
  category: Short.optional(),
  destination: Short.optional(),
  tourType: Short.optional(),
  durationDays: z.int().min(1).max(365),
  description: Text.optional(),
  difficulty: Short.optional(),
  minGroupSize: z.int().min(1).max(10_000).optional(),
  maxGroupSize: z.int().min(1).max(10_000).nullable().optional(),
  included: Tags.optional(),
  excluded: Tags.optional(),
  currency: Currency,
  cancellationPolicy: CancellationPolicy.optional(),
  /** Null: the organisation's terms. */
  paymentTerms: PaymentTerms.nullable().optional(),
});

export type TourRow = z.infer<typeof Tour>;

const CODE_TAKEN = 'Another tour has this code';

export const savedTaken = (code: string) => (error: unknown) => {
  const index = uniqueViolation(error);

  if (index === TOUR_CODE_INDEX) throw conflict(CODE_TAKEN, {}, { code });

  if (index === TOUR_PRODUCT_INDEX) throw conflict('Another tour has this erxes product');

  throw error;
};

export const assertCodeFree = (orgOf: string, code: string, self?: string) =>
  withOrg(orgOf, async (tx) => {
    const [other] = await tx
      .select({ id: tours.id })
      .from(tours)
      .where(and(sql`lower(${tours.code}) = lower(${code})`, self ? ne(tours.id, self) : undefined))
      .limit(1);

    if (other) throw conflict(CODE_TAKEN, {}, { code });
  });

export const loadTour = async (tx: Tx, id: string) =>
  found((await tx.select(tourColumns).from(tours).where(eq(tours.id, id)))[0], 'No such tour');

export const TOUR_FILTER = {
  'subject.name': { type: 'text', expr: tours.name },
  'subject.code': { type: 'text', expr: tours.code },
  'subject.status': { type: 'select', expr: tours.status },
  'subject.destination': { type: 'text', expr: tours.destination },
  'subject.category': { type: 'text', expr: tours.category },
  'subject.durationDays': { type: 'number', expr: tours.durationDays },
  'subject.currency': { type: 'text', expr: tours.currency },
  'subject.createdAt': { type: 'date', expr: tours.createdAt },
  'subject.createdBy': { type: 'member', expr: tours.createdBy },
} satisfies FilterFields;

export const TOUR_SORTABLE = ['name', 'code', 'days'] as const;

const TOUR_SORTS = {
  name: tours.name,
  code: tours.code,
  days: tours.durationDays,
} satisfies Record<(typeof TOUR_SORTABLE)[number], AnyColumn>;

const list = reads(PERMISSIONS.view)
  .route({
    summary:
      'List tours, newest first, by name, code or days, searched, filtered, by status and by the channel that sells them',
  })
  .input(
    Page.extend({
      ...listQuery(TOUR_SORTABLE),
      status: z.enum(TOUR_STATUSES).optional(),
      channelId: Id.optional(),
    }),
  )
  .output(z.object({ items: z.array(Tour), nextCursor: z.string().nullable() }))
  .handler(async ({ input, context: { tx, member } }) => {
    const page = sortedKeyset(
      tours,
      tours.id,
      TOUR_SORTS,
      input.sort,
      { keys: [tours.createdAt], order: 'desc' },
      input.cursor,
    );

    const rows = await tx
      .select(tourColumns)
      .from(tours)
      .where(
        and(
          searchSql(input.search, tours.name, tours.code),
          compileFilter(TOUR_FILTER, input.filter, { me: member.userId }),
          input.status ? eq(tours.status, input.status) : undefined,
          input.channelId ? listedOn(tx, input.channelId) : undefined,
          page.after,
        ),
      )
      .orderBy(...page.orderBy)
      .limit(input.limit + 1);

    return pageOf(rows, input.limit);
  });

const get = reads(PERMISSIONS.view)
  .route({ summary: 'Get one tour by id' })
  .input(z.object({ id: Id }))
  .output(Tour)
  .handler(async ({ input, context: { tx } }) => loadTour(tx, input.id));

const checkGroup = (minGroupSize: number, maxGroupSize: number | null) => {
  if (maxGroupSize !== null && minGroupSize > maxGroupSize) {
    throw conflict(
      "The smallest group ({{minGroupSize}}) can't be larger than the largest ({{maxGroupSize}})",
      { minGroupSize, maxGroupSize },
    );
  }
};

export const copyDays = async (tx: Tx, member: PluginMember, from: string, to: string) => {
  const days = await tx
    .select(dayFields)
    .from(itineraryDays)
    .where(eq(itineraryDays.itineraryId, from));

  if (days.length) {
    await tx
      .insert(itineraryDays)
      .values(days.map((day) => ({ ...day, orgId: member.orgId, itineraryId: to })));
  }
};

export const announce = (
  tx: Tx,
  member: PluginMember,
  type: 'tms.tour.created' | 'tms.tour.updated',
  tour: TourRow,
  changed: string[] = [],
) =>
  publishEvent(tx, {
    orgId: member.orgId,
    type,
    entityType: 'tour',
    entityId: tour.id,
    payload: { tourId: tour.id, code: tour.code, name: tour.name, status: tour.status, changed },
    summary:
      type === 'tms.tour.created'
        ? `Created tour ${tour.name}`
        : changedSummary(changed, tour.name),
    actorUserId: member.userId,
  });

const PRODUCT_FIELDS = ['name', 'code', 'description', 'currency'] as const;

const productChanges = (current: TourRow, fields: Partial<ProductFields>) =>
  Object.fromEntries(
    PRODUCT_FIELDS.flatMap((key) =>
      fields[key] !== undefined && fields[key] !== current[key] ? [[key, fields[key]]] : [],
    ),
  );

const create = callsCore(PERMISSIONS.tourManage)
  .route({
    summary:
      'Create a tour and its core product, picking a free code from the name and days when none is given',
  })
  .input(Fields.extend({ code: TourCode.optional(), values: NewValues.default({}) }))
  .output(Tour)
  .handler(async ({ input: { values: patch, ...typed }, context: { member } }) => {
    checkGroup(typed.minGroupSize ?? 1, typed.maxGroupSize ?? null);

    const values = await checkNewValues(member, 'tour', patch);

    return withTourCode(
      member.orgId,
      { code: typed.code, name: typed.name, days: typed.durationDays },
      async (code) => {
        await assertCodeFree(member.orgId, code);

        const product = await createProduct(member.orgId, {
          name: typed.name,
          code,
          description: typed.description,
          currency: typed.currency,
        });

        return withOrg(member.orgId, async (tx) => {
          const [saved] = await tx
            .insert(tours)
            .values({
              ...typed,
              ...productCopy(product),
              code,
              orgId: member.orgId,
              createdBy: member.userId,
            })
            .returning(tourColumns)
            .catch(savedTaken(code));

          const tour = found(saved, 'The tour was not saved');

          await announce(tx, member, 'tms.tour.created', tour);
          await storeNew(tx, member, 'tour', tour.id, values);

          return tour;
        });
      },
    );
  });

/**
 * Prices and every departure's revenue and costs count in the tour's currency, so it changes
 * only before the tour has a price or a departure. Adding either locks the tour's row (their
 * foreign key), so checking under `for update` sees every one.
 */
const assertCurrencyFree = async (tx: Tx, id: string) => {
  const [priced] = await tx
    .select({ id: priceRules.id })
    .from(priceRules)
    .where(eq(priceRules.tourId, id))
    .limit(1);

  const [scheduled] = await tx
    .select({ id: departures.id })
    .from(departures)
    .where(eq(departures.tourId, id))
    .limit(1);

  if (priced || scheduled) {
    throw conflict('The currency changes only before the tour has prices or departures');
  }
};

const update = callsCore(PERMISSIONS.tourManage)
  .route({
    summary:
      'Change a tour and sync its core product; the currency changes only before it has prices or departures',
  })
  .input(Fields.partial().extend({ id: Id }))
  .output(Tour)
  .handler(async ({ input: { id, ...fields }, context: { member } }) => {
    const recurrency = (current: TourRow) =>
      fields.currency !== undefined && fields.currency !== current.currency;

    const current = await withOrg(member.orgId, async (tx) => {
      const tour = await loadTour(tx, id);

      if (recurrency(tour)) await assertCurrencyFree(tx, id);

      return tour;
    });

    checkGroup(
      fields.minGroupSize ?? current.minGroupSize,
      fields.maxGroupSize === undefined ? current.maxGroupSize : fields.maxGroupSize,
    );

    if (fields.code !== undefined) await assertCodeFree(member.orgId, fields.code, id);

    const changes = productChanges(current, fields);

    const product =
      current.productId && Object.keys(changes).length
        ? await updateProduct(member.orgId, current.productId, changes)
        : undefined;

    return withOrg(member.orgId, async (tx) => {
      if (recurrency(current)) {
        await tx.select({ id: tours.id }).from(tours).where(eq(tours.id, id)).for('update');
        await assertCurrencyFree(tx, id);
      }

      const [saved] = await tx
        .update(tours)
        .set({ ...fields, ...(product && productCopy(product)) })
        .where(eq(tours.id, id))
        .returning(tourColumns)
        .catch(savedTaken(fields.code ?? ''));

      const tour = found(saved, 'No such tour');

      await announce(tx, member, 'tms.tour.updated', tour, changedFields(current, fields));

      return tour;
    });
  });

export const tourProcedures = { list, get, create, update };
