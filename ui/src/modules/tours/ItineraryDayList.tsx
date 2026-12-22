import { IconArrowLeft, IconArrowRight, IconCalendar, IconNotes } from '@tabler/icons-react';
import { Button, cn } from 'erxes-ui';
import { type RefObject, type ReactNode, type SyntheticEvent, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FormTextarea, useErrors } from '~/components/Forms.tsx';
import type { Outputs, Tour } from '~/lib/api.ts';
import { useTourWrites } from './builder/writes.ts';
import { DayRail } from './DayRail.tsx';
import { DayActions } from './DayActions.tsx';
import type { DayPlan } from './dayPlan.ts';
import { type Entry, holdsWords } from './entries.ts';
import { DayFields, useInvalid } from './ItineraryDays.tsx';
import { ImageField } from './ImageField.tsx';
import { DayPictures } from './pictures/DayPictures.tsx';

type Version = Outputs['itineraries']['get'];

/** The key of the rail's last row: the version's cover and notes. */
const SETTINGS = 'settings';

/** The day on show: the one picked, or after a save that found problems, the first with one. */
const useShownDay = (plan: DayPlan) => {
  const errors = useErrors();
  const invalid = useInvalid();
  const [picked, setPicked] = useState({ key: '', index: 0, errors });
  const broken = plan.days.find((day) => invalid(day.entries));
  const wanted = picked.errors === errors ? picked.key : (broken?.key ?? picked.key);

  const day =
    plan.days.find((each) => each.key === wanted) ??
    plan.days[Math.min(picked.index, plan.days.length - 1)];

  return {
    invalid,
    shown: wanted === SETTINGS || !day ? SETTINGS : day.key,
    pick: (key: string) =>
      setPicked({ key, index: plan.days.findIndex((each) => each.key === key), errors }),
  };
};

/**
 * What the member has typed so far, by entry: its title, for the rail to name a day before it
 * is saved, and whether it holds any words, for an empty entry to ask for no title.
 */
const useTyped = (plan: DayPlan, invalid: ReturnType<typeof useInvalid>, template?: boolean) => {
  const [typed, setTyped] = useState<Record<string, { title?: string; written: boolean }>>({});

  const onInput = ({ target }: SyntheticEvent) => {
    const box = target instanceof Element ? target.closest('[data-entry]') : null;
    const key = box?.getAttribute('data-entry');

    if (!box || !key) return;

    const title = box.querySelector(`input[name="title-${key}"]`);

    setTyped((current) => ({
      ...current,
      [key]: {
        title: title instanceof HTMLInputElement ? title.value : undefined,
        written: holdsWords(box),
      },
    }));
  };

  const written = (entry: Entry) => typed[entry.key]?.written ?? !!entry.day?.title;

  const title = (entry: Entry) => (typed[entry.key]?.title ?? entry.day?.title ?? '').trim();

  const days = plan.days.map((day) => {
    const titles = day.entries.map(title).filter(Boolean);
    const complete = titles.length > 0 && (!template || titles.length === day.entries.length);

    return {
      key: day.key,
      title: titles.join(' · '),
      complete,
      invalid: invalid(day.entries) && (!template || !complete),
    };
  });

  return { onInput, days, written };
};

const panelStyle = (template?: boolean) =>
  cn(
    'flex min-w-0 flex-col',
    template ? 'gap-4 p-4 @3xl:px-6 @3xl:pb-5' : 'gap-3 rounded-lg border bg-card p-4',
  );

/** Steps to the day before and the day after, under the day's fields. */
const DaySteps = ({
  plan,
  index,
  pick,
}: {
  plan: DayPlan;
  index: number;
  pick: (key: string) => void;
}) => {
  const { t } = useTranslation('tms');
  const before = plan.days[index - 1];
  const after = plan.days[index + 1];

  if (!before && !after) return null;

  return (
    <div className="flex justify-between gap-2 border-t pt-3">
      {before ? (
        <Button type="button" variant="ghost" size="sm" onClick={() => pick(before.key)}>
          <IconArrowLeft aria-hidden />
          {t('Previous day')}
        </Button>
      ) : (
        <span />
      )}
      {after && (
        <Button type="button" variant="outline" size="sm" onClick={() => pick(after.key)}>
          {t('Next day')}
          <IconArrowRight aria-hidden />
        </Button>
      )}
    </div>
  );
};

const focusNewTitle = (container: RefObject<HTMLElement | null>) => {
  requestAnimationFrame(() => {
    const titles = container.current?.querySelectorAll<HTMLInputElement>(
      'section:not([hidden]) input[name^="title-"]',
    );

    titles?.item(titles.length - 1)?.focus();
  });
};

