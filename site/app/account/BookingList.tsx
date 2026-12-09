import { CalendarDays, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Badge, type Tone } from '../ui/badge.tsx';
import { EmptyState } from '../ui/states.tsx';
import type { When } from './bookings.server.ts';

export interface ListedBooking {
  number: string;
  tourName: string;
  startsOn: string;
  status: string;
  when: When;
  payment: 'paid' | 'part' | 'unpaid' | 'none';
  total: string;
  toPay: string | null;
}

const STATUS: Record<string, { tone: Tone; label: string }> = {
  confirmed: { tone: 'success', label: 'Confirmed' },
  on_hold: { tone: 'warning', label: 'Waiting for the company' },
  pending: { tone: 'warning', label: 'Waiting for the company' },
  in_progress: { tone: 'brand', label: 'Under way' },
  completed: { tone: 'neutral', label: 'Completed' },
  no_show: { tone: 'neutral', label: 'Completed' },
  cancelled: { tone: 'danger', label: 'Cancelled' },
};

const PAYMENT = {
  paid: { tone: 'success', label: 'Paid' },
  part: { tone: 'warning', label: 'Partly paid' },
  unpaid: { tone: 'neutral', label: 'Not paid yet' },
} as const;

export const TABS: { when: When; label: string; empty: string }[] = [
  { when: 'upcoming', label: 'Upcoming', empty: 'No trips ahead yet.' },
  { when: 'past', label: 'Past', empty: 'No past trips yet.' },
  { when: 'cancelled', label: 'Cancelled', empty: 'No cancelled bookings.' },
];

/** The tabs over the list: links in the address, so each works without scripts and comes back. */
export const ListTabs = ({ current, counts }: { current: When; counts: Record<When, number> }) => {
  const { t } = useTranslation();

  return (
    <nav aria-label={t('Bookings')}>
      <ul className="flex flex-wrap gap-1">
        {TABS.map((tab) => (
          <li key={tab.when}>
            <Link
              to={tab.when === 'upcoming' ? '.' : `?show=${tab.when}`}
              aria-current={tab.when === current ? 'page' : undefined}
              className={`flex items-center gap-2 rounded-full px-4 py-2 text-sm whitespace-nowrap ${
                tab.when === current
                  ? 'bg-ink font-semibold text-surface'
                  : 'bg-sunken text-ink hover:bg-line'
              }`}
            >
              {t(tab.label)}
              <span className="tabular-nums opacity-80">{counts[tab.when]}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
};

/** The traveller's bookings of one group, each opening its own page. */
export const BookingList = ({
  bookings,
  when,
  language,
}: {
  bookings: ListedBooking[];
  when: When;
  language: string;
}) => {
  const { t } = useTranslation();
  const shown = bookings.filter((booking) => booking.when === when);
  const empty = TABS.find((tab) => tab.when === when)?.empty ?? '';

  if (!shown.length) {
    return <EmptyState title={t(empty)} text={t('Bookings you make while signed in show here.')} />;
  }

  return (
    <ul className="flex flex-col gap-3">
      {shown.map((booking) => {
        const status = STATUS[booking.status] ?? { tone: 'neutral' as const, label: 'Confirmed' };
        const payment = booking.payment === 'none' ? null : PAYMENT[booking.payment];

        return (
          <li key={booking.number}>
            <Link
              to={`/${language}/account/bookings/${encodeURIComponent(booking.number)}`}
              className="flex flex-col gap-3 rounded-2xl border border-line bg-raised p-5 hover:border-line-strong sm:flex-row sm:items-center"
            >
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="truncate font-semibold">{booking.tourName}</span>
                <span className="flex flex-wrap items-center gap-x-2 text-sm text-muted">
                  <CalendarDays aria-hidden className="size-4 shrink-0" />
                  <span>{booking.startsOn}</span>
                  <span className="whitespace-nowrap">
                    · <span className="font-mono">{booking.number}</span>
                  </span>
                </span>
                <span className="flex flex-wrap gap-2">
                  <Badge tone={status.tone}>{t(status.label)}</Badge>
                  {payment && <Badge tone={payment.tone}>{t(payment.label)}</Badge>}
                </span>
              </span>
              <span className="flex items-end justify-between gap-4 border-t border-line pt-3 sm:flex-col sm:border-t-0 sm:pt-0">
                <span className="flex min-w-0 flex-col text-sm sm:items-end sm:text-right">
                  <span className="font-semibold whitespace-nowrap tabular-nums">
                    {booking.total}
                  </span>
                  {booking.toPay && (
                    <span className="text-muted">
                      {t('{{amount}} left to pay', { amount: booking.toPay })}
                    </span>
                  )}
                </span>
                <span className="flex shrink-0 items-center gap-1 text-sm font-medium text-brand-ink">
                  {t('View details')}
                  <ChevronRight aria-hidden className="size-4" />
                </span>
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
};
