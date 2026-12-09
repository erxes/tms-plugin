import { CalendarDays, Users } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { BookingView } from '../checkout/bookingView.server.ts';
import { Badge } from '../ui/badge.tsx';

const TYPE_NAMES: Record<string, string> = { adult: 'Adult', child: 'Child', infant: 'Infant' };

const STATUS: Record<string, string> = {
  confirmed: 'Confirmed',
  on_hold: 'Waiting for the company',
  pending: 'Waiting for the company',
  in_progress: 'Under way',
  completed: 'Completed',
  no_show: 'Completed',
  cancelled: 'Cancelled',
};

const PAYMENT: Record<BookingView['payment'], string> = {
  paid: 'Paid',
  part: 'Partly paid',
  pending: 'Payment in progress',
  failed: 'Payment did not go through',
  unpaid: 'Not paid yet',
};

/** The booking's money as TMS has it: nothing here is added up by the site. */
const MoneyList = ({ booking }: { booking: BookingView }) => {
  const { t } = useTranslation();

  return (
    <dl className="flex flex-col gap-2">
      <div className="flex justify-between gap-4">
        <dt className="text-muted">{t('Total')}</dt>
        <dd className="font-semibold tabular-nums">{booking.total}</dd>
      </div>
      {booking.depositRequired && (
        <div className="flex justify-between gap-4">
          <dt className="text-muted">{t('Deposit required')}</dt>
          <dd className="tabular-nums">{booking.depositRequired}</dd>
        </div>
      )}
      <div className="flex justify-between gap-4">
        <dt className="text-muted">{t('Paid')}</dt>
        <dd className="tabular-nums">{booking.paid}</dd>
      </div>
      {booking.refunded && (
        <div className="flex justify-between gap-4">
          <dt className="text-muted">{t('Refunded')}</dt>
          <dd className="tabular-nums">{booking.refunded}</dd>
        </div>
      )}
      {booking.refundDue && (
        <div className="flex justify-between gap-4">
          <dt className="font-semibold">{t('Refund due to you')}</dt>
          <dd className="tabular-nums">{booking.refundDue}</dd>
        </div>
      )}
      {booking.deposit && (
        <div className="flex justify-between gap-4">
          <dt className="text-muted">{t('Deposit still to pay')}</dt>
          <dd className="tabular-nums">{booking.deposit}</dd>
        </div>
      )}
      <div className="flex justify-between gap-4">
        <dt className="font-semibold">{t('Left to pay')}</dt>
        <dd className="font-display text-lg font-semibold tabular-nums">{booking.toPayText}</dd>
      </div>
      <div className="flex items-center justify-between gap-4">
        <dt className="text-muted">{t('Status')}</dt>
        <dd className="flex flex-wrap justify-end gap-2">
          <Badge tone={booking.status === 'cancelled' ? 'danger' : 'neutral'}>
            {t(STATUS[booking.status] ?? 'Confirmed')}
          </Badge>
          {booking.status !== 'cancelled' && (
            <Badge tone="brand">{t(PAYMENT[booking.payment])}</Badge>
          )}
        </dd>
      </div>
    </dl>
  );
};

/** The trip, who travels by name, and the money: no traveller's documents or contacts. */
export const BookingSummary = ({ booking }: { booking: BookingView & { dates: string } }) => {
  const { t } = useTranslation();

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <section
        aria-labelledby="trip-heading"
        className="flex flex-col gap-3 rounded-2xl border border-line bg-raised p-5"
      >
        <h2 id="trip-heading" className="font-semibold">
          {t('The trip')}
        </h2>
        <p className="flex items-center gap-2 text-sm">
          <CalendarDays aria-hidden className="size-4 shrink-0 text-brand-ink" />
          {booking.dates}
          {booking.durationDays && ` · ${t('{{count}} days', { count: booking.durationDays })}`}
        </p>
        <p className="flex items-start gap-2 text-sm">
          <Users aria-hidden className="mt-0.5 size-4 shrink-0 text-brand-ink" />
          <span className="flex flex-col">
            {booking.passengers.map((passenger) => (
              <span key={passenger.id}>
                {passenger.name || t('A traveller')}{' '}
                <span className="text-muted">· {t(TYPE_NAMES[passenger.type] ?? 'Adult')}</span>
              </span>
            ))}
          </span>
        </p>
      </section>
      <section
        aria-labelledby="money-heading"
        className="flex flex-col gap-2 rounded-2xl border border-line bg-raised p-5 text-sm"
      >
        <h2 id="money-heading" className="font-semibold">
          {t('Payment')}
        </h2>
        <MoneyList booking={booking} />
      </section>
    </div>
  );
};