/** One day in full: its number and menu, its entries and pictures, then the steps to its neighbours. */
const DayPanel = ({
  tour,
  template,
  plan,
  index,
  shown,
  editable,
  pick,
  written,
}: {
  template?: boolean;
  tour: Pick<Tour, 'durationDays' | 'contentLanguage'>;
  plan: DayPlan;
  index: number;
  shown: boolean;
  editable: boolean;
  pick: (key: string) => void;
  written: (entry: Entry) => boolean;
}) => {
  const { t } = useTranslation('tms');
  const busy = useTourWrites();
  const section = useRef<HTMLElement>(null);
  const day = plan.days[index];
  const label = t('Day {{n}}', { n: index + 1 });

  if (!day) return null;

  return (
    <section ref={section} hidden={!shown} aria-label={label} className={panelStyle(template)}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          {template && <IconCalendar aria-hidden className="size-4 text-primary-text" />}
          {label}
        </h3>
        {editable && <DayActions plan={plan} index={index} busy={busy} onAdded={pick} />}
      </div>
      <DayFields
        dayNumber={index + 1}
        entries={day.entries}
        disabled={!editable}
        itinerary={template ? 'template' : 'tour'}
        written={written}
        onAdd={() => {
          plan.addEntry(day.key);

          if (template) focusNewTitle(section);
        }}
        onRemove={(entry) => plan.removeEntry(day.key, entry)}
        onMove={(entry, direction) => plan.moveEntry(day.key, entry, direction)}
      >
        <DayPictures
          day={day}
          dayNumber={index + 1}
          plan={plan}
          template={template}
          base={tour.contentLanguage}
          editable={editable}
        />
      </DayFields>
      <DaySteps plan={plan} index={index} pick={pick} />
    </section>
  );
};

interface DayListProps {
  template?: boolean;
  tour: Pick<Tour, 'durationDays' | 'contentLanguage'>;
  editable: boolean;
  plan: DayPlan;
  /** The version's cover and notes, shown from the rail's last row. */
  settings: ReactNode;
}

/**
 * The days on the left and one day's fields beside them. Every day stays in the form while
 * another shows, so one save sends them all.
 */
export const DayList = ({ tour, template, editable, plan, settings }: DayListProps) => {
  const { t } = useTranslation('tms');
  const busy = useTourWrites();
  const { shown, invalid, pick } = useShownDay(plan);
  const { onInput, days, written } = useTyped(plan, invalid, template);
  const body = useRef<HTMLDivElement>(null);

  const append = () => {
    pick(plan.insert(plan.days.length));

    if (template) focusNewTitle(body);
  };

  return (
    <div className="@container min-w-0" onInput={onInput}>
      {editable && plan.days.length !== tour.durationDays && (
        <p role="note" className="mb-3 text-sm text-warning-text">
          {t(
            'The itinerary has {{count}} days and the tour is set to {{duration}}. Match the length in Basic information.',
            {
              count: plan.days.length,
              duration: tour.durationDays,
            },
          )}
        </p>
      )}
      <div
        className={cn(
          'flex min-w-0 flex-col @3xl:flex-row @3xl:items-start',
          template ? 'rounded-lg border bg-muted/30' : 'gap-4',
        )}
      >
        <DayRail
          template={template}
          days={days}
          shown={shown}
          onPick={pick}
          busy={busy}
          settings={SETTINGS}
          add={editable && plan.days.length < 365 ? append : undefined}
        />
        <div
          ref={body}
          className={cn(
            'min-w-0 flex-1',
            template &&
              'self-stretch rounded-b-lg border-t bg-card @3xl:rounded-l-none @3xl:rounded-r-lg @3xl:border-t-0 @3xl:border-l',
          )}
        >
          {plan.days.map((day, index) => (
            <DayPanel
              key={day.key}
              template={template}
              tour={tour}
              plan={plan}
              index={index}
              shown={day.key === shown}
              editable={editable}
              pick={pick}
              written={written}
            />
          ))}
          <section
            hidden={shown !== SETTINGS}
            aria-label={t('Cover and notes')}
            className={panelStyle(template)}
          >
            <h3 className="text-sm font-semibold">{t('Cover and notes')}</h3>
            {settings}
          </section>
        </div>
      </div>
    </div>
  );
};

export const VersionFields = ({
  version,
  editable,
  onEdit,
}: {
  version: Pick<Version, 'notes' | 'coverImageId'>;
  editable: boolean;
  onEdit: () => void;
}) => {
  const { t } = useTranslation('tms');

  return (
    <div className="grid gap-4 sm:grid-cols-3">
      <ImageField
        name="coverImageId"
        label={t('Itinerary cover')}
        initial={version.coverImageId ? [version.coverImageId] : []}
        limit={1}
        disabled={!editable}
        onEdit={onEdit}
      />
      <div className="sm:col-span-2">
        <FormTextarea
          icon={IconNotes}
          label={t('Notes')}
          name="notes"
          rows={2}
          defaultValue={version.notes}
          disabled={!editable}
        />
      </div>
    </div>
  );
};
