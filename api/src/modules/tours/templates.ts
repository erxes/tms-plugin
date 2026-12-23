import { and, eq, getTableColumns, inArray } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { itineraries, itineraryDays, CONTENT_LANGUAGES } from '#/db/schema/catalog.ts';
import { itineraryTemplates as templates } from '#/db/schema/itineraryTemplates.ts';
import { suppliers } from '#/db/schema/operations.ts';
import { reads, writes, callsCore } from '#/orpc.ts';
import {
  conflict,
  found,
  Id,
  Name,
  Page,
  Short,
  Text,
  keyset,
  pageOf,
  searchSql,
} from '../shared.ts';
import { availableOn, checkChannel } from '../distribution/allocation.ts';
import { TemplateDay, checkDays } from './daySchema.ts';
import { checkImages } from './images.ts';
import { TemplatePhoto, writeGallery } from './itineraryGallery.ts';

const { orgId: _org, ...columns } = getTableColumns(templates);

const {
  days: _days,
  pictures: _pictures,
  notes: _notes,
  coverImageId: _cover,
  ...summary
} = columns;

const Template = createSelectSchema(templates, {
  days: z.array(TemplateDay),
  pictures: z.array(TemplatePhoto),
}).omit({ orgId: true });

const Summary = Template.omit({ days: true, pictures: true, notes: true, coverImageId: true });
const missing = 'No such itinerary template';

const list = reads(PERMISSIONS.tourManage)
  .route({ summary: 'List reusable itinerary templates for a sales channel' })
  .input(Page.extend({ channelId: Id.optional(), search: Short.optional() }))
  .output(z.object({ items: z.array(Summary), nextCursor: z.string().nullable() }))
  .handler(async ({ input, context: { tx } }) => {
    const page = keyset(templates, templates.id, [templates.createdAt], 'desc', input.cursor);

    const rows = await tx
      .select(summary)
      .from(templates)
      .where(
        and(
          availableOn(templates.channelId, input.channelId),
          searchSql(input.search, templates.name),
          page.after,
        ),
      )
      .orderBy(...page.orderBy)
      .limit(input.limit + 1);

    return pageOf(rows, input.limit);
  });

const supplierNames = async (tx: Tx, days: z.output<typeof TemplateDay>[]) => {
  const ids = new Set(days.flatMap((day) => (day.supplierId ? [day.supplierId] : [])));

  if (!ids.size) return new Map<string, string>();

  const rows = await tx
    .select({ id: suppliers.id, name: suppliers.name })
    .from(suppliers)
    .where(inArray(suppliers.id, [...ids]));

  return new Map(rows.map((row) => [row.id, row.name]));
};

export const loadTemplate = async (tx: Tx, id: string) =>
  found((await tx.select(columns).from(templates).where(eq(templates.id, id)))[0], missing);

const get = reads(PERMISSIONS.tourManage)
  .route({ summary: 'Read an itinerary template with its days and photos' })
  .input(z.object({ id: Id }))
  .output(
    Template.extend({
      days: z.array(TemplateDay.safeExtend({ supplierName: z.string().nullable() })),
    }),
  )
  .handler(async ({ input, context: { tx } }) => {
    const plan = await loadTemplate(tx, input.id);
    const names = await supplierNames(tx, plan.days);

    return {
      ...plan,
      days: plan.days.map((day) => ({
        ...day,
        supplierName: day.supplierId ? (names.get(day.supplierId) ?? null) : null,
      })),
    };
  });

const Plan = z.object({
  id: Id.optional(),
  channelId: Id.nullable().default(null),
  name: Name,
  contentLanguage: z.enum(CONTENT_LANGUAGES),
  durationDays: z.int().min(1).max(365),
  notes: Text.default(''),
  coverImageId: Id.nullable().default(null),
  days: z.array(TemplateDay).max(500),
  pictures: z
    .array(TemplatePhoto.omit({ name: true, contentType: true }))
    .max(4000)
    .default([]),
});

const save = callsCore(PERMISSIONS.tourManage)
  .route({ summary: 'Create or update a reusable itinerary without changing existing tours' })
  .input(Plan)
  .output(Template)
  .handler(async ({ input, context: { member } }) => {
    const { id, channelId, pictures, ...fields } = input;
    checkDays(fields.days, fields.durationDays);
    const seen = new Set<string>();

    for (const photo of pictures) {
      const key = `${photo.dayNumber}:${photo.fileId}`;

      if (photo.dayNumber > fields.durationDays || seen.has(key))
        throw conflict('Each photo must belong to a saved day and appear there only once');
      seen.add(key);
    }

    const images = await checkImages(member.orgId, [
      ...pictures.map((p) => p.fileId),
      ...(fields.coverImageId ? [fields.coverImageId] : []),
    ]);

    const values = {
      ...fields,
      pictures: pictures.map((p) => ({ ...p, ...found(images.get(p.fileId), 'No such file') })),
    };

    return withOrg(member.orgId, async (tx) => {
      const names = await supplierNames(tx, fields.days);

      if (fields.days.some((day) => day.supplierId && !names.has(day.supplierId)))
        throw conflict('No such supplier');

      if (id)
        return found(
          (
            await tx.update(templates).set(values).where(eq(templates.id, id)).returning(columns)
          )[0],
          missing,
        );
      await checkChannel(tx, channelId);

      return found(
        (
          await tx
            .insert(templates)
            .values({ ...values, channelId, createdBy: member.userId, orgId: member.orgId })
            .returning(columns)
        )[0],
        'The itinerary was not saved',
      );
    });
  });

const remove = writes(PERMISSIONS.tourManage)
  .route({ summary: 'Delete an itinerary template and keep existing tours' })
  .input(z.object({ id: Id }))
  .output(z.object({ id: Id }))
  .handler(async ({ input, context: { tx } }) =>
    found(
      (
        await tx.delete(templates).where(eq(templates.id, input.id)).returning({ id: templates.id })
      )[0],
      missing,
    ),
  );

export const templateProcedures = { list, get, save, remove };

/** Copy the selected plan into the new tour's first editable itinerary. */
export const copyTemplate = async (
  tx: Tx,
  member: { orgId: string; userId: string },
  tourId: string,
  template: z.infer<typeof Template>,
) => {
  const { days, notes, coverImageId, pictures } = template;

  const [row] = await tx
    .insert(itineraries)
    .values({ orgId: member.orgId, tourId, version: 1, notes, coverImageId })
    .returning({ id: itineraries.id });

  const saved = found(row, 'The itinerary was not saved');
  await tx.insert(itineraryDays).values(
    days.map((day, position) => ({
      ...day,
      position,
      orgId: member.orgId,
      itineraryId: saved.id,
    })),
  );

  if (pictures.length)
    await writeGallery(
      tx,
      member,
      saved.id,
      pictures,
      new Map(pictures.map((p) => [p.fileId, p])),
      days,
    );
};
