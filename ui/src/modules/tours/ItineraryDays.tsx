import {
  IconActivity,
  IconBed,
  IconBus,
  IconClock,
  IconMapPin,
  IconNotes,
  IconChevronRight,
  IconPlus,
  IconTag,
  IconToolsKitchen2,
  IconTrash,
} from '@tabler/icons-react';
import { Button } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { FormTime } from '~/components/DateFields.tsx';
import { FormInput, FormTextarea, useErrors } from '~/components/Forms.tsx';
import { SupplierPicker } from '~/components/RecordPickers.tsx';
import type { Outputs } from '~/lib/api.ts';
import { itemsOf, text } from '~/lib/form.ts';

import { ImageField, imageIdsOf } from './ImageField.tsx';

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

export const entryOf = (form: FormData, { key, dayNumber, day }: Entry) => {
  const field = (name: string) => text(form, `${name}-${key}`);

  return {
    // A saved day keeps its id, and with it its translations.
    id: day?.id,
    dayNumber,
    title: field('title'),
    imageIds: imageIdsOf(form, `imageIds-${key}`),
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

const DayExtras = ({ day, name }: { day?: Day; name: (field: string) => string }) => {
  const { t } = useTranslation('tms');

  return (
    <>
      <SupplierPicker
        name={name('supplierId')}
        none={{ value: NO_SUPPLIER, label: t('None') }}
        defaultValue={day?.supplierId ? { id: day.supplierId, name: day.supplierName ?? '' } : null}
      />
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
    </>
  );
};

/** Short fields pair up in two columns once the day is wide enough. */
const PAIRS = 'grid gap-x-6 gap-y-2 @2xl:grid-cols-2';

const EntryFields = ({ entry: { key, day }, disabled }: { entry: Entry; disabled: boolean }) => {
  const { t } = useTranslation('tms');
  const name = (field: string) => `${field}-${key}`;

  return (
    <fieldset disabled={disabled} className="flex flex-col gap-2">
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
      <div className={PAIRS}>
        <FormInput
          icon={IconMapPin}
          label={t('Location')}
          name={name('location')}
          defaultValue={day?.location}
        />
        <FormInput
          icon={IconBed}
          label={t('Stay')}
          name={name('accommodation')}
          defaultValue={day?.accommodation}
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
          icon={IconBus}
          label={t('Transport')}
          name={name('transport')}
          defaultValue={day?.transport}
        />
        <DayExtras day={day} name={name} />
      </div>
      <FormTextarea
        icon={IconNotes}
        label={t('Notes')}
        name={name('notes')}
        rows={2}
        defaultValue={day?.notes}
      />
      <ImageField
        name={name('imageIds')}
        label={t('Day images')}
        initial={day?.imageIds}
        limit={5}
        disabled={disabled}
      />
    </fieldset>
  );
};

/** One entry's fields, under its number and remove button. */
const EntryRow = ({
  entry,
  index,
  counted,
  disabled,
  onRemove,
}: {
  entry: Entry;
  index: number;
  counted: boolean;
  disabled: boolean;
  onRemove: () => void;
}) => {
  const { t } = useTranslation('tms');

  return (
    <div className="flex flex-col gap-2 border-t pt-3 first:border-t-0 first:pt-0">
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
                day: entry.dayNumber,
              })}
              onClick={onRemove}
            >
              <IconTrash />
            </Button>
          )}
        </div>
      )}
      <EntryFields entry={entry} disabled={disabled} />
    </div>
  );
};

/** The entries whose fields the last submit found a problem in. */
const useInvalid = (entries: Entry[]) => {
  const names = Object.keys(useErrors());

  return entries.some((entry) => names.some((name) => name.endsWith(`-${entry.key}`)));
};

/**
 * One day folded to its titles; opened, its entries in order, each removable, with
 * "Хөтөлбөр нэмэх" under them. A closed day keeps its fields, and opens when one is wrong.
 */
export const DayEntries = ({
  dayNumber,
  entries,
  disabled,
  open,
  onOpenChange,
  onAdd,
  onRemove,
}: {
  dayNumber: number;
  entries: Entry[];
  disabled: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAdd: () => void;
  onRemove: (key: string) => void;
}) => {
  const { t } = useTranslation('tms');
  const invalid = useInvalid(entries);
  const counted = entries.length > 1;
  const titles = entries.flatMap((entry) => (entry.day?.title ? [entry.day.title] : []));

  return (
    <details
      open={open || invalid}
      onToggle={(event) => {
        if (event.currentTarget.open !== open) onOpenChange(event.currentTarget.open);
      }}
      className="group border-b py-1"
    >
      <summary className="flex h-8 cursor-pointer list-none items-center gap-1.5 rounded px-1 text-sm hover:bg-accent [&::-webkit-details-marker]:hidden">
        <IconChevronRight
          aria-hidden
          className="size-3.5 flex-none text-muted-foreground transition-transform group-open:rotate-90"
        />
        <span className="flex-none font-medium">{t('Day {{n}}', { n: dayNumber })}</span>
        <span className="truncate text-muted-foreground">
          {titles.length ? titles.join(' · ') : t('No plan for this day')}
        </span>
      </summary>
      <div className="@container mx-1 mt-1 mb-3 flex flex-col gap-3 rounded-lg border bg-card p-3">
        {entries.map((entry, index) => (
          <EntryRow
            key={entry.key}
            entry={entry}
            index={index}
            counted={counted}
            disabled={disabled}
            onRemove={() => onRemove(entry.key)}
          />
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
      </div>
    </details>
  );
};
