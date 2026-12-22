import { IconArrowLeft, IconArrowRight, IconNotes } from '@tabler/icons-react';
import { Button } from 'erxes-ui';
import { type ReactNode, type SyntheticEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FormTextarea, useErrors } from '~/components/Forms.tsx';
import type { Outputs, Tour } from '~/lib/api.ts';
import { useTourWrites } from './builder/writes.ts';
import { DayRail } from './DayRail.tsx';
import { DayActions } from './DayActions.tsx';
import type { DayPlan, PlanDay } from './dayPlan.ts';
import { type Entry, NO_SUPPLIER } from './entries.ts';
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
    shown: wanted === SETTINGS || !day ? SETTINGS : day.key,
    invalid,
    pick: (key: string) =>
      setPicked({ key, index: plan.days.findIndex((each) => each.key === key), errors }),
  };
};

/** Whether an entry's fields hold anything, read from the page as the member types. */
const holdsWords = (box: Element) =>
  [...box.querySelectorAll('input, textarea')].some(
    (field) =>
      (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) &&
      field.name !== '' &&
      field.value.trim() !== '' &&
      !(field.name.startsWith('supplierId-') && field.value === NO_SUPPLIER),
  );

/**
 * What the member has typed so far, by entry: its title, for the rail to name a day before it
 * is saved, and whether it holds any words, for an empty entry to ask for no title.
 */
const useTyped = () => {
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

  const titleOf = (day: PlanDay) =>
    day.entries
      .map((entry) => (typed[entry.key]?.title ?? entry.day?.title ?? '').trim())
      .filter(Boolean)
      .join(' · ');

  return { onInput, titleOf, written };
};

const PANEL = 'flex min-w-0 flex-col gap-3 rounded-lg border bg-card p-3';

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

/** One day in full: its number and menu, its entries and pictures, then the steps to its neighbours. */
const DayPanel = ({
  tour,
  plan,
  index,
  shown,
  editable,
  pick,
  written,
}: {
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
  const day = plan.days[index];
  const label = t('Day {{n}}', { n: index + 1 });

  if (!day) return null;

  return (
    <section hidden={!shown} aria-label={label} className={PANEL}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{label}</h3>
        {editable && <DayActions plan={plan} index={index} busy={busy} onAdded={pick} />}
      </div>
      <DayFields
        dayNumber={index + 1}
        entries={day.entries}
        disabled={!editable}
        itinerary
        written={written}
        onAdd={() => plan.addEntry(day.key)}
        onRemove={(entry) => plan.removeEntry(day.key, entry)}
        onMove={(entry, direction) => plan.moveEntry(day.key, entry, direction)}
      >
        <DayPictures
          day={day}
          dayNumber={index + 1}
          plan={plan}
          base={tour.contentLanguage}
          editable={editable}
        />
      </DayFields>
      <DaySteps plan={plan} index={index} pick={pick} />
    </section>
  );
};

/**
 * The days on the left and one day's fields beside them. Every day stays in the form while
 * another shows, so one save sends them all.
 */
export const DayList = ({
  tour,
  editable,
  plan,
  settings,
}: {
  tour: Pick<Tour, 'durationDays' | 'contentLanguage'>;
  editable: boolean;
  plan: DayPlan;
  /** The version's cover and notes, shown from the rail's last row. */
  settings: ReactNode;
}) => {
  const { t } = useTranslation('tms');
  const busy = useTourWrites();
  const { shown, invalid, pick } = useShownDay(plan);
  const { onInput, titleOf, written } = useTyped();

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
      <div className="flex min-w-0 flex-col gap-4 @3xl:flex-row @3xl:items-start">
        <DayRail
          days={plan.days.map((day) => ({
            key: day.key,
            title: titleOf(day),
            invalid: invalid(day.entries),
          }))}
          shown={shown}
          onPick={pick}
          busy={busy}
          settings={SETTINGS}
          add={
            editable && plan.days.length < 365
              ? () => pick(plan.insert(plan.days.length))
              : undefined
          }
        />
        <div className="min-w-0 flex-1">
          {plan.days.map((day, index) => (
            <DayPanel
              key={day.key}
              tour={tour}
              plan={plan}
              index={index}
              shown={day.key === shown}
              editable={editable}
              pick={pick}
              written={written}
            />
          ))}
          <section hidden={shown !== SETTINGS} aria-label={t('Cover and notes')} className={PANEL}>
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
