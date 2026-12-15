import { IconNotes } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { FormTextarea } from '~/components/Forms.tsx';
import type { Outputs, Tour } from '~/lib/api.ts';
import { useTourWrites } from './builder/writes.ts';
import { DayGroups } from './DayList.tsx';
import { DayActions } from './DayActions.tsx';
import type { DayPlan } from './dayPlan.ts';
import { DayEntries } from './ItineraryDays.tsx';
import { ImageField } from './ImageField.tsx';
import { DayPictures } from './pictures/DayPictures.tsx';

type Version = Outputs['itineraries']['get'];

export const DayList = ({
  tour,
  editable,
  plan,
}: {
  tour: Tour;
  editable: boolean;
  plan: DayPlan;
}) => {
  const { t } = useTranslation('tms');
  const busy = useTourWrites();

  return (
    <>
      {editable && plan.days.length !== tour.durationDays && (
        <p role="note" className="text-sm text-warning-text">
          {t(
            'This draft has {{count}} days. The tour is set to {{duration}}. Match the length in Basic information before publishing.',
            {
              count: plan.days.length,
              duration: tour.durationDays,
            },
          )}
        </p>
      )}
      <DayGroups
        days={plan.days}
        busy={busy}
        add={editable && plan.days.length < 365 ? () => plan.insert(plan.days.length) : undefined}
      >
        {(day, index, open, toggle) => (
          <div key={day.key} className="min-w-0">
            <DayEntries
              actions={editable && <DayActions plan={plan} index={index} busy={busy} />}
              open={open}
              onOpenChange={toggle}
              dayNumber={index + 1}
              entries={day.entries}
              disabled={!editable}
              itinerary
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
            </DayEntries>
          </div>
        )}
      </DayGroups>
    </>
  );
};

export const VersionFields = ({
  version,
  editable,
  onEdit,
}: {
  version: Version;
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
          label={t('Version notes')}
          name="notes"
          rows={2}
          defaultValue={version.notes}
          disabled={!editable}
        />
      </div>
    </div>
  );
};
