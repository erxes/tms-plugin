import { addDays, dayIn } from '#/lib/days.ts';
import { contentToken } from '../tours/review.ts';
import type { CommitmentRow } from './commitment-model.ts';
import { needsSupplierWork, requiresConfirmation } from './commitment-readiness.ts';
import type { tasks } from '#/db/schema/tasks.ts';

export const FOLLOW_UP_STATES = ['scheduled', 'due_soon', 'overdue', 'resolved'] as const;

export const FOLLOW_UP_REASONS = [
  'awaiting_confirmation',
  'partly_confirmed',
  'reconfirmation_required',
  'required_service',
  'cancellation_deadline',
] as const;

type Kind = NonNullable<(typeof tasks.$inferSelect)['followUpKind']>;

type Reason = (typeof FOLLOW_UP_REASONS)[number];

export type FollowUpDeparture = {
  id: string;
  status: string;
  startDate: string;
  endDate: string;
};

export interface FollowUpContext {
  timezone: string;
  today: string;
}

export const followUpContext = (timezone: string): FollowUpContext => ({
  timezone,
  today: dayIn(timezone),
});

export type FollowUpTerms = Pick<
  CommitmentRow,
  | 'id'
  | 'updatedAt'
  | 'status'
  | 'supplierId'
  | 'serviceId'
  | 'quantity'
  | 'confirmedQuantity'
  | 'required'
  | 'startDate'
  | 'endDate'
  | 'startTime'
  | 'endTime'
  | 'confirmBy'
  | 'cancelBy'
  | 'unit'
  | 'category'
>;

export interface FollowUpRule {
  kind: Kind;
  reason: Reason;
  day: string;
  basis: string;
}

const confirmationReason = (row: FollowUpTerms, departure: FollowUpDeparture): Reason | null => {
  if (row.status === 'requested') return 'awaiting_confirmation';

  if (row.status === 'reconfirmation_required') return 'reconfirmation_required';

  if (row.status === 'confirmed' && requiresConfirmation(row)) return 'partly_confirmed';

  return row.required && needsSupplierWork(row, departure) ? 'required_service' : null;
};

export const followUpRules = (
  row: FollowUpTerms,
  departure: FollowUpDeparture,
  { today, timezone }: FollowUpContext,
): FollowUpRule[] => {
  if (
    ['cancelled', 'completed'].includes(departure.status) ||
    departure.endDate < today ||
    row.status === 'cancelled'
  )
    return [];

  const { supplierId, serviceId, startDate, endDate, startTime, endTime, unit, category } = row;
  const terms = { supplierId, serviceId, startDate, endDate, startTime, endTime, unit, category };
  const reason = confirmationReason(row, departure);

  const fallback = [addDays(dayIn(timezone, row.updatedAt), 1), startDate, departure.startDate]
    .toSorted()
    .at(0);

  const rules: FollowUpRule[] = [];

  if (reason) {
    rules.push({
      kind: 'confirmation',
      reason,
      day: row.confirmBy ?? fallback ?? today,
      basis: contentToken({
        ...terms,
        reason,
        status: row.status,
        required: row.required,
        quantity: row.quantity,
        confirmedQuantity: row.confirmedQuantity,
        confirmBy: row.confirmBy,
        departureFrom: departure.startDate,
        departureTo: departure.endDate,
      }),
    });
  }

  if (
    row.cancelBy &&
    today <= row.endDate &&
    ['requested', 'confirmed', 'reconfirmation_required'].includes(row.status)
  ) {
    rules.push({
      kind: 'cancellation_deadline',
      reason: 'cancellation_deadline',
      day: row.cancelBy,
      basis: contentToken({ ...terms, cancelBy: row.cancelBy, quantity: row.quantity }),
    });
  }

  return rules;
};

export const followUpState = (
  day: string,
  today: string,
): Exclude<(typeof FOLLOW_UP_STATES)[number], 'resolved'> => {
  if (day < today) return 'overdue';

  return day <= addDays(today, 2) ? 'due_soon' : 'scheduled';
};

export const FOLLOW_UP_TITLES = {
  confirmation: 'Supplier confirmation follow-up',
  cancellation_deadline: 'Supplier cancellation deadline',
} as const;
