import { useMutation } from '@tanstack/react-query';
import { Button, DropdownMenu } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FormInput, FormSheet, ReasonSheet, SaveForm } from '../components/Forms.tsx';
import { useAccess } from '../lib/access.tsx';
import type { Departure } from '../lib/api.ts';
import { int } from '../lib/form.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { orpc } from '../orpc.ts';
import { DepartureSheet } from './DepartureSheet.tsx';

type Sheet = 'edit' | 'capacity' | 'cancel' | null;

const CapacitySheet = ({
  departure,
  open,
  onClose,
}: {
  departure: Departure;
  open: boolean;
  onClose: () => void;
}) => {
  const { t } = useTranslation('tms');

  const setCapacity = useMutation(
    orpc.departures.setCapacity.mutationOptions(useAfterChange([orpc.departures.key()], onClose)),
  );

  return (
    <FormSheet
      open={open}
      onClose={onClose}
      title={t('Seats on {{code}}', { code: departure.code })}
    >
      <SaveForm
        save={(form) => setCapacity.mutate({ id: departure.id, capacity: int(form, 'capacity') })}
        error={setCapacity.error}
        pending={setCapacity.isPending}
      >
        <p className="text-sm text-muted-foreground">
          {t('{{taken}} seats are taken; fewer seats than that are refused.', {
            taken: departure.confirmedSeats + departure.heldSeats,
          })}
        </p>
        <FormInput
          label={t('Seats')}
          name="capacity"
          type="number"
          min={0}
          required
          defaultValue={departure.capacity}
        />
      </SaveForm>
    </FormSheet>
  );
};

/** The next status the departure can move to, as one button. */
const NextStep = ({ departure }: { departure: Departure }) => {
  const { t } = useTranslation('tms');
  const after = useAfterChange([orpc.departures.key(), orpc.operations.key(), orpc.bookings.key()]);
  const open = useMutation(orpc.departures.open.mutationOptions(after));
  const close = useMutation(orpc.departures.close.mutationOptions(after));
  const start = useMutation(orpc.departures.start.mutationOptions(after));
  const complete = useMutation(orpc.departures.complete.mutationOptions(after));
  const input = { id: departure.id };

  const steps: Partial<Record<Departure['status'], { name: string; run: () => void }>> = {
    draft: { name: t('Open for sale'), run: () => open.mutate(input) },
    open: { name: t('Close sales'), run: () => close.mutate(input) },
    closed: { name: t('Start'), run: () => start.mutate(input) },
    in_progress: { name: t('Complete'), run: () => complete.mutate(input) },
  };

  const step = steps[departure.status];
  const pending = [open, close, start, complete].some((mutation) => mutation.isPending);

  return (
    <>
      {departure.status === 'closed' && (
        <Button variant="outline" disabled={pending} onClick={() => open.mutate(input)}>
          {t('Reopen sales')}
        </Button>
      )}
      {step && (
        <Button disabled={pending} onClick={step.run}>
          {step.name}
        </Button>
      )}
    </>
  );
};

export const DepartureActions = ({ departure }: { departure: Departure }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const [sheet, setSheet] = useState<Sheet>(null);
  const close = () => setSheet(null);

  const cancel = useMutation(
    orpc.departures.cancel.mutationOptions(
      useAfterChange([orpc.departures.key(), orpc.bookings.key()], close),
    ),
  );

  const finished = departure.status === 'completed' || departure.status === 'cancelled';

  if (!can('tms.departure.manage') || finished) return null;

  return (
    <>
      <NextStep departure={departure} />
      <DropdownMenu>
        <DropdownMenu.Trigger render={<Button variant="outline" />}>
          {t('More')}
        </DropdownMenu.Trigger>
        <DropdownMenu.Content align="end">
          <DropdownMenu.Item onClick={() => setSheet('edit')}>{t('Edit')}</DropdownMenu.Item>
          <DropdownMenu.Item onClick={() => setSheet('capacity')}>
            {t('Change seats')}
          </DropdownMenu.Item>
          {can('tms.departure.cancel') && (
            <DropdownMenu.Item variant="destructive" onClick={() => setSheet('cancel')}>
              {t('Cancel departure')}
            </DropdownMenu.Item>
          )}
        </DropdownMenu.Content>
      </DropdownMenu>
      <DepartureSheet departure={departure} open={sheet === 'edit'} onClose={close} />
      <CapacitySheet departure={departure} open={sheet === 'capacity'} onClose={close} />
      <ReasonSheet
        open={sheet === 'cancel'}
        onClose={close}
        title={t('Cancel {{code}}', { code: departure.code })}
        submit={t('Cancel departure and its bookings')}
        mutation={cancel}
        onSubmit={(reason) => cancel.mutate({ id: departure.id, reason })}
      />
    </>
  );
};
