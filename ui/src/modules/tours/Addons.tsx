import { useMutation, useQuery } from '@tanstack/react-query';
import {
  IconCalendar,
  IconCoins,
  IconHash,
  IconListNumbers,
  IconNotes,
  IconPlus,
  IconTag,
  IconToggleRight,
  IconUsers,
} from '@tabler/icons-react';
import { Button, PanelSection, fromAmountInput, toAmountInput } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RowButton } from '~/components/Cells.tsx';
import { FormCheck } from '~/components/CheckFields.tsx';
import { type Column, DataList } from '~/components/DataList.tsx';
import { FormInput, FormSelect, FormTextarea } from '~/components/Forms.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import { Section } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Outputs, Tour } from '~/lib/api.ts';
import { checked, int, optionalInt, text } from '~/lib/form.ts';
import { label, money } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { ADDON_UNITS, oneOf } from '~/lib/options.ts';
import { orpc } from '~/orpc.ts';
import { AddFromLibrary } from './AddFromLibrary.tsx';

type Addon = Outputs['addons']['list'][number];

const RemoveAddon = ({ addon }: { addon: Addon }) => {
  const { t } = useTranslation('tms');

  const remove = useMutation(
    orpc.addons.remove.mutationOptions(useAfterChange([orpc.addons.key()])),
  );

  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={remove.isPending}
      onClick={() => remove.mutate({ id: addon.id })}
    >
      {t('Remove')}
    </Button>
  );
};

const columnsOf = (currency: string, edit?: (addon: Addon) => void): Column<Addon>[] => [
  {
    header: 'Name',
    cell: (row) => (edit ? <RowButton onClick={() => edit(row)}>{row.name}</RowButton> : row.name),
  },
  { header: 'Price', cell: (row) => money(row.price, currency), align: 'end' },
  { header: 'Charged', cell: (row) => label(row.unit) },
  { header: 'Day', cell: (row) => row.dayNumber ?? '' },
  { header: 'At most', cell: (row) => row.maxQuantity ?? '' },
  { header: 'On sale', cell: (row) => (row.active ? '✓' : '') },
  ...(edit ? [{ header: 'Actions', cell: (row: Addon) => <RemoveAddon addon={row} /> }] : []),
];

const fieldsOf = (form: FormData, currency: string) => ({
  name: text(form, 'name'),
  description: text(form, 'description'),
  unit: oneOf(ADDON_UNITS, text(form, 'unit')),
  price: fromAmountInput(text(form, 'price') || '0', currency),
  maxQuantity: optionalInt(form, 'maxQuantity'),
  dayNumber: optionalInt(form, 'dayNumber'),
  active: checked(form, 'active'),
  position: int(form, 'position'),
});

const AddonFields = ({ tour, addon }: { tour: Tour; addon?: Addon }) => {
  const { t } = useTranslation('tms');

  return (
    <>
      <FormInput icon={IconTag} label={t('Name')} name="name" required defaultValue={addon?.name} />
      <FormTextarea
        icon={IconNotes}
        label={t('Description')}
        name="description"
        defaultValue={addon?.description}
      />
      <FormInput
        icon={IconCoins}
        label={t('Price')}
        name="price"
        type="number"
        step="any"
        min={0}
        required
        placeholder={tour.currency}
        defaultValue={addon ? toAmountInput(addon.price, tour.currency) : undefined}
      />
      <FormSelect
        icon={IconUsers}
        label={t('Charged')}
        name="unit"
        options={ADDON_UNITS}
        defaultValue={addon?.unit ?? 'per_passenger'}
      />
      <FormInput
        icon={IconCalendar}
        label={t('Day')}
        name="dayNumber"
        type="number"
        min={1}
        max={tour.durationDays}
        hint={t('The itinerary day of an optional excursion.')}
        defaultValue={addon?.dayNumber ?? ''}
      />
      <FormInput
        icon={IconHash}
        label={t('At most')}
        name="maxQuantity"
        type="number"
        min={1}
        hint={t('Most one booking or passenger can take.')}
        defaultValue={addon?.maxQuantity ?? ''}
      />
      <FormInput
        icon={IconListNumbers}
        label={t('Order')}
        name="position"
        type="number"
        min={0}
        defaultValue={addon?.position ?? 0}
      />
      <FormCheck
        icon={IconToggleRight}
        label={t('On sale')}
        name="active"
        defaultChecked={addon?.active ?? true}
      />
    </>
  );
};

const AddonForm = ({ tour, addon, onDone }: { tour: Tour; addon?: Addon; onDone: () => void }) => {
  const { t } = useTranslation('tms');
  const after = useAfterChange([orpc.addons.key()], onDone);
  const create = useMutation(orpc.addons.create.mutationOptions(after));
  const update = useMutation(orpc.addons.update.mutationOptions(after));
  const saving = addon ? update : create;

  const save = (form: FormData) => {
    const fields = fieldsOf(form, tour.currency);

    if (addon) update.mutate({ id: addon.id, ...fields });
    else create.mutate({ tourId: tour.id, ...fields });
  };

  return (
    <PanelSection title={addon ? t('Edit add-on') : t('New add-on')}>
      <SaveForm
        save={save}
        error={saving.error}
        pending={saving.isPending}
        submit={addon ? t('Save add-on') : t('Add add-on')}
        onCancel={onDone}
      >
        <AddonFields tour={tour} addon={addon} />
      </SaveForm>
    </PanelSection>
  );
};

/** Extras a tour sells with its bookings: optional excursions on an itinerary day, transfers, rentals. */
export const Addons = ({ tour }: { tour: Tour }) => {
  const { t } = useTranslation('tms');
  const manage = useAccess().can('tms.tour.manage');
  const addons = useQuery(orpc.addons.list.queryOptions({ input: { tourId: tour.id } }));
  const [editing, setEditing] = useState<Addon | 'new' | null>(null);

  if (editing) {
    return (
      <AddonForm
        tour={tour}
        addon={editing === 'new' ? undefined : editing}
        onDone={() => setEditing(null)}
      />
    );
  }

  return (
    <Section
      title={t('Add-ons')}
      actions={
        manage && (
          <div className="flex items-center gap-2">
            <AddFromLibrary tour={tour} />
            <Button variant="outline" onClick={() => setEditing('new')}>
              <IconPlus />
              {t('New add-on')}
            </Button>
          </div>
        )
      }
    >
      <DataList
        rows={addons.data ?? []}
        rowKey={(row) => row.id}
        columns={columnsOf(tour.currency, manage ? setEditing : undefined)}
        pending={addons.isPending}
        error={addons.error}
        empty={t('No add-ons yet')}
      />
    </Section>
  );
};
