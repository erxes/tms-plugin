import {
  IconActivity,
  IconArrowDown,
  IconArrowUp,
  IconBed,
  IconBus,
  IconClock,
  IconChevronRight,
  IconMapPin,
  IconNotes,
  IconPlus,
  IconTag,
  IconToolsKitchen2,
  IconTrash,
} from '@tabler/icons-react';
import { Button } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { FormTime } from '~/components/DateFields.tsx';
import { FormGroup, FormInput, FormTextarea, useErrors } from '~/components/Forms.tsx';
import { SupplierPicker } from '~/components/RecordPickers.tsx';
import { DailyGuidance } from './DailyGuidance.tsx';
import { type Day, type Entry, NO_SUPPLIER } from './entries.ts';

const DayExtras = ({ day, name }: { day?: Day; name: (field: string) => string }) => {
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
      <SupplierPicker
        name={name('supplierId')}
        none={{ value: NO_SUPPLIER, label: t('None') }}
        defaultValue={day?.supplierId ? { id: day.supplierId, name: day.supplierName ?? '' } : null}
      />
    </>
  );
};

interface EntryFieldsProps {
  entry: Entry;
  disabled: boolean;
  itinerary?: boolean;
}

const EntryFields = ({ entry, disabled, itinerary }: EntryFieldsProps) => {
  const { t } = useTranslation('tms');
  const { key, day } = entry;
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
      {itinerary && <DailyGuidance name={name} values={day} />}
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
      <DayExtras day={day} name={name} />
      <FormTextarea
        icon={IconNotes}
        label={itinerary ? t('Private staff notes') : t('Notes')}
        name={name('notes')}
        rows={2}
        defaultValue={day?.notes}
      />
    </fieldset>
  );
};

interface Changes {
  onAdd: () => void;
  onRemove: (key: string) => void;
  onMove: (key: string, by: -1 | 1) => void;
}

/** An entry's place in its day, and the buttons that move or remove it. */
const EntryHeader = ({
  entry,
  index,
  count,
  dayNumber,
  disabled,
  onRemove,
  onMove,
}: {
  entry: Entry;
  index: number;
  count: number;
  dayNumber: number;
  disabled: boolean;
} & Omit<Changes, 'onAdd'>) => {
  const { t } = useTranslation('tms');
  const which = { n: index + 1, day: dayNumber };

  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-xs text-muted-foreground">{t('Entry {{n}}', { n: index + 1 })}</span>
      {!disabled && (
        <span className="flex items-center gap-1">
          {count > 1 && (
            <>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                disabled={index === 0}
                aria-label={t('Move entry {{n}} of day {{day}} earlier', which)}
                onClick={() => onMove(entry.key, -1)}
              >
                <IconArrowUp />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                disabled={index === count - 1}
                aria-label={t('Move entry {{n}} of day {{day}} later', which)}
                onClick={() => onMove(entry.key, 1)}
              >
                <IconArrowDown />
              </Button>
            </>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t('Remove entry {{n}} of day {{day}}', which)}
            onClick={() => onRemove(entry.key)}
          >
            <IconTrash />
          </Button>
        </span>
      )}
    </div>
  );
};

/** The entries whose fields the last submit found a problem in. */
const useInvalid = (entries: Entry[]) => {
  const names = Object.keys(useErrors());

  return entries.some((entry) => names.some((name) => name.endsWith(`-${entry.key}`)));
};

type DayEntriesProps = {
  dayNumber: number;
  entries: Entry[];
  disabled: boolean;
  /** An itinerary's entries, which take traveller guidance; a quotation's don't. */
  itinerary?: boolean;
  /** What else the day shows under its entries: its pictures. */
  children?: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** The day's own menu, on the right of its folded header. */
  actions?: ReactNode;
} & Changes;

/** One day's entries in order, each movable and removable, with "Add entry" under them. */
export const DayEntries = ({
  dayNumber,
  entries,
  disabled,
  itinerary,
  onAdd,
  children,
  open,
  onOpenChange,
  actions,
  ...changes
}: DayEntriesProps) => {
  const { t } = useTranslation('tms');

  const invalid = useInvalid(entries);

  const fields = (
    <>
      {entries.map((entry, index) => (
        <div
          key={entry.key}
          className="flex flex-col gap-3 border-t pt-3 first:border-t-0 first:pt-0"
        >
          {(entries.length > 1 || !disabled) && (
            <EntryHeader
              entry={entry}
              index={index}
              count={entries.length}
              dayNumber={dayNumber}
              disabled={disabled}
              {...changes}
            />
          )}
          <EntryFields entry={entry} disabled={disabled} itinerary={itinerary} />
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
      {children}
    </>
  );

  if (!onOpenChange)
    return <FormGroup title={t('Day {{n}}', { n: dayNumber })}>{fields}</FormGroup>;
  const titles = entries.flatMap((entry) => (entry.day?.title ? [entry.day.title] : []));

  return (
    <div className="relative">
      <details
        open={invalid || (open ?? false)}
        onToggle={(event) => {
          if (event.currentTarget.open !== open) onOpenChange(event.currentTarget.open);
        }}
        className="group border-b py-1"
      >
        <summary className="flex h-8 cursor-pointer list-none items-center gap-1.5 rounded px-1 pr-10 text-sm hover:bg-accent [&::-webkit-details-marker]:hidden">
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
          {fields}
        </div>
      </details>
      {actions && <div className="absolute top-1 right-1">{actions}</div>}
    </div>
  );
};
