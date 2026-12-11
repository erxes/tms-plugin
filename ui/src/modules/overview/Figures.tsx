import { IconAlertTriangle, IconCalendarEvent, IconMap2, IconUsers } from '@tabler/icons-react';
import { cn, Skeleton, useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Stat } from '~/components/Page.tsx';
import { SEAT_FILLS, ShareBar } from '~/components/ShareBar.tsx';
import { Lead, percent, Row, Tile } from '~/components/Tile.tsx';
import type { Outputs } from '~/lib/api.ts';
import { useAccess } from '~/lib/access.tsx';
import { label, money } from '~/lib/format.ts';
import { BOOKING_STATUSES } from '~/lib/options.ts';

type Overview = Outputs['reports']['overview'];

/** A figure, or its placeholder while the period loads. */
const Figure = ({ value }: { value: number | undefined }) => {
  const fmt = useFormat();

  return value === undefined ? <Skeleton className="mt-1 h-6 w-12" /> : fmt.number(value);
};

/** The period's headline figures; each opens the list behind it. */
export const Kpis = ({ data }: { data: Overview | undefined }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const attention = Boolean(data && (data.openIncidents > 0 || data.overdueTasks > 0));

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Stat
        icon={IconMap2}
        tone="info"
        label={t('Published tours')}
        value={<Figure value={data?.activeTours} />}
        to="/tms/tours"
      />
      <Stat
        icon={IconCalendarEvent}
        tone="info"
        label={t('Departures')}
        value={<Figure value={data?.departures} />}
        hint={
          data &&
          t('{{soldOut}} sold out, {{ready}} ready', { soldOut: data.soldOut, ready: data.ready })
        }
        to="/tms/departures"
      />
      <Stat
        icon={IconUsers}
        tone="success"
        label={t('Passengers')}
        value={<Figure value={data?.passengers} />}
        hint={data && t('{{count}} seats held', { count: data.heldSeats })}
        to={can('tms.booking.view') ? '/tms/bookings' : undefined}
      />
      <Stat
        icon={IconAlertTriangle}
        tone={attention ? 'danger' : 'neutral'}
        label={t('Open incidents')}
        value={<Figure value={data?.openIncidents} />}
        hint={
          data && (
            <span className={cn(data.overdueTasks > 0 && 'font-medium text-destructive-text')}>
              {t('{{count}} tasks overdue', { count: data.overdueTasks })}
            </span>
          )
        }
        to="/tms/operations"
      />
    </div>
  );
};

const Seats = ({ data }: { data: Overview }) => {
  const { t } = useTranslation('tms');
  const fmt = useFormat();
  const free = Math.max(data.capacity - data.passengers - data.heldSeats, 0);

  const parts = [
    { key: 'sold', name: t('Sold'), value: data.passengers, fill: SEAT_FILLS.sold },
    { key: 'held', name: t('Held'), value: data.heldSeats, fill: SEAT_FILLS.held },
    { key: 'free', name: t('Free'), value: free, fill: SEAT_FILLS.free },
  ];

  return (
    <Tile title={t('Seats')} aside={t('{{count}} seats', { count: data.capacity })}>
      <Lead
        value={`${percent(data.passengers, data.capacity)}%`}
        caption={t('{{sold}} of {{capacity}} seats sold', {
          sold: fmt.number(data.passengers),
          capacity: fmt.number(data.capacity),
        })}
      />
      <ShareBar parts={parts} total={data.capacity} />
      {parts.map((part) => (
        <Row
          key={part.key}
          fill={part.fill}
          name={part.name}
          value={fmt.number(part.value)}
          share={percent(part.value, data.capacity)}
        />
      ))}
    </Tile>
  );
};

const BOOKING_FILLS: Record<(typeof BOOKING_STATUSES)[number], string> = {
  pending: 'bg-muted-foreground/50',
  on_hold: 'bg-warning',
  confirmed: 'bg-success',
  in_progress: 'bg-info',
  completed: 'bg-primary',
  cancelled: 'bg-destructive',
  no_show: 'bg-destructive/50',
};

const Bookings = ({ data }: { data: Overview }) => {
  const { t } = useTranslation('tms');
  const fmt = useFormat();

  const parts = BOOKING_STATUSES.map((status) => ({
    key: status,
    value: data.bookingsByStatus[status] ?? 0,
    fill: BOOKING_FILLS[status],
  })).filter((part) => part.value > 0);

  const total = parts.reduce((sum, part) => sum + part.value, 0);

  return (
    <Tile title={t('Bookings')}>
      {total ? (
        <>
          <Lead value={fmt.number(total)} caption={t('Bookings in this period')} />
          <ShareBar parts={parts} total={total} />
          {parts.map((part) => (
            <Row
              key={part.key}
              fill={part.fill}
              name={label(part.key)}
              value={fmt.number(part.value)}
              share={percent(part.value, total)}
            />
          ))}
        </>
      ) : (
        <p className="text-sm text-muted-foreground">{t('No bookings in this period')}</p>
      )}
    </Tile>
  );
};

/** Revenue, cost and margin per currency; only members who may see costs get `money`. */
const Money = ({ rows }: { rows: NonNullable<Overview['money']> }) => {
  const { t } = useTranslation('tms');

  return (
    <Tile title={t('Margin')}>
      {rows.length ? (
        rows.map((row) => (
          <div key={row.currency} className="flex flex-col gap-3">
            <Lead
              value={money(row.margin, row.currency)}
              caption={t('{{share}}% of revenue', { share: percent(row.margin, row.revenue) })}
            />
            <ShareBar
              parts={[
                { key: 'cost', value: row.cost, fill: 'bg-warning' },
                { key: 'margin', value: Math.max(row.margin, 0), fill: 'bg-success' },
              ]}
              total={Math.max(row.revenue, row.cost)}
            />
            <Row name={t('Revenue')} value={money(row.revenue, row.currency)} />
            <Row fill="bg-warning" name={t('Cost')} value={money(row.cost, row.currency)} />
            <Row name={t('Planned margin')} value={money(row.plannedMargin, row.currency)} />
            {row.actualMargin !== null && (
              <Row name={t('Actual margin')} value={money(row.actualMargin, row.currency)} />
            )}
            {row.fxReviewCosts > 0 && (
              <p className="text-sm text-destructive-text">
                {t('Some totals use legacy exchange rates that need review.')}
              </p>
            )}
          </div>
        ))
      ) : (
        <p className="text-sm text-muted-foreground">{t('No revenue in this period')}</p>
      )}
    </Tile>
  );
};

/** Where the period's seats, bookings and money stand. */
export const Tiles = ({ data }: { data: Overview }) => (
  <div className={cn('grid grid-cols-1 gap-3', data.money ? 'lg:grid-cols-3' : 'lg:grid-cols-2')}>
    <Seats data={data} />
    <Bookings data={data} />
    {data.money && <Money rows={data.money} />}
  </div>
);
