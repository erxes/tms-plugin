import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { payments } from '#/db/schema/bookings.ts';
import { Detail } from '#/modules/bookings/bookings.ts';
import { Booking } from '#/modules/bookings/model.ts';

const OFFICE_ONLY = {
  createdBy: true,
  notes: true,
  agentName: true,
  itineraryId: true,
} as const;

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
