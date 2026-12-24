import { RecordDetails } from '~/components/RecordDetails.tsx';
import {
  IconCalendar,
  IconCalendarEvent,
  IconCircleCheck,
  IconClockHour4,
  IconLink,
  IconHandOff,
  IconMap,
  IconUsers,
} from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { type TRecordDraftProps, type TRecordSlotProps, useConfirm } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { FormGroup, FormInput } from '~/components/Forms.tsx';
import { type MenuItem, MoreMenu } from '~/components/MoreMenu.tsx';
import { Field, Loaded, MemberRow, PanelTitle, RecordLink } from '~/components/Panel.tsx';
import { DeparturePicker } from '~/components/RecordPickers.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useCanEdit } from '~/lib/access.tsx';
import type { Outputs } from '~/lib/api.ts';
import { int, optionalInt, text } from '~/lib/form.ts';
import { dateTime, day, isoDay } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { BOOKING, DEPARTURE } from '~/lib/records.ts';
import { useChannel } from '@/channels/useChannel.ts';
import { orpc } from '~/orpc.ts';

export type Hold = Outputs['holds']['get'];

const keys = [orpc.holds.key(), orpc.departures.key(), orpc.bookings.key(), orpc.waitlist.key()];

const useHold = (id: string) => useQuery(orpc.holds.get.queryOptions({ input: { id } }));

/** Live while it keeps seats, lapsed when its time ran out, else what became of it. */
export const holdState = (hold: Pick<Hold, 'live' | 'status'>) => {
  if (hold.status !== 'active') return hold.status;

  return hold.live ? 'live' : 'lapsed';
};

export const HoldTitle = ({ contentId }: TRecordSlotProps) => (
  <PanelTitle
    query={useHold(contentId)}
    title={(hold) => `${hold.departureCode} · ${day(hold.startDate)}`}
    status={holdState}
  />
);

/** Puts a live hold's seats back on sale, once the member confirms. */
export const useReleaseItem = (hold: Hold): MenuItem => {
  const { t } = useTranslation('tms');
  const { confirm } = useConfirm();
  const release = useMutation(orpc.holds.release.mutationOptions(useAfterChange(keys)));
  const manage = useCanEdit('tms.booking.manage');

  const ask = () =>
    void confirm({
      message: t('Release these seats?'),
      options: {
        description: t('They go back on sale now.'),
        okLabel: t('Release'),
        variants: { ok: 'destructive' },
      },
    }).then(() => release.mutate({ id: hold.id }));

  return {
    label: t('Release'),
    icon: IconHandOff,
    shown: hold.live && manage,
    run: ask,
    destructive: true,
  };
};

/** What keeps the seats: a booking being made, a waitlist offer, a channel's cart or a member. */
const KeptBy = ({ hold }: { hold: Hold }) => {
  const { t } = useTranslation('tms');

  if (hold.bookingId) {
    return (
      <RecordLink contentType={BOOKING} contentId={hold.bookingId}>
        {hold.bookingNumber ?? ''}
      </RecordLink>
    );
  }

  if (hold.waitlistId) return t('Waitlist offer');

  return hold.channelName ?? '';
};

const HoldBody = ({ hold }: { hold: Hold }) => {
  const { t } = useTranslation('tms');

  return (
    <RecordDetails title={t('Seat hold')}>
      <Field label="Departure" icon={IconCalendarEvent}>
        <RecordLink contentType={DEPARTURE} contentId={hold.departureId}>
          {`${hold.departureCode} · ${day(hold.startDate)}`}
        </RecordLink>
      </Field>
      <Field label="Tour" icon={IconMap}>
        {hold.tourName}
      </Field>
      <Field label="Seats" icon={IconUsers}>
        {hold.seats}
      </Field>
      <Field label="Kept by" icon={IconLink}>
        <KeptBy hold={hold} />
      </Field>
      <Field label="Status" icon={IconCircleCheck}>
        <StatusBadge status={holdState(hold)} />
      </Field>
      <Field label="Expires" icon={IconClockHour4}>
        {dateTime(hold.expiresAt)}
      </Field>
      <Field label="Created" icon={IconCalendar}>
        {dateTime(hold.createdAt)}
      </Field>
      <MemberRow label="Created by" memberId={hold.createdBy} />
    </RecordDetails>
  );
};

export const HoldDetail = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useHold(contentId)}>{(hold) => <HoldBody hold={hold} />}</Loaded>
);

const Menu = ({ hold }: { hold: Hold }) => <MoreMenu items={[useReleaseItem(hold)]} />;

export const HoldActions = ({ contentId }: TRecordSlotProps) => {
  const hold = useHold(contentId).data;

  return hold ? <Menu hold={hold} /> : null;
};

/**
 * Keeps seats on an open departure for some minutes, say for a traveller on the phone; they go
 * back on sale when the time runs out unless a booking takes them.
 */
export const HoldNew = ({ defaults, onCreated, onCancel }: TRecordDraftProps) => {
  const { t } = useTranslation('tms');
  const [channel] = useChannel();
  const departureId = typeof defaults.departureId === 'string' ? defaults.departureId : undefined;

  const create = useMutation(
    orpc.holds.create.mutationOptions(
      useAfterChange(keys, (hold: { id: string }) => onCreated(hold.id)),
    ),
  );

  const save = (form: FormData) =>
    create.mutate({
      channelId: channel ?? undefined,
      departureId: departureId ?? text(form, 'departureId'),
      seats: int(form, 'seats') || 1,
      minutes: optionalInt(form, 'minutes') ?? undefined,
    });

  return (
    <SaveForm
      save={save}
      error={create.error}
      pending={create.isPending}
      submit={t('Hold seats')}
      onCancel={onCancel}
    >
      <FormGroup title={t('Seat hold')}>
        {!departureId && (
          <DeparturePicker
            name="departureId"
            required
            filter={{ status: 'open', from: isoDay(0), channelId: channel ?? undefined }}
            keep={(row) => row.availableSeats > 0}
            nameOf={(row) => `${row.code} · ${t('{{seats}} free', { seats: row.availableSeats })}`}
          />
        )}
        <FormInput
          label={t('Seats')}
          icon={IconUsers}
          name="seats"
          type="number"
          min={1}
          max={1000}
          defaultValue={1}
          required
        />
        <FormInput
          label={t('Minutes')}
          icon={IconClockHour4}
          name="minutes"
          type="number"
          min={1}
          hint={t('Leave empty for the time set in Settings.')}
        />
      </FormGroup>
    </SaveForm>
  );
};
