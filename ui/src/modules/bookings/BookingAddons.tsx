import { useMutation, useQuery } from '@tanstack/react-query';
import { IconHash, IconPlus, IconPuzzle, IconUser } from '@tabler/icons-react';
import { Button, PanelSection } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type Column, DataList } from '~/components/DataList.tsx';
import { FormGroup, FormInput, FormSelect } from '~/components/Forms.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import { Section } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { BookingDetail } from '~/lib/api.ts';
import { int, optional, text } from '~/lib/form.ts';
import { label, money } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';

type Taken = BookingDetail['addons'][number];

const keys = [orpc.bookings.key(), orpc.departures.key(), orpc.operations.key(), orpc.addons.key()];

const nameOf = (passenger: BookingDetail['passengers'][number]) =>
  [passenger.firstName, passenger.lastName].filter(Boolean).join(' ');

const RemoveAddon = ({ taken }: { taken: Taken }) => {
  const { t } = useTranslation('tms');
  const remove = useMutation(orpc.bookingAddons.remove.mutationOptions(useAfterChange(keys)));

  return (
    <Button
      size="sm"
      variant="ghost"
      disabled={remove.isPending}
      onClick={() => remove.mutate({ id: taken.id })}
    >
      {t('Remove')}
    </Button>
  );
};

const AddonForm = ({ booking, onClose }: { booking: BookingDetail; onClose: () => void }) => {
  const { t } = useTranslation('tms');

  const catalogue = useQuery(
    orpc.addons.list.queryOptions({ input: { tourId: booking.tourId, active: true } }),
  );

  const add = useMutation(orpc.bookingAddons.add.mutationOptions(useAfterChange(keys, onClose)));
  const addons = catalogue.data ?? [];
  const [picked, setPicked] = useState('');
  const chosen = addons.find((addon) => addon.id === (picked || addons[0]?.id));

  const save = (form: FormData) =>
    add.mutate({
      bookingId: booking.id,
      addonId: text(form, 'addonId'),
      passengerId: chosen?.unit === 'per_passenger' ? optional(form, 'passengerId') : null,
      quantity: int(form, 'quantity') || 1,
    });

  return (
    <PanelSection title={t('Add add-on')}>
      <SaveForm
        save={save}
        error={add.error}
        pending={add.isPending}
        submit={t('Add add-on')}
        onCancel={onClose}
      >
        <FormGroup title={t('Basic information')}>
          <FormSelect
            icon={IconPuzzle}
            label={t('Add-on')}
            name="addonId"
            required
            onChange={setPicked}
            options={addons.map((addon) => addon.id)}
            names={Object.fromEntries(
              addons.map((addon) => [
                addon.id,
                `${addon.name} · ${money(addon.price, booking.currency)}`,
              ]),
            )}
          />
          {chosen?.unit === 'per_passenger' && (
            <FormSelect
              icon={IconUser}
              label={t('Passenger')}
              name="passengerId"
              required
              options={booking.passengers.map((passenger) => passenger.id)}
              names={Object.fromEntries(
                booking.passengers.map((passenger) => [passenger.id, nameOf(passenger)]),
              )}
            />
          )}
          <FormInput
            icon={IconHash}
            label={t('Quantity')}
            name="quantity"
            type="number"
            min={1}
            max={chosen?.maxQuantity ?? undefined}
            defaultValue={1}
          />
        </FormGroup>
      </SaveForm>
    </PanelSection>
  );
};

const columnsOf = (booking: BookingDetail, manage: boolean): Column<Taken>[] => {
  const passengers = new Map(booking.passengers.map((passenger) => [passenger.id, passenger]));

  const whoTakes = (row: Taken) => {
    const passenger = row.passengerId ? passengers.get(row.passengerId) : undefined;

    return passenger ? nameOf(passenger) : label(row.unit);
  };

  return [
    { header: 'Add-on', cell: (row) => row.name },
    { header: 'For', cell: whoTakes },
    { header: 'Day', cell: (row) => row.dayNumber ?? '' },
    {
      header: 'Price',
      cell: (row) => `${row.quantity} × ${money(row.unitPrice, booking.currency)}`,
      align: 'end',
    },
    ...(manage ? [{ header: 'Actions', cell: (row: Taken) => <RemoveAddon taken={row} /> }] : []),
  ];
};

/** Extras the booking took, at the price they were sold for. Adding or removing one prices the booking again. */
export const BookingAddons = ({ booking }: { booking: BookingDetail }) => {
  const { t } = useTranslation('tms');
  const { can, needs } = useAccess();
  const [adding, setAdding] = useState(false);

  if (needs('addons')) return null;

  const manage =
    can('tms.booking.manage') && ['pending', 'on_hold', 'confirmed'].includes(booking.status);

  if (adding) return <AddonForm booking={booking} onClose={() => setAdding(false)} />;

  return (
    <Section
      title={t('Add-ons')}
      actions={
        manage && (
          <Button variant="outline" onClick={() => setAdding(true)}>
            <IconPlus />
            {t('Add add-on')}
          </Button>
        )
      }
    >
      <DataList
        rows={booking.addons}
        rowKey={(row) => row.id}
        columns={columnsOf(booking, manage)}
        empty={t('No add-ons')}
      />
    </Section>
  );
};
