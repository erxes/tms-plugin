import {
  type Icon,
  IconAlertTriangle,
  IconCalendarEvent,
  IconMap2,
  IconUsers,
} from '@tabler/icons-react';
import { cn, Skeleton, useFormat } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import type { Outputs } from '~/lib/api.ts';
import { useAccess } from '~/lib/access.tsx';
import { label, money } from '~/lib/format.ts';
import { BOOKING_STATUSES } from '~/lib/options.ts';

type Overview = Outputs['reports']['overview'];

const KPI_BOX = 'flex min-w-0 items-center gap-3 rounded-lg border border-transparent p-3';

/** One headline figure with its icon; with `to`, it opens that list. */
const Kpi = ({
  icon: KpiIcon,
  title,
  value,
  hint,
  to,
}: {
  icon: Icon;
  title: string;
  value: number | undefined;
  hint: ReactNode;
  to?: string;
}) => {
  const fmt = useFormat();

  const body = (
    <>
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary-text">
        <KpiIcon className="size-5" />
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-xs text-muted-foreground">{title}</span>
        {value === undefined ? (
          <Skeleton className="mt-1 h-5 w-12" />
        ) : (
          <span className="text-lg font-semibold leading-tight tabular-nums">
            {fmt.number(value)}
          </span>
        )}
        {hint && <span className="truncate text-xs text-muted-foreground">{hint}</span>}
      </span>
    </>
  );

  return to ? (
    <Link
      to={to}
      className={cn(KPI_BOX, 'transition-colors hover:border-border hover:bg-accent/60')}
    >
      {body}
    </Link>
  ) : (
    <div className={KPI_BOX}>{body}</div>
  );
};

/** The period's headline figures, as core's home shows its record counts. */
export const Kpis = ({ data }: { data: Overview | undefined }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();

  return (
    <section className="rounded-xl border bg-background p-2 shadow-xs">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi
          icon={IconMap2}
          title={t('Published tours')}
          value={data?.activeTours}
          hint={null}
          to="/tms/tours"
        />
        <Kpi
          icon={IconCalendarEvent}
          title={t('Departures')}
          value={data?.departures}
          hint={
            data &&
            t('{{soldOut}} sold out, {{ready}} ready', { soldOut: data.soldOut, ready: data.ready })
          }
          to="/tms/departures"
        />
        <Kpi
          icon={IconUsers}
          title={t('Passengers')}
          value={data?.passengers}
          hint={data && t('{{count}} seats held', { count: data.heldSeats })}
          to={can('tms.booking.view') ? '/tms/bookings' : undefined}
        />
        <Kpi
          icon={IconAlertTriangle}
          title={t('Open incidents')}
          value={data?.openIncidents}
          hint={data && t('{{count}} tasks overdue', { count: data.overdueTasks })}
        />
      </div>
    </section>
  );
};

/** A dashboard tile, framed as core's home dashboard frames one. */
const Tile = ({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) => (
  <section className="flex min-w-0 flex-col overflow-hidden rounded-xl border bg-background shadow-xs">
    <header className="flex h-11 shrink-0 items-center justify-between gap-2 border-b px-4">
      <h2 className="truncate text-sm font-semibold">{title}</h2>
      {aside && <span className="text-sm font-semibold tabular-nums">{aside}</span>}
    </header>
    <div className="flex flex-col gap-3 p-4">{children}</div>
  </section>
);

const percent = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0);

/** A full-width bar split into parts, each as wide as its share of `total`. */
const ShareBar = ({
  parts,
  total,
}: {
  parts: { key: string; value: number; fill: string }[];
  total: number;
}) => (
  <div className="flex h-2 w-full overflow-hidden rounded-full bg-muted">
    {parts.map((part) => {
      const cssVariables: Record<`--${string}`, string> = {
        '--share': `${(part.value / total) * 100}%`,
      };

      return part.value > 0 ? (
        <span key={part.key} className={cn('h-full w-(--share)', part.fill)} style={cssVariables} />
      ) : null;
    })}
  </div>
);

/** A legend row: the part's colour, its name, its count and its share. */
const Row = ({
  fill,
  name,
  value,
  share,
}: {
  fill?: string;
  name: string;
  value: ReactNode;
  share?: number;
}) => (
  <div className="flex items-center gap-2 text-sm">
    {fill && <span className={cn('size-2 shrink-0 rounded-full', fill)} />}
    <span className="min-w-0 flex-1 truncate text-muted-foreground">{name}</span>
    <span className="font-medium tabular-nums">{value}</span>
    {share !== undefined && (
      <span className="w-10 text-right text-xs text-muted-foreground tabular-nums">{share}%</span>
    )}
  </div>
);

const SEAT_FILLS = { sold: 'bg-primary', held: 'bg-warning', free: 'bg-muted-foreground/30' };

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
    <Tile
      title={t('Seats')}
      aside={t('{{used}}% sold', { used: percent(data.passengers, data.capacity) })}
    >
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
      <Row name={t('Capacity')} value={fmt.number(data.capacity)} />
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
    <Tile title={t('Bookings')} aside={fmt.number(total)}>
      {total ? (
        <>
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
            <span className="text-xl font-semibold tabular-nums">
              {money(row.margin, row.currency)}
            </span>
            <Row name={t('Revenue')} value={money(row.revenue, row.currency)} />
            <Row name={t('Cost')} value={money(row.cost, row.currency)} />
            <Row name={t('Forecast margin')} value={`${percent(row.margin, row.revenue)}%`} />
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
  <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
    <Seats data={data} />
    <Bookings data={data} />
    {data.money && <Money rows={data.money} />}
  </div>
);
