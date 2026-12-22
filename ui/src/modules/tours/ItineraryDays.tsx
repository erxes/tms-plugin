import { IconArrowDown, IconArrowUp, IconPlus, IconTrash } from '@tabler/icons-react';
import { Button } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { FormGroup, useErrors } from '~/components/Forms.tsx';
import type { Entry } from './entries.ts';
import { EntryFields } from './DayEntryFields.tsx';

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
  template,
  dayNumber,
  disabled,
  onRemove,
  onMove,
}: {
  entry: Entry;
  index: number;
  count: number;
  template: boolean;
  dayNumber: number;
  disabled: boolean;
} & Omit<Changes, 'onAdd'>) => {
  const { t } = useTranslation('tms');
  const which = { n: index + 1, day: dayNumber };

  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-xs font-medium text-muted-foreground">
        {template ? t('Stop {{n}}', { n: index + 1 }) : t('Entry {{n}}', { n: index + 1 })}
      </span>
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
  itinerary?: 'tour' | 'template';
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
              template={itinerary === 'template'}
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
      <div className={itinerary === 'template' ? 'flex flex-wrap items-center gap-2' : 'contents'}>
        {!disabled && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size={itinerary === 'template' ? 'sm' : 'default'}
              onClick={onAdd}
            >
              <IconPlus />
              {itinerary === 'template' ? t('Add another stop') : t('Add entry')}
            </Button>
            {itinerary !== 'template' && (
              <p className="text-xs text-muted-foreground">
                {t('For a day in parts, such as a morning and an afternoon.')}
              </p>
            )}
          </div>
        )}
        {children}
      </div>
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
