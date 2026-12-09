import { CalendarDays, Clock, Users } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '../ui/button.tsx';
import { Counter } from './Counter.tsx';
import { seatsOf } from './forms.ts';
import type { Counts } from './jar.server.ts';
import type { CheckoutPage } from './page.server.ts';
import { ProblemNote } from './ProblemNote.tsx';
import type { Problem } from './views.server.ts';

/** The date chosen, how long the trip lasts, and the seats TMS says are left. */
const DepartureFacts = ({
  page,
  seatsLeft,
}: {
  page: CheckoutPage;
  seatsLeft: number | undefined;
}) => {
  const { t } = useTranslation();
  const { departure, tour } = page;

  return (
    <dl className="flex flex-col gap-3 rounded-2xl bg-sunken p-4 text-sm sm:flex-row sm:flex-wrap sm:gap-x-8">
      <div>
        <dt className="sr-only">{t('Dates')}</dt>
        <dd className="flex items-center gap-2 font-medium">
          <CalendarDays aria-hidden className="size-4 shrink-0 text-brand-ink" />
          {departure.dates}
        </dd>
      </div>
      <div>
        <dt className="sr-only">{t('Length')}</dt>
        <dd className="flex items-center gap-2">
          <Clock aria-hidden className="size-4 shrink-0 text-brand-ink" />
          {t('{{count}} days', { count: tour.durationDays })}
        </dd>
      </div>
      <div>
        <dt className="sr-only">{t('Seats')}</dt>
        <dd className="flex items-center gap-2">
          <Users aria-hidden className="size-4 shrink-0 text-brand-ink" />
          {t('{{count}} seats left', { count: seatsLeft ?? departure.seats })}
        </dd>
      </div>
    </dl>
  );
};

/**
 * Step 1: the date chosen on the tour, and how many travel. Seats are held only once TMS has
 * priced the group, so a group it can't price never takes seats from others.
 */
export const CountsStep = ({
  page,
  counts,
  onCounts,
  onContinue,
  busy,
  problem,
  seatsLeft,
}: {
  page: CheckoutPage;
  counts: Counts;
  onCounts: (counts: Counts) => void;
  onContinue: () => void;
  busy: boolean;
  problem: Problem | null;
  seatsLeft: number | undefined;
}) => {
  const { t } = useTranslation();
  const { departure, tour, rules } = page;
  const seats = seatsOf(counts, rules.infantsTakeSeats);
  const most = Math.min(seatsLeft ?? departure.seats, tour.maxGroupSize ?? 60);
  const room = most - seats;
  const set = (kind: keyof Counts) => (value: number) => onCounts({ ...counts, [kind]: value });

  return (
    <div className="flex flex-col gap-6">
      <DepartureFacts page={page} seatsLeft={seatsLeft} />
      <div className="flex flex-col divide-y divide-line rounded-2xl border border-line bg-raised px-5">
        <Counter
          label={t('Adults')}
          value={counts.adults}
          min={1}
          max={counts.adults + Math.max(room, 0)}
          onChange={set('adults')}
          disabled={busy}
        />
        <Counter
          label={t('Children')}
          value={counts.children}
          min={0}
          max={counts.children + Math.max(room, 0)}
          onChange={set('children')}
          disabled={busy}
        />
        <Counter
          label={t('Infants')}
          hint={rules.infantsTakeSeats ? t('Each takes a seat') : t('They take no seat')}
          value={counts.infants}
          min={0}
          max={rules.infantsTakeSeats ? counts.infants + Math.max(room, 0) : 60}
          onChange={set('infants')}
          disabled={busy}
        />
      </div>
      {tour.minGroupSize > 1 && (
        <p className="text-sm text-muted">
          {t('This tour runs for groups of {{count}} or more.', { count: tour.minGroupSize })}
        </p>
      )}
      {problem && <ProblemNote problem={problem} seats={seatsLeft} />}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted sm:max-w-sm">
          {t(
            'Next we hold your seats while you finish, and work out your group’s exact total. You see it before you book.',
          )}
        </p>
        <Button
          type="button"
          variant="accent"
          size="lg"
          wrap
          disabled={busy || seats < 1 || room < 0}
          onClick={onContinue}
        >
          {busy ? t('Holding your seats…') : t('Hold seats and continue')}
        </Button>
      </div>
    </div>
  );
};
