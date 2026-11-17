import { useMutation, useQueries, useQuery } from '@tanstack/react-query';
import { IconNotes } from '@tabler/icons-react';
import { Button } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FormTextarea, SaveForm } from '~/components/Forms.tsx';
import { ErrorText, Section } from '~/components/Page.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Outputs, Tour } from '~/lib/api.ts';
import { text } from '~/lib/form.ts';
import { dateTime } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { withSaved } from '~/lib/options.ts';
import { orpc } from '~/orpc.ts';
import { DayEntries, entriesOf, entryOf, newEntry } from './ItineraryDays.tsx';

type Version = Outputs['itineraries']['get'];

/** Every day of one version, each with its entries; a draft saves, a published version only shows. */
const VersionDays = ({
  version,
  tour,
  onCancel,
}: {
  version: Version;
  tour: Tour;
  onCancel: () => void;
}) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const editable = version.status === 'draft' && can('tms.tour.manage');
  const after = useAfterChange([orpc.itineraries.key()]);
  const save = useMutation(orpc.itineraries.saveDays.mutationOptions(after));
  const suppliers = useQuery(orpc.suppliers.list.queryOptions({ input: { limit: 200 } }));

  const saved = useQueries({
    queries: [
      ...new Set(version.days.flatMap((day) => (day.supplierId ? [day.supplierId] : []))),
    ].map((id) => orpc.suppliers.get.queryOptions({ input: { id } })),
  });

  const choices = withSaved(
    suppliers.data?.items ?? [],
    saved.map((query) => query.data),
  );

  const [entries, setEntries] = useState(() => entriesOf(version.days, tour.durationDays));

  const numbers = Array.from(
    { length: Math.max(tour.durationDays, ...entries.map((entry) => entry.dayNumber)) },
    (_, i) => i + 1,
  );

  return (
    <SaveForm
      save={(form) =>
        save.mutate({
          id: version.id,
          notes: text(form, 'notes'),
          days: entries
            .toSorted((a, b) => a.dayNumber - b.dayNumber)
            .map((entry) => entryOf(form, entry)),
        })
      }
      onCancel={onCancel}
      error={save.error}
      pending={save.isPending || !editable}
      submit={t('Save days')}
    >
      <FormTextarea
        icon={IconNotes}
        label={t('Version notes')}
        name="notes"
        rows={2}
        defaultValue={version.notes}
        disabled={!editable}
      />
      {numbers.map((dayNumber) => (
        <DayEntries
          key={dayNumber}
          dayNumber={dayNumber}
          entries={entries.filter((entry) => entry.dayNumber === dayNumber)}
          disabled={!editable}
          suppliers={choices}
          onAdd={() => setEntries([...entries, newEntry(dayNumber)])}
          onRemove={(key) => setEntries(entries.filter((entry) => entry.key !== key))}
        />
      ))}
    </SaveForm>
  );
};

const VersionActions = ({ version }: { version: Version }) => {
  const { t } = useTranslation('tms');
  const after = useAfterChange([orpc.itineraries.key(), orpc.tours.key()]);
  const publish = useMutation(orpc.itineraries.publish.mutationOptions(after));

  const remove = useMutation(
    orpc.itineraries.removeDraft.mutationOptions(
      useAfterChange([orpc.itineraries.list.key(), orpc.tours.key()]),
    ),
  );

  if (version.status !== 'draft') return null;

  return (
    <>
      <Button
        variant="outline"
        disabled={remove.isPending}
        onClick={() => remove.mutate({ id: version.id })}
      >
        {t('Delete draft')}
      </Button>
      <Button disabled={publish.isPending} onClick={() => publish.mutate({ id: version.id })}>
        {t('Publish version')}
      </Button>
    </>
  );
};

const VersionView = ({ id, tour }: { id: string; tour: Tour }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const version = useQuery(orpc.itineraries.get.queryOptions({ input: { id } }));
  // Cancel starts the days over, dropping entries added or removed since the last save.
  const [round, setRound] = useState(0);

  if (!version.data) return <ErrorText error={version.error} />;

  return (
    <Section
      title={t('Version {{version}}', { version: version.data.version })}
      actions={can('tms.tour.manage') && <VersionActions version={version.data} />}
    >
      <VersionDays
        key={`${version.data.id}-${version.data.updatedAt.valueOf()}-${round}`}
        version={version.data}
        tour={tour}
        onCancel={() => setRound(round + 1)}
      />
    </Section>
  );
};

/** Versions of the day-by-day plan: edit a draft, publish it, keep the old ones. */
export const Itinerary = ({ tour }: { tour: Tour }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const versions = useQuery(orpc.itineraries.list.queryOptions({ input: { tourId: tour.id } }));
  const [picked, setPicked] = useState<string | null>(null);

  const draft = useMutation(
    orpc.itineraries.createDraft.mutationOptions(
      useAfterChange([orpc.itineraries.key()], (created: { id: string }) => setPicked(created.id)),
    ),
  );

  const rows = versions.data ?? [];
  const shown = rows.find((row) => row.id === picked)?.id ?? rows[0]?.id;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        {rows.map((row) => (
          <Button
            key={row.id}
            variant={row.id === shown ? 'secondary' : 'ghost'}
            onClick={() => setPicked(row.id)}
          >
            {t('Version {{version}}', { version: row.version })}
            <StatusBadge status={row.status} />
          </Button>
        ))}
        {rows.find((row) => row.id === shown)?.publishedAt && (
          <p className="text-xs text-muted-foreground">
            {t('Published {{at}}', {
              at: dateTime(rows.find((row) => row.id === shown)?.publishedAt ?? ''),
            })}
          </p>
        )}
        {can('tms.tour.manage') && !rows.some((row) => row.status === 'draft') && (
          <Button
            variant="outline"
            disabled={draft.isPending}
            onClick={() => draft.mutate({ tourId: tour.id })}
          >
            {t('New version')}
          </Button>
        )}
        <ErrorText error={versions.error ?? draft.error} />
      </div>
      {shown ? (
        <VersionView id={shown} tour={tour} />
      ) : (
        <p className="text-xs text-muted-foreground">{t('No itinerary yet')}</p>
      )}
    </div>
  );
};
