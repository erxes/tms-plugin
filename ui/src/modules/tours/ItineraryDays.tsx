import {
  IconActivity,
  IconBed,
  IconBuildingStore,
  IconBus,
  IconClock,
  IconMapPin,
  IconNotes,
  IconTag,
  IconToolsKitchen2,
} from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { FormTime } from '~/components/DateFields.tsx';
import { FormGroup, FormInput, FormSelect, FormTextarea } from '~/components/Forms.tsx';
import type { Outputs, Supplier } from '~/lib/api.ts';
import { text } from '~/lib/form.ts';

type Day = Outputs['itineraries']['get']['days'][number];

const listOf = (value: string) =>
  value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

export const dayOf = (form: FormData, dayNumber: number) => {
  const field = (name: string) => text(form, `${name}-${dayNumber}`);

  return {
    dayNumber,
    title: field('title'),
    description: field('description'),
    location: field('location'),
    startTime: field('startTime') || null,
    endTime: field('endTime') || null,
    accommodation: field('accommodation'),
    transport: field('transport'),
    supplierId: field('supplierId') === NO_SUPPLIER ? null : field('supplierId') || null,
    activities: listOf(field('activities')),
    meals: listOf(field('meals')),
    notes: field('notes'),
  };
};

const NO_SUPPLIER = 'none';

const DayExtras = ({
  day,
  name,
  suppliers,
}: {
  day?: Day;
  name: (field: string) => string;
  suppliers: Supplier[];
}) => {
  const { t } = useTranslation('tms');

  return (
    <>
      <FormInput
        icon={IconToolsKitchen2}
        label={t('Meals')}
        hint={t('Separate with commas.')}
        name={name('meals')}
        defaultValue={day?.meals.join(', ')}
      />
      <FormInput
        icon={IconActivity}
        label={t('Activities')}
        hint={t('Separate with commas.')}
        name={name('activities')}
        defaultValue={day?.activities.join(', ')}
      />
      <FormSelect
        icon={IconBuildingStore}
        label={t('Supplier')}
        name={name('supplierId')}
        options={[NO_SUPPLIER, ...suppliers.map((row) => row.id)]}
        names={{
          [NO_SUPPLIER]: t('None'),
          ...Object.fromEntries(suppliers.map((row) => [row.id, row.name])),
        }}
        defaultValue={day?.supplierId ?? NO_SUPPLIER}
      />
    </>
  );
};

export const DayFields = ({
  dayNumber,
  day,
  disabled,
  suppliers,
}: {
  dayNumber: number;
  day?: Day;
  disabled: boolean;
  suppliers: Supplier[];
}) => {
  const { t } = useTranslation('tms');
  const name = (field: string) => `${field}-${dayNumber}`;

  return (
    <FormGroup title={t('Day {{n}}', { n: dayNumber })}>
      <fieldset disabled={disabled} className="contents">
        <FormInput
          icon={IconTag}
          label={t('Title')}
          name={name('title')}
          required
          defaultValue={day?.title}
        />
        <FormTextarea
          icon={IconNotes}
          label={t('Description')}
          name={name('description')}
          rows={2}
          defaultValue={day?.description}
        />
        <FormInput
          icon={IconMapPin}
          label={t('Location')}
          name={name('location')}
          defaultValue={day?.location}
        />
        <FormTime
          icon={IconClock}
          label={t('Starts')}
          name={name('startTime')}
          defaultValue={day?.startTime ?? ''}
        />
        <FormTime
          icon={IconClock}
          label={t('Ends')}
          name={name('endTime')}
          defaultValue={day?.endTime ?? ''}
        />
        <FormInput
          icon={IconBed}
          label={t('Accommodation')}
          name={name('accommodation')}
          defaultValue={day?.accommodation}
        />
        <FormInput
          icon={IconBus}
          label={t('Transport')}
          name={name('transport')}
          defaultValue={day?.transport}
        />
        <DayExtras day={day} name={name} suppliers={suppliers} />
        <FormTextarea
          icon={IconNotes}
          label={t('Notes')}
          name={name('notes')}
          rows={2}
          defaultValue={day?.notes}
        />
      </fieldset>
    </FormGroup>
  );
};
