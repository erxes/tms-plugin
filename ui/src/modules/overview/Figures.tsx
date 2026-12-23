import { IconAlertTriangle, IconCalendarEvent, IconMap2, IconUsers } from '@tabler/icons-react';
import { cn, useFormat } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useChannel, useChannelLink } from '@/channels/useChannel.ts';
import { useQuery } from '@tanstack/react-query';
import { QueryError } from '~/components/QueryError.tsx';
import type { ReportRange } from '~/components/ReportPeriod.tsx';
import { orpc } from '~/orpc.ts';
import { useTranslation } from 'react-i18next';
import { SEAT_FILLS, ShareBar } from '~/components/ShareBar.tsx';
import { Figure, Kpi, KpiStrip, percent, Tile } from '~/components/Tile.tsx';
import type { Outputs } from '~/lib/api.ts';
import { useAccess } from '~/lib/access.tsx';
import { label, money } from '~/lib/format.ts';
import { BOOKING_STATUSES } from '~/lib/options.ts';

type Overview = Outputs['reports']['overview'];

/** The period's headline figures in one strip; each opens the list behind it. */
export const OverviewKpis = ({ data }: { data: Overview | undefined }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const link = useChannelLink();
  const trouble = Boolean(data && (data.openIncidents > 0 || data.overdueTasks > 0));

  return (
    <KpiStrip>
      <Kpi
        icon={IconMap2}
        name={t('Published tours')}
        value={<Figure value={data?.activeTours} />}
        to={link('/tms/tours')}
      />
      <Kpi
        icon={IconCalendarEvent}
        name={t('Departures')}
        value={<Figure value={data?.departures} />}
        hint={
          data &&
          t('{{soldOut}} sold out, {{ready}} ready', { soldOut: data.soldOut, ready: data.ready })
        }
        to={link('/tms/departures')}
      />
      <Kpi
        icon={IconUsers}
        name={t('Passengers')}
        value={<Figure value={data?.passengers} />}
        hint={data && t('{{count}} seats held', { count: data.heldSeats })}
        to={can('tms.booking.view') ? link('/tms/bookings') : undefined}
      />
      <Kpi
        icon={IconAlertTriangle}
        name={t('Open incidents')}
        value={<Figure value={data?.openIncidents} />}
        hint={data && t('{{count}} tasks overdue', { count: data.overdueTasks })}
        alert={trouble && 'danger'}
        to={link('/tms/operations')}
      />
    </KpiStrip>
  );
};

/** A part of a bar's legend: its colour, its name and its count, on one line with the others. */
interface Part {
  key: string;
  name: string;
  value: number;
  fill: string;
  /** The value as written, when it is money. */
  shown?: string;
}

/** One measure of the period: its name and figure on a line, its bar, and its parts in a line. */
const Measure = ({
  name,
  figure,
  parts,
  total,
  notes = [],
}: {
  name: string;
  figure: ReactNode;
  parts: Part[];
  total: number;
  /** Figures the bar does not draw, after its parts. */
  notes?: { key: string; name: string; shown: string }[];
}) => {
  const fmt = useFormat();

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className="text-muted-foreground">{name}</span>
        <span className="font-semibold tabular-nums">{figure}</span>
      </div>
      <ShareBar parts={parts} total={total} />
      <ul className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
        {parts.map((part) => (
          <li key={part.key} className="flex items-center gap-1">
            <span className={cn('size-2 rounded-full', part.fill)} />
            {part.name}
            <span className="font-medium text-foreground tabular-nums">
              {part.shown ?? fmt.number(part.value)}
            </span>
          </li>
        ))}
        {notes.map((note) => (
          <li key={note.key} className="flex items-center gap-1">
            {note.name}
            <span className="font-medium text-foreground tabular-nums">{note.shown}</span>
          </li>
        ))}
      </ul>
    </div>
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

const ChannelSales = ({ range, channelId }: { range: ReportRange; channelId: string }) => {
  const { t } = useTranslation('tms');

  const sales = useQuery(
    orpc.reports.channelSales.queryOptions({ input: { ...range, channelId } }),
  );

  if (sales.error) return <QueryError query={sales} />;

  return sales.data?.map((row) => (
    <div
      key={`${row.channel}-${row.currency}`}
      className="flex flex-wrap justify-between gap-2 text-sm tabular-nums"
    >
      <span>
        {t('Revenue')} <strong>{money(row.revenue, row.currency)}</strong>
      </span>
      <span>
        {t('Commission')} {money(row.commission, row.currency)}
      </span>
    </div>
  ));
};

/** Seats sold, bookings by status and, for members who may see costs, the margin. */
export const PeriodSummary = ({ data, range }: { data: Overview; range: ReportRange }) => {
  const [channel] = useChannel();
  const { can } = useAccess();
  const { t } = useTranslation('tms');
  const fmt = useFormat();
  const free = Math.max(data.capacity - data.passengers - data.heldSeats, 0);

  const bookings = BOOKING_STATUSES.map((status) => ({
    key: status,
    name: label(status),
    value: data.bookingsByStatus[status] ?? 0,
    fill: BOOKING_FILLS[status],
  })).filter((part) => part.value > 0);

  const booked = bookings.reduce((sum, part) => sum + part.value, 0);

  return (
    <Tile title={t('This period')}>
      <Measure
        name={t('Seats sold')}
        figure={`${percent(data.passengers, data.capacity)}% · ${t('{{sold}} of {{capacity}}', {
          sold: fmt.number(data.passengers),
          capacity: fmt.number(data.capacity),
        })}`}
        total={data.capacity}
        parts={[
          { key: 'sold', name: t('Sold'), value: data.passengers, fill: SEAT_FILLS.sold },
          { key: 'held', name: t('Held'), value: data.heldSeats, fill: SEAT_FILLS.held },
          { key: 'free', name: t('Free'), value: free, fill: SEAT_FILLS.free },
        ]}
      />
      <Measure name={t('Bookings')} figure={fmt.number(booked)} total={booked} parts={bookings} />
      {channel && can('tms.cost.view') && <ChannelSales channelId={channel} range={range} />}
      <Margins data={data} />
    </Tile>
  );
};

const Margins = ({ data }: { data: Overview }) => {
  const { t } = useTranslation('tms');

  return (
    <>
      {data.money?.map((row) => (
        <Measure
          key={row.currency}
          name={t('Margin')}
          figure={`${money(row.margin, row.currency)} · ${percent(row.margin, row.revenue)}%`}
          total={Math.max(row.revenue, row.cost)}
          parts={[
            {
              key: 'cost',
              name: t('Cost'),
              value: row.cost,
              fill: 'bg-warning',
              shown: money(row.cost, row.currency),
            },
            {
              key: 'margin',
              name: t('Margin'),
              value: Math.max(row.margin, 0),
              fill: 'bg-success',
              shown: money(row.margin, row.currency),
            },
          ]}
          notes={[
            { key: 'revenue', name: t('Revenue'), shown: money(row.revenue, row.currency) },
            ...(row.plannedMargin === row.margin
              ? []
              : [
                  {
                    key: 'planned',
                    name: t('Planned margin'),
                    shown: money(row.plannedMargin, row.currency),
                  },
                ]),
            ...(row.actualMargin === null
              ? []
              : [
                  {
                    key: 'actual',
                    name: t('Actual margin'),
                    shown: money(row.actualMargin, row.currency),
                  },
                ]),
          ]}
        />
      ))}
      {data.money?.some((row) => row.fxReviewCosts > 0) && (
        <p className="text-xs text-destructive-text">
          {t('Some totals use legacy exchange rates that need review.')}
        </p>
      )}
    </>
  );
};
