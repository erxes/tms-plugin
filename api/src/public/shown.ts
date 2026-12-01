import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { payments, PriceSnapshot } from '#/db/schema/bookings.ts';
import { Detail, Listed } from '#/modules/bookings/bookings.ts';
import { Booking, Passenger } from '#/modules/bookings/model.ts';

const OFFICE_ONLY = {
  createdBy: true,
  notes: true,
  agentName: true,
  itineraryId: true,
} as const;

/** Besides the office's fields, travellers never see which channel sold it or its commission. */
const SELLER_ONLY = { ...OFFICE_ONLY, channelId: true, channelName: true } as const;

const TravellerPrice = PriceSnapshot.omit({ commissionPercent: true, commission: true });

export const PublicBooking = Booking.omit(OFFICE_ONLY);

export const PublicPayment = createSelectSchema(payments).pick({
  id: true,
  amount: true,
  paidAmount: true,
  refundedAmount: true,
  status: true,
  createdAt: true,
});

export const PublicDetail = Detail.omit({ ...OFFICE_ONLY, payments: true }).extend({
  payments: z.array(PublicPayment),
});

export const TravellerBooking = Listed.omit(SELLER_ONLY).extend({ price: TravellerPrice });

/** What a traveller sees of their booking: passengers' names, never documents or birth dates. */
export const TravellerDetail = TravellerBooking.extend({
  passengers: z.array(
    Passenger.pick({ id: true, firstName: true, lastName: true, passengerType: true }),
  ),
  addons: Detail.shape.addons,
  payments: z.array(PublicPayment),
  schedule: Detail.shape.schedule,
  holdExpiresAt: Detail.shape.holdExpiresAt,
});
