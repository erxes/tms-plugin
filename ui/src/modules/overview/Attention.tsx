import { IconChevronRight, IconCircleCheck } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { cn, listFilterQuery, Skeleton, type TConditionRule, useFormat } from 'erxes-ui';
import { createSerializer } from 'nuqs';
import { useChannel, useChannelLink } from '@/channels/useChannel.ts';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { QueryError } from '~/components/QueryError.tsx';
import { Tile } from '~/components/Tile.tsx';
import type { Outputs } from '~/lib/api.ts';
import { orpc } from '~/orpc.ts';

const filtered = createSerializer(listFilterQuery);

/** A list's address, filtered by one rule as its filter bar would put it. */
const listWhere = (list: string, rule: TConditionRule) =>
  filtered(list, { advanced: { match: 'all', rules: [rule] } });

interface Item {
  key: string;
  name: string;
  detail: string;
  /** How many need it; null when the member may not see that list. */
  count: number | null | undefined;
  /** How bad a count above zero is. */
  tone: 'warning' | 'danger';
  to: string;
}

const DOTS = { none: 'bg-success', warning: 'bg-warning', danger: 'bg-destructive' };

const AttentionRow = ({ item }: { item: Item }) => {
  const fmt = useFormat();
  const link = useChannelLink();
  const level = item.count ? item.tone : 'none';

  return (
    <Link
      to={link(item.to)}
      className="-mx-2 flex items-center gap-3 rounded-md px-2 py-2 text-sm transition-colors hover:bg-accent"
    >
      <span className={cn('size-2 shrink-0 rounded-full', DOTS[level])} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-medium">{item.name}</span>
        <span className="text-xs text-muted-foreground">{item.detail}</span>
      </span>
      {item.count === undefined ? (
        <Skeleton className="h-5 w-6" />
      ) : (
        <span
          className={cn(
            'font-semibold tabular-nums',
            level === 'warning' && 'text-warning-text',
            level === 'danger' && 'text-destructive-text',
          )}
        >
          {fmt.number(item.count ?? 0)}
        </span>
      )}
      <IconChevronRight className="size-4 shrink-0 text-muted-foreground" />
    </Link>
  );
};

type Translate = (key: string) => string;

type Now = Outputs['reports']['attention'];

type Readiness = Outputs['operations']['dashboard']['summary'];

/** Money and decisions owed on bookings, and quotations waiting on customers. */
const salesItems = (t: Translate, now: Now | undefined): Item[] => [
  {
    key: 'overdue',
    name: t('Overdue payments'),
    detail: t('Bookings with a payment past its due date'),
    count: now?.overduePayments,
    tone: 'warning',
    to: listWhere('/tms/bookings', { path: 'subject.overdue', op: 'gt', value: 0 }),
  },
  {
    key: 'cancellations',
    name: t('Cancellation requests'),
    detail: t('Travellers waiting for your decision'),
    count: now?.cancellationRequests,
    tone: 'warning',
    to: listWhere('/tms/bookings', {
      path: 'subject.cancellationRequested',
      op: 'eq',
      value: true,
    }),
  },
  {
    key: 'quoted',
    name: t('Quotations awaiting a reply'),
    detail: t('Enquiries quoted, the customer has not answered'),
    count: now?.quotedEnquiries,
    tone: 'warning',
    to: listWhere('/tms/enquiries', { path: 'subject.status', op: 'eq', value: 'quoted' }),
  },
];

/** The next 30 days' departures short of seats or readiness. */
const departureItems = (
  t: Translate,
  now: Now | undefined,
  readiness: Readiness | undefined,
): Item[] => [
  {
    key: 'soldOut',
    name: t('Sold out departures'),
    detail: t('Next 30 days, no seats left'),
    count: now?.soldOut,
    tone: 'danger',
    to: '/tms/departures',
  },
  {
    key: 'fewSeats',
    name: t('Few seats left'),
    detail: t('Next 30 days, 3 seats or fewer'),
    count: now?.fewSeats,
    tone: 'warning',
    to: '/tms/departures',
  },
  {
    key: 'blocked',
    name: t('Blocked departures'),
    detail: t('Next 30 days, not ready to run'),
    count: readiness?.blocked,
    tone: 'danger',
    to: '/tms/operations?risk=blocked',
  },
  {
    key: 'conflicts',
    name: t('Resource conflicts'),
    detail: t('A guide, driver or vehicle booked twice'),
    count: readiness?.resourceConflicts,
    tone: 'danger',
    to: '/tms/operations',
  },
  {
    key: 'followUps',
    name: t('Supplier follow-ups overdue'),
    detail: t('Confirmations to chase with suppliers'),
    count: readiness?.supplierFollowUps.overdue,
    tone: 'warning',
    to: '/tms/operations',
  },
];

/**
 * What the office should act on now, each row opening the list behind its figure: money and
 * decisions owed on bookings, quotations waiting on customers, and the next 30 days' departures
 * short of seats or readiness.
 */
export const Attention = () => {
  const { t } = useTranslation('tms');
  const [channel] = useChannel();
  const channelId = channel ?? undefined;
  const now = useQuery(orpc.reports.attention.queryOptions({ input: { channelId } }));

  const operations = useQuery(
    orpc.operations.dashboard.queryOptions({ input: { limit: 1, channelId } }),
  );

  const readiness = operations.data?.summary;

  const items = [...salesItems(t, now.data), ...departureItems(t, now.data, readiness)].filter(
    (item) => item.count !== null,
  );

  const loading = !now.data || !readiness;
  // Only what has something to act on; the rest are counted as clear.
  const open = items.filter((item) => item.count);

  return (
    <Tile
      title={t('Needs attention')}
      aside={!loading && t('{{count}} kinds to act on', { count: open.length })}
    >
      <QueryError query={now} />
      <QueryError query={operations} />
      {loading ? (
        !now.error && !operations.error && <Skeleton className="h-20 w-full" />
      ) : open.length ? (
        <div className="flex flex-col">
          {open.map((item) => (
            <AttentionRow key={item.key} item={item} />
          ))}
        </div>
      ) : (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <IconCircleCheck className="size-4 text-success" />
          {t('Nothing needs attention')}
        </p>
      )}
      {!loading && open.length > 0 && open.length < items.length && (
        <p className="text-xs text-muted-foreground">
          {t('{{count}} other checks are clear', { count: items.length - open.length })}
        </p>
      )}
    </Tile>
  );
};
