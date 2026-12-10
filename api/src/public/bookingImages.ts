import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { Response } from 'express';
import { ORPCError } from '@orpc/server';
import { z } from 'zod';
import { core, unlessGone } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { logger } from '#/logger.ts';
import { Id } from '#/modules/shared.ts';
import { reachBooking, type Asking } from './access.ts';
import { bookedPhoto } from './bookedProgramme.ts';
import { BookingNumber } from './payments.ts';
import { mine } from './traveller.ts';

const GuestImage = z.object({ id: Id, fileId: Id });
const AccountImage = z.object({ number: BookingNumber, fileId: Id });

const notFound = () => new ORPCError('NOT_FOUND', { message: 'No such booking image' });

const authorizedFile = (context: Asking, params: unknown, account: boolean) =>
  withOrg(context.caller.orgId, async (tx) => {
    if (account) {
      if (!context.customer) throw new ORPCError('UNAUTHORIZED', { message: 'Sign in again' });

      const input = AccountImage.safeParse(params);

      if (!input.success) throw notFound();

      const id = await mine(
        tx,
        { customer: context.customer, channelId: context.caller.channelId },
        input.data.number,
      );

      if (!(await bookedPhoto(tx, id, input.data.fileId))) throw notFound();

      return input.data.fileId;
    }

    if (!context.caller.scopes.includes('bookings:read'))
      throw new ORPCError('FORBIDDEN', {
        message: 'This channel’s portal needs the bookings:read scope',
      });

    const input = GuestImage.safeParse(params);

    if (!input.success) throw notFound();

    await reachBooking(tx, context, input.data.id, 'read');

    if (!(await bookedPhoto(tx, input.data.id, input.data.fileId))) throw notFound();

    return input.data.fileId;
  });

/** Return the bytes after authorization. Neither a redirect nor a storage URL reaches the caller. */
export const sendBookingImage = async (
  res: Response,
  context: Asking,
  params: unknown,
  account: boolean,
) => {
  res.set('Cache-Control', 'private, no-store');
  res.set('Content-Security-Policy', "sandbox; default-src 'none'");
  res.set('X-Content-Type-Options', 'nosniff');

  try {
    const fileId = await authorizedFile(context, params, account);
    const file = await unlessGone(core.forOrg(context.caller.orgId).files.get({ id: fileId }));

    if (
      !file?.downloadUrl ||
      file.status !== 'ready' ||
      !/^image\/[a-z0-9.+-]+$/i.test(file.contentType)
    )
      throw notFound();

    const storage = await fetch(file.downloadUrl, { redirect: 'error' });

    if (!storage.ok || !storage.body) throw notFound();

    res.set('Content-Type', file.contentType);
    await pipeline(Readable.fromWeb(storage.body), res);
  } catch (error) {
    if (res.headersSent || res.destroyed) return;

    if (error instanceof ORPCError && error.status < 500) {
      res.status(error.status).json({ code: String(error.code), message: error.message });

      return;
    }

    logger.warn({ orgId: context.caller.orgId }, 'booked itinerary image unavailable');
    res.status(503).json({ code: 'SERVICE_UNAVAILABLE', message: 'Image unavailable' });
  }
};
