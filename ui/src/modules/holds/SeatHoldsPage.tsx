import {
  IconCalendar,
  IconCalendarEvent,
  IconCircleCheck,
  IconClockHour4,
  IconHandStop,
  IconLink,
  IconMap,
  IconUsers,
} from '@tabler/icons-react';
import { useInfiniteQuery, useMutation } from '@tanstack/react-query';
import { Button, RecordTableInlineCell, useConfirm, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { column, nameColumn } from '~/components/Columns.tsx';
import { PlainListPage, usePlainListParams } from '~/components/PlainListPage.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Outputs } from '~/lib/api.ts';
import { dateTime, day } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { pagesOf } from '~/lib/paging.ts';
import { BOOKING, DEPARTURE } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';

type Listed = Outputs['holds']['listAll']['items'][number];

/** The states besides live, which the list shows unless another is chosen. */
const STATES = ['lapsed', 'confirmed', 'released'] as const;

const keys = [orpc.holds.key(), orpc.departures.key(), orpc.bookings.key(), orpc.waitlist.key()];

/** What keeps the seats: a booking being made, a waitlist offer or a channel's cart. */
const KeptBy = ({ hold }: { hold: Listed }) => {
  const { t } = useTranslation('tms');
  const { open } = useOpenRecord();
  const { bookingId } = hold;

  if (bookingId) {
    return (
      <RecordTableInlineCell.Anchor
        onClick={() => open({ contentType: BOOKING, contentId: bookingId })}
      >
        {hold.bookingNumber}
      </RecordTableInlineCell.Anchor>
    );
  }

  if (hold.waitlistId) return t('Waitlist offer');

  return hold.channelName ?? '';
};

const Release = ({ hold }: { hold: Listed }) => {
  const { t } = useTranslation('tms');
  const { can, readOnly } = useAccess();
  const { confirm } = useConfirm();
  const release = useMutation(orpc.holds.release.mutationOptions(useAfterChange(keys)));

  if (!hold.live || !can('tms.booking.manage') || readOnly) return null;

  const ask = () =>
    void confirm({
      message: t('Release these seats?'),
      options: {
        description: t('They go back on sale now.'),
        okLabel: t('Release'),
        variants: { ok: 'destructive' },
      },
    }).then(() => release.mutate({ id: hold.id }));

  return (
    <Button size="sm" variant="ghost" disabled={release.isPending} onClick={ask}>
      {t('Release')}
    </Button>
  );
};

const COLUMNS = [
  nameColumn<Listed>(
    'Departure',
    IconCalendarEvent,
    DEPARTURE,
    (row) => `${row.departureCode} · ${day(row.startDate)}`,
    280,
    (row) => row.departureId,
  ),
  column('tour', 'Tour', IconMap, (row: Listed) => row.tourName, 200),
  column('seats', 'Seats', IconUsers, (row: Listed) => row.seats, 80, 'end'),
  column('keptBy', 'Kept by', IconLink, (row: Listed) => <KeptBy hold={row} />, 160),
  column(
    'status',
    'Status',
    IconCircleCheck,
    (row: Listed) => <StatusBadge status={row.live ? 'active' : row.status} />,
    110,
  ),
  column('expiresAt', 'Expires', IconClockHour4, (row: Listed) => dateTime(row.expiresAt), 150),
  column('release', 'Actions', IconHandStop, (row: Listed) => <Release hold={row} />, 100),
  column('createdAt', 'Created', IconCalendar, (row: Listed) => dateTime(row.createdAt), 150),
];

/**
 * Every departure's seat holds in one place: seats kept for a booking being made, a waitlist offer
 * or a channel's cart, and until when. Staff release a live one to put its seats back on sale.
 */
export const SeatHoldsPage = () => {
  const params = usePlainListParams(STATES, []);

  const query = useInfiniteQuery(
    orpc.holds.listAll.infiniteOptions(
      pagesOf({ state: params.input.status, search: params.input.search, limit: 50 }),
    ),
  );

  return (
    <PlainListPage
      name="holds"
      icon={IconHandStop}
      title="Seat holds"
      allLabel="Live holds"
      statuses={STATES}
      params={params}
      columns={COLUMNS}
      query={query}
      emptyText="Seats kept for a booking being made, a waitlist offer or a channel's cart show here."
    />
  );
};
