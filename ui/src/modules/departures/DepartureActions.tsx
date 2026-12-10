import {
  IconCalendarCog,
  IconCircleCheck,
  IconLock,
  IconLockOpen,
  IconPlayerPlay,
  IconTrash,
  IconUsers,
  IconX,
} from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { PanelSection, type TRecordSlotProps, useConfirm, useRecordPanel } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { FormInput } from '~/components/Forms.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import { ReasonForm } from '~/components/ReasonForm.tsx';
import { type MenuItem, MoreMenu } from '~/components/MoreMenu.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Departure } from '~/lib/api.ts';
import { int } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { usePanelForm } from '~/lib/panelForm.ts';
import { DEPARTURE } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { DepartureEdit } from './DepartureForm.tsx';

export const CHANGEABLE = new Set(['draft', 'open', 'closed']);

const ACTIONS = ['schedule', 'capacity', 'cancel'] as const;

type Action = (typeof ACTIONS)[number];

export const isAction = (form: string | null): form is Action =>
  ACTIONS.some((action) => action === form);

const CapacityForm = ({ departure, onDone }: { departure: Departure; onDone: () => void }) => {
  const { t } = useTranslation('tms');

  const setCapacity = useMutation(
    orpc.departures.setCapacity.mutationOptions(useAfterChange([orpc.departures.key()], onDone)),
  );

  return (
    <PanelSection title={t('Seats on {{code}}', { code: departure.code })}>
      <SaveForm
        save={(form) => setCapacity.mutate({ id: departure.id, capacity: int(form, 'capacity') })}
        error={setCapacity.error}
        pending={setCapacity.isPending}
        onCancel={onDone}
      >
        <FormInput
          icon={IconUsers}
          label={t('Seats')}
          name="capacity"
          type="number"
          min={departure.confirmedSeats + departure.heldSeats}
          required
          defaultValue={departure.capacity}
          hint={t('{{taken}} taken.', { taken: departure.confirmedSeats + departure.heldSeats })}
        />
      </SaveForm>
    </PanelSection>
  );
};

const CancelForm = ({ departure, onDone }: { departure: Departure; onDone: () => void }) => {
  const { t } = useTranslation('tms');
  const settings = useQuery(orpc.settings.get.queryOptions());

  const cancel = useMutation(
    orpc.departures.cancel.mutationOptions(
      useAfterChange(
        [
          orpc.departures.key(),
          orpc.bookings.key(),
          orpc.assignments.key(),
          orpc.operations.key(),
          orpc.resourceUnavailability.conflicts.key(),
        ],
        onDone,
      ),
    ),
  );

  return (
    <ReasonForm
      title={t('Cancel {{code}}', { code: departure.code })}
      submit={t('Cancel departure and its bookings')}
      mutation={cancel}
      reasons={settings.data?.departureCancelReasons}
      onSubmit={(reason) => cancel.mutate({ id: departure.id, reason })}
      onCancel={onDone}
    />
  );
};

export const DepartureForm = ({
  departure,
  action,
  onDone,
}: {
  departure: Departure;
  action: Action;
  onDone: () => void;
}) => {
  const { t } = useTranslation('tms');

  if (action === 'schedule') {
    return (
      <PanelSection title={t('Schedule of {{code}}', { code: departure.code })}>
        <DepartureEdit departure={departure} onDone={onDone} />
      </PanelSection>
    );
  }

  return action === 'capacity' ? (
    <CapacityForm departure={departure} onDone={onDone} />
  ) : (
    <CancelForm departure={departure} onDone={onDone} />
  );
};

const useSteps = (departure: Departure): MenuItem[] => {
  const { t } = useTranslation('tms');
  const after = useAfterChange([orpc.departures.key(), orpc.operations.key(), orpc.bookings.key()]);
  const open = useMutation(orpc.departures.open.mutationOptions(after));
  const close = useMutation(orpc.departures.close.mutationOptions(after));
  const start = useMutation(orpc.departures.start.mutationOptions(after));
  const complete = useMutation(orpc.departures.complete.mutationOptions(after));
  const input = { id: departure.id };
  const { status } = departure;

  return [
    {
      label: t('Open for sale'),
      icon: IconLockOpen,
      primary: true,
      shown: status === 'draft' && !departure.fitPlanReviewedAt,
      run: () => open.mutate(input),
    },
    {
      label: t('Close sales'),
      icon: IconLock,
      shown: status === 'open',
      run: () => close.mutate(input),
    },
    {
      label: t('Reopen sales'),
      icon: IconLockOpen,
      shown: status === 'closed' && !departure.fitPlanReviewedAt,
      run: () => open.mutate(input),
    },
    {
      label: t('Start'),
      icon: IconPlayerPlay,
      primary: true,
      shown: status === 'closed',
      run: () => start.mutate(input),
    },
    {
      label: t('Complete'),
      icon: IconCircleCheck,
      primary: true,
      shown: status === 'in_progress',
      run: () => complete.mutate(input),
    },
  ];
};

const useRemove = (departure: Departure) => {
  const { t } = useTranslation('tms');
  const { confirm } = useConfirm();
  const panel = useRecordPanel();

  const remove = useMutation(
    orpc.departures.remove.mutationOptions(
      useAfterChange(
        [orpc.departures.key(), orpc.tours.key()],
        () => panel?.dismiss(),
        orpc.departures.get.queryKey({ input: { id: departure.id } }),
      ),
    ),
  );

  return () =>
    void confirm({
      message: t('Delete {{code}}?', { code: departure.code }),
      options: { okLabel: t('Delete'), variants: { ok: 'destructive' } },
    }).then(() => remove.mutate({ id: departure.id }));
};

const Menu = ({ departure }: { departure: Departure }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const form = usePanelForm(DEPARTURE, departure.id);
  const steps = useSteps(departure);
  const remove = useRemove(departure);
  const manage = can('tms.departure.manage');
  const live = departure.status !== 'completed' && departure.status !== 'cancelled';

  return (
    <MoreMenu
      items={[
        ...steps.map((step) => ({ ...step, shown: step.shown && manage })),
        {
          label: t('Change schedule'),
          icon: IconCalendarCog,
          shown: manage && CHANGEABLE.has(departure.status),
          run: () => form.open('schedule'),
        },
        {
          label: t('Change seats'),
          icon: IconUsers,
          shown: manage && live,
          run: () => form.open('capacity'),
        },
        {
          label: t('Cancel departure'),
          icon: IconX,
          shown: live && can('tms.departure.cancel'),
          run: () => form.open('cancel'),
          destructive: true,
        },
        {
          label: t('Delete departure'),
          icon: IconTrash,
          shown: manage && departure.status === 'draft',
          run: remove,
          destructive: true,
        },
      ]}
    />
  );
};

export const DepartureActions = ({ contentId }: TRecordSlotProps) => {
  const departure = useQuery(orpc.departures.get.queryOptions({ input: { id: contentId } }));

  return departure.data ? <Menu departure={departure.data} /> : null;
};
