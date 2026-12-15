import type { PluginMember } from '@erxes/plugin-sdk';
import { eq } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { type CONTENT_LANGUAGES, departures } from '#/db/schema/catalog.ts';
import { payments } from '#/db/schema/bookings.ts';
import { PriceLine, PriceSnapshot } from '#/db/schema/price.ts';
import { bookingDetail, Detail, Listed } from '#/modules/bookings/bookings.ts';
import { Booking, Passenger } from '#/modules/bookings/model.ts';
import { BookedProgramme, bookedProgramme } from './bookedProgramme.ts';

const OFFICE_ONLY = {
  createdBy: true,
  notes: true,
  agentName: true,
  itineraryId: true,
  quotationId: true,
} as const;

/** Besides the office's fields, travellers never see which channel sold it or its commission. */
const SELLER_ONLY = { ...OFFICE_ONLY, channelId: true, channelName: true } as const;

/** The price as channels and travellers read it: the lines' words, not how the office words them. */
export const PublicPrice = PriceSnapshot.extend({
  lines: z.array(PriceLine.omit({ labelKey: true, reference: true })),
});

const TravellerPrice = PublicPrice.omit({ commissionPercent: true, commission: true });

/** A passenger as a channel sees them: no office flags for how the row is kept. */
const PublicPassenger = Passenger.omit({ travellerOnly: true, takesSeat: true });

export const PublicBooking = Booking.omit(OFFICE_ONLY).extend({ price: PublicPrice });

export const PublicPayment = createSelectSchema(payments).pick({
  id: true,
  amount: true,
  paidAmount: true,
  refundedAmount: true,
  status: true,
  createdAt: true,
});

export const PublicDetail = Detail.omit({ ...OFFICE_ONLY, payments: true }).extend({
  price: PublicPrice,
  passengers: z.array(PublicPassenger),
  payments: z.array(PublicPayment),
});

export const TravellerBooking = Listed.omit(SELLER_ONLY).extend({ price: TravellerPrice });

/**
 * What a traveller sees of their booking: passengers' names, never documents or birth dates;
 * when the trip ends, and the day-by-day itinerary of the version it runs.
 */
export const TravellerDetail = TravellerBooking.extend(BookedProgramme.shape).extend({
  endDate: z.string(),
  passengers: z.array(
    Passenger.pick({ id: true, firstName: true, lastName: true, passengerType: true }),
  ),
  addons: Detail.shape.addons,
  payments: z.array(PublicPayment),
  schedule: Detail.shape.schedule,
  holdExpiresAt: Detail.shape.holdExpiresAt,
});

/**
 * The booking as its traveller reads it: the detail, the trip's end and its itinerary, the days in
 * `language` where they are translated, else in the tour's own.
 */
export const travellerDetail = async (
  tx: Tx,
  member: PluginMember,
  id: string,
  language?: (typeof CONTENT_LANGUAGES)[number],
) => {
  const detail = await bookingDetail(tx, member, id);

  const [departure] = await tx
    .select({ endDate: departures.endDate })
    .from(departures)
    .where(eq(departures.id, detail.departureId));

  return {
    ...detail,
    endDate: departure?.endDate ?? detail.startDate,
    ...(await bookedProgramme(tx, id, language)),
  };
};
