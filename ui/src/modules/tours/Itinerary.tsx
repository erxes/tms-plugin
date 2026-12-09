import { useMutation, useQuery } from '@tanstack/react-query';
import { IconNotes } from '@tabler/icons-react';
import { Button } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FormTextarea } from '~/components/Forms.tsx';
import { ImageField, ImageForm } from './ImageField.tsx';
import { LeaveGuard } from '~/components/LeaveGuard.tsx';
import { DayPictures } from './pictures/DayPictures.tsx';
import { useUploads } from './pictures/upload.tsx';
import { ErrorText, Section } from '~/components/Page.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Outputs, Tour } from '~/lib/api.ts';
import { text } from '~/lib/form.ts';
import { dateTime } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { type Entry, entriesOf, moveEntry, newEntry, translatedEntryOf } from './entries.ts';
import { DayGroups } from './DayList.tsx';
import { DayEntries } from './ItineraryDays.tsx';
import { otherLanguage } from './languages.ts';

type Version = Outputs['itineraries']['get'];

/** What a page around the editor hears: an edit begun, a save done, changes dropped. */
interface Watch {
  onEdit?: () => void;
  onSaved?: () => void;
  onDiscard?: () => void;
}

/** A version's entries as the member arranges them: added, removed or moved within a day. */
const useEntries = (version: Version, tour: Tour, edited: () => void) => {
  const [entries, setEntries] = useState(() => entriesOf(version.days, tour.durationDays));

  const change = (next: Entry[]) => {
    setEntries(next);
    edited();
  };

  return {
    entries,
    numbers: Array.from(
      { length: Math.max(tour.durationDays, ...entries.map((entry) => entry.dayNumber)) },
      (_, i) => i + 1,
    ),
    add: (dayNumber: number) => change([...entries, newEntry(dayNumber)]),
    remove: (key: string) => change(entries.filter((entry) => entry.key !== key)),
    // The saved order is the order shown.
    move: (key: string, by: -1 | 1) => change(moveEntry(entries, key, by)),
  };
};

/** Each day of a version: its entries, then its pictures. */
const DayList = ({
  version,
  tour,
  editable,
  entries,
  numbers,
  changes,
  onSaved,
}: {
  version: Version;
  tour: Tour;
  editable: boolean;
  entries: Entry[];
  numbers: number[];
  changes: {
    add: (day: number) => void;
    remove: (key: string) => void;
    move: (key: string, by: -1 | 1) => void;
  };
  onSaved?: () => void;
}) => {
  const pictures = useQuery(
    orpc.dayMedia.list.queryOptions({ input: { itineraryId: version.id } }),
  );

  return (
    <DayGroups numbers={numbers} entries={entries}>
      {(dayNumber, open, toggle) => (
        <DayEntries
          key={dayNumber}
          open={open}
          onOpenChange={toggle}
          dayNumber={dayNumber}
          entries={entries.filter((entry) => entry.dayNumber === dayNumber)}
          disabled={!editable}
          translate={otherLanguage(tour.contentLanguage)}
          onAdd={() => changes.add(dayNumber)}
          onRemove={changes.remove}
          onMove={changes.move}
        >
          <DayPictures
            itineraryId={version.id}
            dayNumber={dayNumber}
            pictures={(pictures.data ?? []).filter((picture) => picture.dayNumber === dayNumber)}
            base={tour.contentLanguage}
            editable={editable}
            onSaved={onSaved}
          />
        </DayEntries>
      )}
    </DayGroups>
  );
};

const VersionFields = ({ version, editable }: { version: Version; editable: boolean }) => {
  const { t } = useTranslation('tms');

  return (
    <>
      <ImageField
        name="coverImageId"
        label={t('Itinerary cover')}
        initial={version.coverImageId ? [version.coverImageId] : []}
        limit={1}
        disabled={!editable}
      />
      <FormTextarea
        icon={IconNotes}
        label={t('Version notes')}
        name="notes"
        rows={2}
        defaultValue={version.notes}
        disabled={!editable}
      />
    </>
  );
};

/** Every day of one version, each with its entries; a draft saves, a published version only shows. */
const VersionDays = ({
  version,
  tour,
  onCancel,
  onEdit,
  onSaved,
  onDiscard,
}: {
  version: Version;
  tour: Tour;
  onCancel: () => void;
} & Watch) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const editable = version.status === 'draft' && can('tms.tour.manage');
  const [dirty, setDirty] = useState(false);
  const { release } = useUploads();

  // A day left out takes its pictures with it: files nothing shows any more go from core too.
  const after = useAfterChange([orpc.itineraries.key()], (done: { released: string[] }) => {
    for (const fileId of done.released) release(fileId);
    setDirty(false);
    onSaved?.();
  });

  const save = useMutation(orpc.itineraries.saveDays.mutationOptions(after));

  const edited = () => {
    setDirty(true);
    onEdit?.();
  };

  const { entries, numbers, add, remove, move } = useEntries(version, tour, edited);

  return (
    <div className="contents" onInput={edited} onChange={edited}>
      {/* On its own the editor guards its changes; inside the builder the builder does. */}
      {!onEdit && <LeaveGuard dirty={dirty} />}
      <ImageForm
        save={(form) =>
          save.mutate({
            id: version.id,
            notes: text(form, 'notes'),
            coverImageId: text(form, 'coverImageId') || null,
            days: entries
              .toSorted((a, b) => a.dayNumber - b.dayNumber)
              .map((entry) => translatedEntryOf(form, entry, otherLanguage(tour.contentLanguage))),
          })
        }
        onCancel={() => {
          setDirty(false);
          onDiscard?.();
          onCancel();
        }}
        error={save.error}
        pending={save.isPending}
        disableSave={!editable}
        submit={t('Save days')}
      >
        <VersionFields version={version} editable={editable} />
        <DayList
          version={version}
          tour={tour}
          editable={editable}
          entries={entries}
          numbers={numbers}
          changes={{ add, remove, move }}
          onSaved={onSaved}
        />
      </ImageForm>
    </div>
  );
};

const VersionActions = ({ version }: { version: Version }) => {
  const { t } = useTranslation('tms');
  const after = useAfterChange([orpc.itineraries.key(), orpc.tours.key()]);
  const publish = useMutation(orpc.itineraries.publish.mutationOptions(after));

  const { release } = useUploads();

  // Files no picture shows any more once the draft is gone are deleted in core too.
  const remove = useMutation(
    orpc.itineraries.removeDraft.mutationOptions(
      useAfterChange(
        [orpc.itineraries.list.key(), orpc.tours.key()],
        (done: { released: string[] }) => {
          for (const fileId of done.released) release(fileId);
        },
      ),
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

const VersionView = ({ id, tour, ...watch }: { id: string; tour: Tour } & Watch) => {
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
        {...watch}
      />
    </Section>
  );
};

/** Versions of the day-by-day plan: edit a draft, publish it, keep the old ones. */
export const Itinerary = ({ tour, ...watch }: { tour: Tour } & Watch) => {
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
        <VersionView id={shown} tour={tour} {...watch} />
      ) : (
        <p className="text-xs text-muted-foreground">{t('No itinerary yet')}</p>
      )}
    </div>
  );
};
