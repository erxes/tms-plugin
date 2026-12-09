import { createHash } from 'node:crypto';
import { ORPCError } from '@orpc/server';
import { and, arrayContains, eq } from 'drizzle-orm';
import { z } from 'zod';
import { type Tx, withOrg } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { channels, tours } from '#/db/schema/catalog.ts';
import { enquiries } from '#/db/schema/sales.ts';
import { dayIn } from '#/lib/days.ts';
import { logger } from '#/logger.ts';
import { resolveCustomer, splitName } from '#/modules/customers/link.ts';
import { lockEnquiryNumber, saveEnquiry } from '#/modules/enquiries/enquiries.ts';
import { timezoneOf } from '#/modules/settings/settings.ts';
import { Day, Id, Short } from '#/modules/shared.ts';
import type { Caller } from './caller.ts';
import { sold } from './catalog.ts';
import { callsCore } from './orpc.ts';

const Phone = z
  .string()
  .trim()
  .max(40)
  .regex(/^\+?[0-9() .-]+$/)
  .transform((phone) => phone.replace(/[() .-]/g, ''))
  .pipe(z.string().regex(/^\+?\d{6,15}$/));

const EnquiryInput = z
  .object({
    tourId: Id,
    requestId: z.uuid(),
    name: Short.min(1),
    email: z
      .email()
      .max(254)
      .transform((email) => email.toLowerCase())
      .optional(),
    phone: Phone.optional(),
    travelDate: Day.optional(),
    travellers: z.int().min(1).max(500),
    message: z.string().trim().max(1000).default(''),
  })
  .strict()
  .refine(({ email, phone }) => Boolean(email || phone), {
    path: ['email'],
    message: 'Give an email address or phone number',
  });

export const acceptsEnquiries = (caller: Caller) =>
  caller.server &&
  caller.scopes.includes('catalog:read') &&
  caller.scopes.includes('enquiries:write');

export const isEnquiryTour = (tour: {
  market: string | null;
  scheduling: string;
  pricingMode: string;
}) =>
  tour.market !== null && (tour.scheduling === 'on_request' || tour.pricingMode === 'on_request');

const tourFor = async (tx: Tx, caller: Caller, tourId: string) => {
  const [tour] = await tx
    .select({
      market: tours.market,
      scheduling: tours.scheduling,
      pricingMode: tours.pricingMode,
      durationDays: tours.durationDays,
    })
    .from(tours)
    .innerJoin(channels, eq(channels.id, caller.channelId))
    .where(
      and(
        eq(tours.id, tourId),
        sold(tx, caller.channelId),
        eq(channels.portalId, caller.portalId),
        eq(channels.active, true),
        arrayContains(channels.portalScopes, ['catalog:read', 'enquiries:write']),
      ),
    );

  if (!tour?.market || !isEnquiryTour(tour))
    throw new ORPCError('NOT_FOUND', { message: 'No such enquiry tour' });

  return { market: tour.market, durationDays: tour.durationDays };
};

const alreadySent = async (tx: Tx, channelId: string, requestId: string, hash: string) => {
  const [row] = await tx
    .select({ hash: enquiries.websiteRequestHash })
    .from(enquiries)
    .where(and(eq(enquiries.channelId, channelId), eq(enquiries.websiteRequestId, requestId)));

  if (row && row.hash !== hash) {
    throw new ORPCError('CONFLICT', {
      message: 'This enquiry was already sent with different details',
    });
  }

  return Boolean(row);
};

const accept = { received: true } as const;

const create = callsCore('catalog:read', 'enquiries:write')
  .route({
    method: 'POST',
    path: '/enquiries',
    summary: 'Send an enquiry for a published on-request tour listed on this website portal',
    tags: ['Enquiries'],
  })
  .input(EnquiryInput)
  .output(z.object({ received: z.literal(true) }))
  .handler(async ({ input, context: { caller, member } }) => {
    if (!acceptsEnquiries(caller))
      throw new ORPCError('FORBIDDEN', { message: 'A website server is required' });

    const { orgId, channelId, portalId } = caller;
    const { tourId, requestId, name, email, phone, travelDate, travellers, message } = input;

    const hash = createHash('sha256')
      .update(
        JSON.stringify([portalId, tourId, name, email, phone, travelDate, travellers, message]),
      )
      .digest('hex');

    const duplicate = await withOrg(orgId, async (tx) => {
      if (await alreadySent(tx, channelId, requestId, hash)) return true;

      await tourFor(tx, caller, tourId);

      if (travelDate && travelDate < dayIn(await timezoneOf(tx))) {
        throw new ORPCError('BAD_REQUEST', { message: 'The preferred travel date has passed' });
      }

      return false;
    });

    if (duplicate) return accept;

    const customer = await resolveCustomer(orgId, { ...splitName(name), email, phone }).catch(
      (error: unknown) => {
        logger.warn(
          { orgId, channelId, code: error instanceof ORPCError ? error.code : undefined },
          'website enquiry contact resolution failed',
        );

        throw new ORPCError('SERVICE_UNAVAILABLE', { message: 'Try again shortly' });
      },
    );

    return withOrg(orgId, async (tx) => {
      await lockEnquiryNumber(tx);

      if (await alreadySent(tx, channelId, requestId, hash)) return accept;

      const tour = await tourFor(tx, caller, tourId);

      const enquiry = await saveEnquiry(tx, member, customer, {
        contactName: name,
        contactEmail: email,
        contactPhone: phone,
        channelId,
        tourId,
        websiteRequestId: requestId,
        websiteRequestHash: hash,
        market: tour.market,
        durationDays: tour.durationDays,
        adults: travellers,
        travelFrom: travelDate,
        specialRequests: message,
      });

      await recordAudit(tx, {
        orgId,
        userId: member.userId,
        action: 'tms.enquiry.created',
        targetType: 'tms.enquiry',
        targetId: enquiry.id,
        metadata: { channelId, portalId, tourId },
      });

      return accept;
    });
  });

export const publicEnquiries = { create };
