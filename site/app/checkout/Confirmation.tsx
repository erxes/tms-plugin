import { CircleCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Badge, type Tone } from '../ui/badge.tsx';
import type { BookingView } from './bookingView.server.ts';

const PAYMENT: Record<BookingView['payment'], { tone: Tone; label: string }> = {
  paid: { tone: 'success', label: 'Paid' },
  part: { tone: 'warning', label: 'Partly paid' },
  pending: { tone: 'warning', label: 'Payment in progress' },
  failed: { tone: 'danger', label: 'Payment did not go through' },
  unpaid: { tone: 'neutral', label: 'Not paid yet' },
};

const STATUS: Record<string, string> = {
  confirmed: 'Confirmed',
  on_hold: 'Waiting for the company',
  pending: 'Waiting for the company',
  in_progress: 'Under way',
  completed: 'Completed',
  cancelled: 'Cancelled',
  no_show: 'Completed',
};

const TYPE_NAMES: Record<string, string> = { adult: 'Adult', child: 'Child', infant: 'Infant' };

/**
 * The booking as TMS has it: its reference, trip, travellers by name, and where its payment
 * stands. No passport, birth date or contact detail of a traveller shows here.
 */
export const Confirmation = ({ booking }: { booking: BookingView }) => {
  const { t } = useTranslation();
  const payment = PAYMENT[booking.payment];

  return (
    <section
      aria-labelledby="booking-heading"
      className="flex flex-col gap-5 rounded-2xl border border-line bg-raised p-6"
    >
      <div className="flex items-start gap-3">
        <CircleCheck aria-hidden className="mt-1 size-6 shrink-0 text-success" />
        <div className="flex min-w-0 flex-col gap-1">
          <h2 id="booking-heading" className="font-display text-2xl font-semibold">
            {booking.status === 'cancelled'
              ? t('This booking is cancelled')
              : t('Your booking is made')}
          </h2>
          <p className="text-sm text-muted">{t('Keep your reference: the company asks for it.')}</p>
        </div>
      </div>
      <dl className="grid gap-4 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-muted">{t('Reference')}</dt>
          <dd className="font-mono text-lg font-semibold tracking-wide">{booking.number}</dd>
        </div>
        <div>
          <dt className="text-muted">{t('Status')}</dt>
          <dd className="font-medium">{t(STATUS[booking.status] ?? 'Confirmed')}</dd>
        </div>
        <div>
          <dt className="text-muted">{t('Tour')}</dt>
          <dd className="font-medium">{booking.tourName}</dd>
        </div>
        <div>
          <dt className="text-muted">{t('Starts')}</dt>
          <dd className="font-medium">
            {booking.startsOn}
            {booking.durationDays && ` · ${t('{{count}} days', { count: booking.durationDays })}`}
          </dd>
        </div>
        <div className="sm:col-span-2">
          <dt className="text-muted">{t('Travellers')}</dt>
          <dd>
            <ul className="flex flex-col gap-0.5">
              {booking.passengers.map((passenger) => (
                <li key={passenger.id}>
                  {passenger.name || t('A traveller')}{' '}
                  <span className="text-muted">· {t(TYPE_NAMES[passenger.type] ?? 'Adult')}</span>
                </li>
              ))}
            </ul>
          </dd>
        </div>
      </dl>
      <dl className="flex flex-col gap-2 border-t border-line pt-4 text-sm">
        <div className="flex justify-between gap-4">
          <dt className="text-muted">{t('Total')}</dt>
          <dd className="font-semibold tabular-nums">{booking.total}</dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-muted">{t('Paid')}</dt>
          <dd className="tabular-nums">{booking.paid}</dd>
        </div>
        <div className="flex items-center justify-between gap-4">
          <dt className="font-semibold">{t('Left to pay')}</dt>
          <dd className="font-display text-xl font-semibold tabular-nums">{booking.toPayText}</dd>
        </div>
        <div className="flex items-center justify-between gap-4">
          <dt className="text-muted">{t('Payment')}</dt>
          <dd>
            <Badge tone={payment.tone}>{t(payment.label)}</Badge>
          </dd>
        </div>
      </dl>
    </section>
  );
};
