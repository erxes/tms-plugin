import type { Addon } from './AddonPanel.tsx';
import {
  IconCalendar,
  IconCoins,
  IconHash,
  IconListNumbers,
  IconNotes,
  IconTag,
  IconToggleRight,
  IconUsers,
} from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { toAmountInput, fromAmountInput, type TRecordDraftProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { OptionalSection, MoreFields } from '~/components/OptionalSection.tsx';
import { FormCheck } from '~/components/CheckFields.tsx';
import { FormGroup, FormInput, FormSelect, FormTextarea } from '~/components/Forms.tsx';
import { Loaded } from '~/components/Panel.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import { TranslatedFields, translationsOf } from '~/components/TranslatedFields.tsx';
import type { Tour } from '~/lib/api.ts';
import { checked, int, optionalInt, text } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { ADDON_UNITS, oneOf } from '~/lib/options.ts';
import { orpc } from '~/orpc.ts';
import { useDraftTour } from './draftTour.ts';

const fieldsOf = (form: FormData, currency: string) => ({
  name: text(form, 'name'),
  description: text(form, 'description'),
  unit: oneOf(ADDON_UNITS, text(form, 'unit')),
  price: fromAmountInput(text(form, 'price') || '0', currency),
  maxQuantity: optionalInt(form, 'maxQuantity'),
  dayNumber: optionalInt(form, 'dayNumber'),
  active: checked(form, 'active'),
  position: int(form, 'position'),
  translations: translationsOf(form),
});

const AddonLimits = ({ tour, addon }: { tour: Tour; addon?: Addon }) => {
  const { t } = useTranslation('tms');

  return (
    <MoreFields>
      <OptionalSection
        filled={!!(addon?.dayNumber ?? addon?.maxQuantity ?? addon?.position)}
        label={t('Day, quantity and order')}
        icon={IconListNumbers}
      >
        <FormInput
          icon={IconCalendar}
          label={t('Day')}
          name="dayNumber"
          defaultValue={addon?.dayNumber ?? undefined}
          type="number"
          min={1}
          max={tour.durationDays}
          hint={t('The itinerary day of an optional excursion.')}
        />
        <FormInput
          icon={IconHash}
          label={t('At most')}
          name="maxQuantity"
          max={10000}
          defaultValue={addon?.maxQuantity ?? undefined}
          placeholder={t('No limit')}
          type="number"
          min={1}
          hint={t('Most one booking or passenger can take.')}
        />
        <FormInput
          icon={IconListNumbers}
          label={t('Order')}
          name="position"
          max={10000}
          defaultValue={addon?.position === 0 ? undefined : addon?.position}
          type="number"
          min={0}
          placeholder="0"
        />
      </OptionalSection>
    </MoreFields>
  );
};

const AddonFields = ({ tour, addon }: { tour: Tour; addon?: Addon }) => {
  const { t } = useTranslation('tms');

  return (
    <TranslatedFields item={addon} own={tour.contentLanguage}>
      <FormGroup title={t('Basic information')}>
        <FormInput
          icon={IconTag}
          label={t('Name')}
          name="name"
          maxLength={200}
          defaultValue={addon?.name ?? undefined}
          placeholder={t('e.g. Airport pickup')}
          required
        />
        <FormTextarea
          icon={IconNotes}
          label={t('Description')}
          name="description"
          defaultValue={addon?.description ?? undefined}
        />
      </FormGroup>
      <FormGroup title={t('Selling')}>
        <FormInput
          icon={IconCoins}
          label={t('Price')}
          name="price"
          defaultValue={addon ? toAmountInput(addon.price, tour.currency) : undefined}
          type="number"
          step="any"
          min={0}
          required
          placeholder={tour.currency}
        />
        <FormSelect
          icon={IconUsers}
          label={t('Charged')}
          name="unit"
          options={ADDON_UNITS}
          defaultValue={addon?.unit ?? 'per_passenger'}
        />
        <FormCheck
          icon={IconToggleRight}
          label={t('On sale')}
          name="active"
          defaultChecked={addon?.active ?? true}
        />
      </FormGroup>
      <AddonLimits tour={tour} addon={addon} />
    </TranslatedFields>
  );
};

const NewAddon = ({
  tour,
  onCreated,
  onCancel,
}: { tour: Tour } & Omit<TRecordDraftProps, 'defaults'>) => {
  const { t } = useTranslation('tms');

  const create = useMutation(
    orpc.addons.create.mutationOptions(
      useAfterChange([orpc.addons.key()], (saved: { id: string }) => onCreated(saved.id)),
    ),
  );

  return (
    <SaveForm
      save={(form) => create.mutate({ tourId: tour.id, ...fieldsOf(form, tour.currency) })}
      error={create.error}
      pending={create.isPending}
      submit={t('Add add-on')}
      onCancel={onCancel}
    >
      <AddonFields tour={tour} />
    </SaveForm>
  );
};

/** The side panel's form for a tour's new add-on, opened with the tour's id. */
export const AddonNew = ({ defaults, ...draft }: TRecordDraftProps) => (
  <Loaded query={useDraftTour(defaults)}>{(tour) => <NewAddon tour={tour} {...draft} />}</Loaded>
);

export const AddonEdit = ({
  tour,
  addon,
  done,
}: {
  tour: Tour;
  addon: Addon;
  done: () => void;
}) => {
  const update = useMutation(
    orpc.addons.update.mutationOptions(useAfterChange([orpc.addons.key()], done)),
  );

  return (
    <SaveForm
      save={(form) => update.mutate({ id: addon.id, ...fieldsOf(form, tour.currency) })}
      error={update.error}
      pending={update.isPending}
      lockWhileSaving
      onCancel={done}
    >
      <AddonFields tour={tour} addon={addon} />
    </SaveForm>
  );
};
