import { and, asc, eq, isNull } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { displayTourName } from '../tours/private-content.ts';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { publishEvent } from '#/db/outbox.ts';
import type { PluginMember } from '@erxes/plugin-sdk';
import { departures, tours } from '#/db/schema/catalog.ts';
import { listings } from '#/db/schema/distribution.ts';
import { reads, writes } from '#/orpc.ts';
import { conflict, found, Id, Percent, Short } from '../shared.ts';
import { listingColumns, loadChannel } from './allocation.ts';
import { say } from '#/sentences.ts';

const Listing = createSelectSchema(listings).omit({ orgId: true });

const Listed = Listing.extend({ tourName: z.string(), departureCode: z.string().nullable() });

const Fields = z.object({
  published: z.boolean().default(true),
  commissionPercent: Percent.nullable().default(null),
  allocation: z.int().min(0).max(100_000).nullable().default(null),
  cutoffDays: z.int().min(0).max(3650).nullable().default(null),
  externalProductId: Short.nullable().default(null),
});

const Target = z.object({ channelId: Id, tourId: Id, departureId: Id.nullable().default(null) });

const checkTarget = async (tx: Tx, target: z.infer<typeof Target>) => {
  await loadChannel(tx, target.channelId);

  const tour = found(
    (
      await tx
        .select({ id: tours.id, kind: tours.kind })
        .from(tours)
        .where(eq(tours.id, target.tourId))
    )[0],
    'No such tour',
  );

  if (tour.kind === 'private') {
    throw conflict('A private trip is never listed: copy it as a product to sell it');
  }

  if (!target.departureId) return;

  const [departure] = await tx
    .select({ tourId: departures.tourId })
    .from(departures)
    .where(eq(departures.id, target.departureId));

  if (departure?.tourId !== target.tourId) throw conflict('That departure is not of this tour');
};

const current = async (tx: Tx, target: z.infer<typeof Target>) =>
  (
    await tx
      .select(listingColumns)
      .from(listings)
      .where(
        and(
          eq(listings.channelId, target.channelId),
          eq(listings.tourId, target.tourId),
          target.departureId
            ? eq(listings.departureId, target.departureId)
            : isNull(listings.departureId),
        ),
      )
  )[0];

const list = reads(PERMISSIONS.view)
  .route({
    summary:
      'List channel listings of tours and departures, by tour name and start date, for one channel or tour',
  })
  .input(z.object({ channelId: Id.optional(), tourId: Id.optional() }))
  .output(z.array(Listed))
  .handler(async ({ input, context: { tx } }) =>
    tx
      .select({ ...listingColumns, tourName: displayTourName, departureCode: departures.code })
      .from(listings)
      .innerJoin(tours, eq(tours.id, listings.tourId))
      .leftJoin(departures, eq(departures.id, listings.departureId))
      .where(
        and(
          input.channelId ? eq(listings.channelId, input.channelId) : undefined,
          input.tourId ? eq(listings.tourId, input.tourId) : undefined,
        ),
      )
      .orderBy(asc(displayTourName), asc(departures.startDate), asc(listings.id)),
  );

type ListingRow = z.infer<typeof Listing>;

const announce = async (tx: Tx, member: PluginMember, listing: ListingRow, published: boolean) => {
  const [target] = await tx
    .select({ tourName: displayTourName, departureCode: departures.code })
    .from(tours)
    .leftJoin(departures, eq(departures.id, listing.departureId ?? ''))
    .where(eq(tours.id, listing.tourId));

  const what = [target?.tourName, target?.departureCode].filter(Boolean).join(' ');

  await publishEvent(tx, {
    orgId: member.orgId,
    type: published ? 'tms.listing.published' : 'tms.listing.unpublished',
    entityType: 'channel',
    entityId: listing.channelId,
    payload: {
      listingId: listing.id,
      channelId: listing.channelId,
      tourId: listing.tourId,
      departureId: listing.departureId,
      externalProductId: listing.externalProductId,
    },
    summary: say(published ? 'listed' : 'unlisted', { listing: what }),
    actorUserId: member.userId,
  });
};

const save = writes(PERMISSIONS.channelPublish)
  .route({
    summary:
      'List a tour or one departure on a channel, or change its listing (commission percent, allocation, cutoff days)',
  })
  .input(Target.extend(Fields.shape))
  .output(Listing)
  .handler(async ({ input, context: { tx, member } }) => {
    const { channelId, tourId, departureId, ...fields } = input;

    await checkTarget(tx, input);

    const before = await current(tx, input);

    const [saved] = before
      ? await tx
          .update(listings)
          .set(fields)
          .where(eq(listings.id, before.id))
          .returning(listingColumns)
      : await tx
          .insert(listings)
          .values({ ...fields, channelId, tourId, departureId, orgId: member.orgId })
          .returning(listingColumns);

    const listing = found(saved, 'The listing was not saved');

    if ((before?.published ?? false) !== listing.published) {
      await announce(tx, member, listing, listing.published);
    }

    return listing;
  });

const remove = writes(PERMISSIONS.channelPublish)
  .route({ summary: 'Delete a channel listing, taking it off sale' })
  .input(z.object({ id: Id }))
  .output(z.object({ id: z.string() }))
  .handler(async ({ input, context: { tx, member } }) => {
    const [removed] = await tx
      .delete(listings)
      .where(eq(listings.id, input.id))
      .returning(listingColumns);

    const listing = found(removed, 'No such listing');

    if (listing.published) await announce(tx, member, listing, false);

    return { id: listing.id };
  });

export const listingProcedures = { list, save, remove };
