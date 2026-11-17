import {
  IconActivity,
  IconBed,
  IconBuildingStore,
  IconBus,
  IconClock,
  IconMapPin,
  IconNotes,
  IconPlus,
  IconTag,
  IconToolsKitchen2,
  IconTrash,
} from '@tabler/icons-react';
import { Button } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { FormTime } from '~/components/DateFields.tsx';
import { FormGroup, FormInput, FormSelect, FormTextarea } from '~/components/Forms.tsx';
import type { Outputs, Supplier } from '~/lib/api.ts';
import { itemsOf, text } from '~/lib/form.ts';

type Day = Outputs['itineraries']['get']['days'][number];

/** One plan entry on the page: a saved row, or one the member added, named by `key`. */
export interface Entry {
  key: string;
  dayNumber: number;
  day?: Day;
}

let added = 0;

/** A new, empty entry on `dayNumber`. */
export const newEntry = (dayNumber: number): Entry => {
  added += 1;

  return { key: `new-${added}`, dayNumber };
};

/** The saved entries, plus an empty one for each day of the tour that has none. */
export const entriesOf = (days: Day[], durationDays: number): Entry[] => [
  ...days.map((day) => ({ key: day.id, dayNumber: day.dayNumber, day })),
  ...Array.from({ length: durationDays }, (_, index) => index + 1)
    .filter((dayNumber) => !days.some((day) => day.dayNumber === dayNumber))
    .map(newEntry),
];

export const entryOf = (form: FormData, { key, dayNumber }: Entry) => {
  const field = (name: string) => text(form, `${name}-${key}`);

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
    activities: itemsOf(field('activities')),
    meals: itemsOf(field('meals')),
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

const EntryFields = ({
  entry: { key, day },
  disabled,
  suppliers,
}: {
  entry: Entry;
  disabled: boolean;
  suppliers: Supplier[];
}) => {
  const { t } = useTranslation('tms');
  const name = (field: string) => `${field}-${key}`;

  return (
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
        label={t('Stay')}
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
  );
};

/** One day's entries in order, each removable, with "Хөтөлбөр нэмэх" under them. */
export const DayEntries = ({
  dayNumber,
  entries,
  disabled,
  suppliers,
  onAdd,
  onRemove,
}: {
  dayNumber: number;
  entries: Entry[];
  disabled: boolean;
  suppliers: Supplier[];
  onAdd: () => void;
  onRemove: (key: string) => void;
}) => {
  const { t } = useTranslation('tms');
  const counted = entries.length > 1;

  return (
    <FormGroup title={t('Day {{n}}', { n: dayNumber })}>
      {entries.map((entry, index) => (
        <div
          key={entry.key}
          className="flex flex-col gap-3 border-t pt-3 first:border-t-0 first:pt-0"
        >
          {(counted || !disabled) && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">
                {t('Entry {{n}}', { n: index + 1 })}
              </span>
              {!disabled && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t('Remove entry {{n}} of day {{day}}', {
                    n: index + 1,
                    day: dayNumber,
                  })}
                  onClick={() => onRemove(entry.key)}
                >
                  <IconTrash />
                </Button>
              )}
            </div>
          )}
          <EntryFields entry={entry} disabled={disabled} suppliers={suppliers} />
        </div>
      ))}
      {!entries.length && (
        <p className="text-xs text-muted-foreground">{t('No plan for this day')}</p>
      )}
      {!disabled && (
        <Button type="button" variant="outline" className="self-start" onClick={onAdd}>
          <IconPlus />
          {t('Add entry')}
        </Button>
      )}
    </FormGroup>
  );
};
