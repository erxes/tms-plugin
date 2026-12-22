import { IconListDetails, IconTicket, IconUsers } from '@tabler/icons-react';
import { Badge, Button, cn, Popover, useOpenRecord } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { RecordLink } from '~/components/Panel.tsx';
import { SEAT_FILLS, ShareBar } from '~/components/ShareBar.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { DepartureListed } from '~/lib/api.ts';
import { day, label } from '~/lib/format.ts';
import { BOOKING, DEPARTURE } from '~/lib/records.ts';

/** Where the departure stands: its status, then how full it is. */
const SeatState = ({ row }: { row: DepartureListed }) => {
  const { t } = useTranslation('tms');

  return (
    <div className="flex w-full flex-col gap-1.5 text-xs">
      <div className="flex flex-wrap items-center gap-1.5">
        <StatusBadge status={row.status} />
        {row.status === 'open' && row.cutoffPassed && (
          <Badge variant="warning">{t('Booking cutoff passed')}</Badge>
        )}
        {row.waitlisted > 0 && (
          <Badge variant="warning">
            {t('{{count}} on the waitlist', { count: row.waitlisted })}
          </Badge>
        )}
      </div>
      <ShareBar
        className="h-1.5"
        total={row.capacity}
        parts={[
          { key: 'sold', value: row.confirmedSeats, fill: SEAT_FILLS.sold },
          { key: 'held', value: row.heldSeats, fill: SEAT_FILLS.held },
        ]}
      />
      <span
        className={cn(
          'text-muted-foreground',
          row.availableSeats === 0 && 'font-medium text-destructive-text',
        )}
      >
        {t('{{free}} of {{capacity}} seats free', {
          free: row.availableSeats,
          capacity: row.capacity,
        })}
      </span>
    </div>
  );
};

const Actions = ({ row }: { row: DepartureListed }) => {
  const { t } = useTranslation('tms');
  const { can, readOnly } = useAccess();
  const { open, openNew } = useOpenRecord();
  const selling = row.status === 'open' && !row.cutoffPassed;

  return (
    <div className="flex flex-wrap gap-1">
      {can('tms.booking.view') && (
        <Button
          size="sm"
          variant="ghost"
          aria-label={t('Manifest for {{code}}', { code: row.code })}
          onClick={() => open({ contentType: DEPARTURE, contentId: row.id, tab: 'manifest' })}
        >
          <IconListDetails />
          {t('Manifest')}
        </Button>
      )}
      {selling && !row.soldOut && !readOnly && can('tms.booking.manage') && (
        <Button
          variant="outline"
          size="sm"
          aria-label={t('New booking for {{code}}', { code: row.code })}
          onClick={() => openNew(BOOKING, { departureId: row.id })}
        >
          <IconTicket />
          {t('New booking')}
        </Button>
      )}
    </div>
  );
};

const TONES = {
  draft: 'border-muted-foreground bg-muted text-muted-foreground',
  open: 'border-info bg-info/10 text-info-text',
  in_progress: 'border-primary bg-primary/10 text-primary-text',
  completed: 'border-success bg-success/10 text-success-text',
  closed: 'border-warning bg-warning/10 text-warning-text',
  cancelled: 'border-destructive bg-destructive/10 text-destructive-text',
};

export const DepartureCard = ({
  row,
  selected,
  children,
}: {
  row: DepartureListed;
  selected: boolean;
  children: ReactNode;
}) => {
  const { t } = useTranslation('tms');
  const time = row.departureTime ?? t('Time TBD');

  const end = [row.startDate !== row.endDate && day(row.endDate), row.returnTime]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className={cn(
        'flex min-w-0 items-start gap-1.5 rounded-md border-l-3 px-1.5 py-1.5 transition-shadow hover:ring-1',
        TONES[row.status],
        selected && 'ring-2 ring-primary',
      )}
    >
      {children}
      <Popover>
        <Popover.Trigger className="min-w-0 flex-1">
          <span className="flex w-full flex-col gap-0.5 text-left text-xs">
            <span className="flex w-full items-center justify-between gap-1">
              <span className="line-clamp-2 break-words font-semibold text-foreground">
                {row.tourName}
              </span>
              <IconUsers className="size-3.5 shrink-0" />
            </span>
            <span className="w-full text-foreground tabular-nums">
              {time}
              {row.startDate === row.endDate && row.returnTime && ` – ${row.returnTime}`}
            </span>
            <span className="mt-1 flex w-full flex-wrap items-center justify-between gap-1">
              <span className="truncate font-medium">{label(row.status)}</span>
              {row.status === 'open' && !row.cutoffPassed ? (
                <span className="tabular-nums">
                  {t('{{seats}} free', { seats: row.availableSeats })}
                </span>
              ) : (
                <span className="underline underline-offset-2">{t('Details')}</span>
              )}
            </span>
          </span>
          <span className="sr-only">{row.code}</span>
        </Popover.Trigger>
        <Popover.Content className="w-72" aria-label={row.code}>
          <div className="flex flex-col items-start gap-3">
            <div className="grid w-full gap-1">
              <p className="font-semibold break-words">{row.tourName}</p>
              <RecordLink contentType={DEPARTURE} contentId={row.id}>
                {row.code}
              </RecordLink>
              <span className="text-xs text-muted-foreground">
                {day(row.startDate)} · {time}
                {end && ` – ${end}`}
              </span>
            </div>
            <SeatState row={row} />
            <Actions row={row} />
          </div>
        </Popover.Content>
      </Popover>
    </div>
  );
};
