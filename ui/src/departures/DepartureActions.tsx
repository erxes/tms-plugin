import { useMutation, useQuery } from '@tanstack/react-query';
import { PanelSection, type TRecordSlotProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { FormInput, ReasonForm, SaveForm } from '../components/Forms.tsx';
import { type MenuItem, MoreMenu } from '../components/MoreMenu.tsx';
import { useAccess } from '../lib/access.tsx';
import type { Departure } from '../lib/api.ts';
import { int } from '../lib/form.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { usePanelForm } from '../lib/panelForm.ts';
import { DEPARTURE } from '../lib/records.ts';
import { orpc } from '../orpc.ts';

const ACTIONS = ['capacity', 'cancel'] as const;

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
          label={t('Seats')}
          name="capacity"
          type="number"
          min={0}
          required
          defaultValue={departure.capacity}
          hint={t('{{taken}} seats are taken; fewer seats than that are refused.', {
            taken: departure.confirmedSeats + departure.heldSeats,
          })}
        />
      </SaveForm>
    </PanelSection>
  );
};

const CancelForm = ({ departure, onDone }: { departure: Departure; onDone: () => void }) => {
  const { t } = useTranslation('tms');

  const cancel = useMutation(
    orpc.departures.cancel.mutationOptions(
      useAfterChange([orpc.departures.key(), orpc.bookings.key()], onDone),
    ),
  );

  return (
    <ReasonForm
      title={t('Cancel {{code}}', { code: departure.code })}
      submit={t('Cancel departure and its bookings')}
      mutation={cancel}
      onSubmit={(reason) => cancel.mutate({ id: departure.id, reason })}
      onCancel={onDone}
    />
  );
};

/** The form the header's menu opened, in place of the Detail tab's fields. */
export const DepartureForm = ({
  departure,
  action,
  onDone,
}: {
  departure: Departure;
  action: Action;
  onDone: () => void;
}) =>
  action === 'capacity' ? (
    <CapacityForm departure={departure} onDone={onDone} />
  ) : (
    <CancelForm departure={departure} onDone={onDone} />
  );

/** Open, close, reopen, start, complete: the moves the departure's status allows. */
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
    { label: t('Open for sale'), shown: status === 'draft', run: () => open.mutate(input) },
    { label: t('Close sales'), shown: status === 'open', run: () => close.mutate(input) },
    { label: t('Reopen sales'), shown: status === 'closed', run: () => open.mutate(input) },
    { label: t('Start'), shown: status === 'closed', run: () => start.mutate(input) },
    { label: t('Complete'), shown: status === 'in_progress', run: () => complete.mutate(input) },
  ];
};

const Menu = ({ departure }: { departure: Departure }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const form = usePanelForm(DEPARTURE, departure.id);
  const steps = useSteps(departure);
  const manage = can('tms.departure.manage');
  const live = departure.status !== 'completed' && departure.status !== 'cancelled';

  return (
    <MoreMenu
      items={[
        ...steps.map((step) => ({ ...step, shown: step.shown && manage })),
        { label: t('Change seats'), shown: manage && live, run: () => form.open('capacity') },
        {
          label: t('Cancel departure'),
          shown: live && can('tms.departure.cancel'),
          run: () => form.open('cancel'),
          destructive: true,
        },
      ]}
    />
  );
};

/** The panel header's menu: the next status, seats and cancelling. */
export const DepartureActions = ({ contentId }: TRecordSlotProps) => {
  const departure = useQuery(orpc.departures.get.queryOptions({ input: { id: contentId } }));

  return departure.data ? <Menu departure={departure.data} /> : null;
};
