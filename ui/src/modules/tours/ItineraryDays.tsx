import {
  IconActivity,
  IconArrowDown,
  IconArrowUp,
  IconBed,
  IconBus,
  IconClock,
  IconMapPin,
  IconNotes,
  IconPlus,
  IconTag,
  IconTrash,
} from '@tabler/icons-react';
import { Button } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { FormTime } from '~/components/DateFields.tsx';
import { FormGroup, FormInput, FormTextarea, useErrors } from '~/components/Forms.tsx';
import { TagsField } from '~/components/TagsField.tsx';
import { SupplierPicker } from '~/components/RecordPickers.tsx';
import { DailyGuidance } from './DailyGuidance.tsx';
import { MealsField } from './MealsField.tsx';
import { type Entry, NO_SUPPLIER } from './entries.ts';

interface EntryFieldsProps {
  entry: Entry;
  disabled: boolean;
  itinerary?: boolean;
  /** Whether the entry needs its title: an itinerary's empty entry is left out of the save. */
  titled: boolean;
}

type Part = Pick<Entry, 'day'> & { name: (field: string) => string };

/** What the day is: its title, what happens and where. */
const Words = ({ day, name, titled }: Part & { titled: boolean }) => {
  const { t } = useTranslation('tms');

  return (
    <>
      <FormInput
        icon={IconTag}
        label={t('Title')}
        name={name('title')}
        required={titled}
        defaultValue={day?.title}
      />
      <FormTextarea
        icon={IconNotes}
        label={t('Description')}
        name={name('description')}
        rows={4}
        defaultValue={day?.description}
      />
      <FormInput
        icon={IconMapPin}
        label={t('Location')}
        name={name('location')}
        defaultValue={day?.location}
      />
    </>
  );
};

const Times = ({ day, name }: Part) => {
  const { t } = useTranslation('tms');

  return (
    <>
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
    </>
  );
};

/** Where travellers sleep, what they eat, how they get there and what they do. */
const Logistics = ({ day, name }: Part) => {
  const { t } = useTranslation('tms');

  return (
    <>
      <FormInput
        icon={IconBed}
        label={t('Stay')}
        name={name('accommodation')}
        defaultValue={day?.accommodation}
      />
      <MealsField name={name('meals')} defaultValue={day?.meals} />
      <FormInput
        icon={IconBus}
        label={t('Transport')}
        name={name('transport')}
        defaultValue={day?.transport}
      />
      <TagsField
        icon={IconActivity}
        label={t('Activities')}
        name={name('activities')}
        placeholder={t('Type one and press Enter')}
        defaultValue={day?.activities}
      />
    </>
  );
};

/** What staff keep to themselves: who supplies the day, and their notes. */
const Staff = ({ day, name, notes }: Part & { notes: string }) => {
  const { t } = useTranslation('tms');

  return (
    <>
      <SupplierPicker
        name={name('supplierId')}
        none={{ value: NO_SUPPLIER, label: t('None') }}
        defaultValue={day?.supplierId ? { id: day.supplierId, name: day.supplierName ?? '' } : null}
      />
      <FormTextarea
        icon={IconNotes}
        label={notes}
        name={name('notes')}
        rows={2}
        defaultValue={day?.notes}
      />
    </>
  );
};

const EntryFields = ({ entry, disabled, itinerary, titled }: EntryFieldsProps) => {
  const { t } = useTranslation('tms');
  const { key, day } = entry;
  const part = { day, name: (field: string) => `${field}-${key}` };

  if (!itinerary)
    return (
      <fieldset disabled={disabled} className="contents">
        <Words {...part} titled={titled} />
        <Times {...part} />
        <Logistics {...part} />
        <Staff {...part} notes={t('Notes')} />
      </fieldset>
    );

  return (
    <fieldset disabled={disabled} className="contents">
      <FormGroup title={t('What happens')}>
        <Words {...part} titled={titled} />
      </FormGroup>
      <FormGroup title={t('Stay, meals and transport')}>
        <Logistics {...part} />
      </FormGroup>
      <DailyGuidance name={part.name} values={day} open={!!day?.startTime || !!day?.endTime}>
        <Times {...part} />
      </DailyGuidance>
      <FormGroup title={t('For staff only')}>
        <Staff {...part} notes={t('Private staff notes')} />
      </FormGroup>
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
export const useInvalid = () => {
  const names = Object.keys(useErrors());

  return (entries: Entry[]) =>
    entries.some((entry) => names.some((name) => name.endsWith(`-${entry.key}`)));
};

type DayFieldsProps = {
  dayNumber: number;
  entries: Entry[];
  disabled: boolean;
  /** An itinerary's entries, which take traveller guidance; a quotation's don't. */
  itinerary?: boolean;
  /** What else the day shows under its entries: its pictures. */
  children?: ReactNode;
  /** Which entries hold words, and so need a title; every entry when left out. */
  written?: (entry: Entry) => boolean;
} & Changes;

/** One day's entries in order, each movable and removable, with "Add entry" under them. */
export const DayFields = ({
  dayNumber,
  entries,
  disabled,
  itinerary,
  onAdd,
  children,
  written,
  ...changes
}: DayFieldsProps) => {
  const { t } = useTranslation('tms');

  return (
    <>
      {entries.map((entry, index) => (
        <div
          key={entry.key}
          data-entry={entry.key}
          className="flex flex-col gap-3 border-t pt-3 first:border-t-0 first:pt-0"
        >
          {(entries.length > 1 || (!itinerary && !disabled)) && (
            <EntryHeader
              entry={entry}
              index={index}
              count={entries.length}
              dayNumber={dayNumber}
              disabled={disabled}
              {...changes}
            />
          )}
          <EntryFields
            entry={entry}
            disabled={disabled}
            itinerary={itinerary}
            titled={written?.(entry) ?? true}
          />
        </div>
      ))}
      {!entries.length && (
        <p className="text-xs text-muted-foreground">{t('No plan for this day')}</p>
      )}
      {!disabled && (
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" onClick={onAdd}>
            <IconPlus />
            {t('Add entry')}
          </Button>
          <p className="text-xs text-muted-foreground">
            {t('For a day in parts, such as a morning and an afternoon.')}
          </p>
        </div>
      )}
      {children}
    </>
  );
};

/** A quotation's day: its number over its entries. */
export const DayEntries = (props: DayFieldsProps) => {
  const { t } = useTranslation('tms');

  return (
    <FormGroup title={t('Day {{n}}', { n: props.dayNumber })}>
      <DayFields {...props} />
    </FormGroup>
  );
};
