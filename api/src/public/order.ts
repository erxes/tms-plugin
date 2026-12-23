import { ORPCError } from '@orpc/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { bookings } from '#/db/schema/bookings.ts';
import { CreateInput } from '#/modules/bookings/create.ts';
import { IdempotencyKey } from '#/modules/bookings/holds.ts';
import { bookingColumns, PassengerInput } from '#/modules/bookings/model.ts';
import { bookingRequest } from '#/modules/bookings/retry.ts';
import { Phone } from '#/modules/shared.ts';
import type { Asking } from './access.ts';
import { PaymentDue } from '#/modules/bookings/schedule.ts';
import { PublicBooking } from './shown.ts';

/** A channel's idempotency keys never meet another channel's. */
export const keyed = (channelId: string, key: string | undefined) =>
  key === undefined ? undefined : `${channelId}:${key}`;

/** A traveller types it on a website, so it has to read as a phone number, or be empty. */
const TypedPhone = z
  .string()
  .trim()
  .pipe(z.union([z.literal(''), Phone]));

/** What a website sends to book: the contact and the passengers. */
export const Order = CreateInput.pick({
  contactName: true,
  contactEmail: true,
  externalReference: true,
  notes: true,
  addons: true,
  promoCode: true,
}).extend({
  contactPhone: TypedPhone.default(''),
  passengers: z
    .array(PassengerInput.omit({ travellerOnly: true }).extend({ phone: TypedPhone.optional() }))
    .min(1)
    .max(500),
  idempotencyKey: IdempotencyKey.optional(),
});

/**
 * The booking a create made, with its payment schedule; `accessKey` is the guest's key, for a
 * guest's browser or app only.
 */
export const MadeBooking = PublicBooking.extend({
  /** What is due by when; a new booking's first row is what to pay now. */
  schedule: z.array(PaymentDue),
  accessKey: z.string().nullable().meta({
    description:
      'The guest’s key to this booking, sent back as X-Booking-Key; only to a browser or app that is not signed in. Keep it: it is shown with each retry of this create, and never again.',
  }),
});

/** The CRM booker is the signed-in traveller, else found or added by the contact's details. */
export const orderOf = (
  { caller, customer }: Pick<Asking, 'caller' | 'customer'>,
  order: z.infer<typeof Order> & { departureId: string; holdId?: string; hold?: boolean },
) =>
  bookingRequest(
    CreateInput.parse({
      ...order,
      customerId: customer?.customerId ?? null,
      channelId: caller.channelId,
      idempotencyKey: keyed(caller.channelId, order.idempotencyKey),
    }),
    JSON.stringify(['portal', caller.portalId, caller.server]),
  );

export const stored = async (tx: Tx, id: string) => {
  const [row] = await tx.select(bookingColumns).from(bookings).where(eq(bookings.id, id));

  if (!row) throw new ORPCError('NOT_FOUND', { message: 'No such booking' });

  return row;
};
