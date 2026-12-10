import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ImageForm } from './ImageField.tsx';
import { LeaveGuard, useConfirmDiscard } from '~/components/LeaveGuard.tsx';
import { useUploads } from './pictures/upload.tsx';
import { ErrorText, Section } from '~/components/Page.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Outputs, Tour } from '~/lib/api.ts';
import { text } from '~/lib/form.ts';
import { dateTime } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { galleryOf, itineraryOf, useDayPlan } from './dayPlan.ts';
import { DayList, VersionFields } from './ItineraryDayList.tsx';
import { VersionActions } from './ItineraryPublication.tsx';
import { useTourWrites } from './builder/writes.ts';
import { otherLanguage } from './languages.ts';

type Version = Outputs['itineraries']['get'];

/** What a page around the editor hears: an edit begun, a save done, changes dropped. */
interface Watch {
  onEdit?: () => void;
  onSaved?: () => void;
  onDiscard?: () => void;
}

const useSaveDays = (id: string, onSaved: (version: Version) => void) => {
  const client = useQueryClient();
  const writes = useTourWrites();
  const { release } = useUploads();

  const after = useAfterChange<Outputs['itineraries']['saveDays']>(
    [orpc.itineraries.key(), orpc.dayMedia.key(), orpc.tours.key()],
    (done) => {
      for (const fileId of done.released) release(fileId);
      client.setQueryData(orpc.itineraries.get.queryOptions({ input: { id } }).queryKey, done);
      onSaved(done);
    },
  );

  const save = useMutation(
    orpc.itineraries.saveDays.mutationOptions({
      ...after,
      onError: (error) => {
        after.onError(error);
        // A timeout can occur after commit. Refetch without changing the local inputs.
        void client.invalidateQueries({ queryKey: orpc.itineraries.get.key() });
      },
    }),
  );

  return { save, writes };
};

/** Keep the form's starting point until an explicit save or discard replaces it. */
const VersionDays = ({
  version,
  base,
  tour,
  onReset,
  stale,
  setDirty,
  ...watch
}: {
  version: Version;
  base: Version;
  tour: Tour;
  onReset: (saved?: Version) => void;
  stale: boolean;
  setDirty: (dirty: boolean) => void;
} & Watch) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const editable = version.status === 'draft' && can('tms.tour.manage');

  const { save, writes } = useSaveDays(version.id, (saved) => {
    setDirty(false);
    watch.onSaved?.();
    onReset(saved);
  });

  const edited = () => {
    setDirty(true);
    watch.onEdit?.();
  };

  const plan = useDayPlan(base, tour.durationDays, edited);

  return (
    <div className="contents" onInput={edited} onChange={edited}>
      <ImageForm
        save={(form) =>
          save.mutate({
            id: version.id,
            daysToken: base.daysToken,
            notes: text(form, 'notes'),
            coverImageId: text(form, 'coverImageId') || null,
            days: itineraryOf(form, plan, otherLanguage(tour.contentLanguage)),
            gallery: { pictures: galleryOf(plan), reviewToken: base.reviewToken },
          })
        }
        onCancel={() => {
          if (writes) return;

          setDirty(false);
          watch.onDiscard?.();
          onReset();
        }}
        error={save.error}
        pending={save.isPending}
        disableSave={!editable || stale || writes}
        submit={t('Save days')}
      >
        <VersionFields version={base} editable={editable} onEdit={edited} />
        <DayList tour={tour} editable={editable} plan={plan} />
      </ImageForm>
    </div>
  );
};

type VersionEditorProps = {
  tour: Tour;
  dirty: boolean;
  setDirty: (dirty: boolean) => void;
} & Watch;

const VersionView = ({ id, ...props }: VersionEditorProps & { id: string }) => {
  const version = useQuery(orpc.itineraries.get.queryOptions({ input: { id } }));

  if (!version.data) return <ErrorText error={version.error} />;

  return (
    <SavedVersion
      version={version.data}
      busy={version.isFetching}
      error={version.error}
      {...props}
    />
  );
};

const SavedVersion = ({
  version,
  busy,
  error,
  tour,
  dirty,
  setDirty,
  ...watch
}: VersionEditorProps & { version: Version; busy: boolean; error: Error | null }) => {
  const { t } = useTranslation('tms');
  const confirmDiscard = useConfirmDiscard();
  const writes = useTourWrites();
  const [editor, setEditor] = useState({ base: version, round: 0 });

  const stale =
    editor.base.reviewToken !== version.reviewToken || (dirty && version.status !== 'draft');

  const reset = (saved = version) => {
    setEditor(({ round }) => ({ base: saved, round: round + 1 }));
  };

  const reload = async () => {
    if (writes || (dirty && !(await confirmDiscard()))) return;

    setDirty(false);
    watch.onDiscard?.();
    reset();
  };

  return (
    <Section
      title={t('Version {{version}}', { version: version.version })}
      actions={
        <VersionActions
          version={version}
          blocked={dirty || stale || busy || !!error}
          onPublished={reset}
        />
      }
    >
      {dirty && (
        <output className="text-sm text-warning-text">
          {t('Save your changes or cancel them before publishing.')}
        </output>
      )}
      {stale && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-sm text-warning-text">
            {t('Saved days or photos have changed. Keep a copy of your edits before reloading.')}
          </p>
          <Button
            type="button"
            variant="outline"
            disabled={busy || writes}
            onClick={() => void reload()}
          >
            {t('Reload saved days')}
          </Button>
        </div>
      )}
      <ErrorText error={error} />
      <VersionDays
        key={editor.round}
        version={version}
        base={editor.base}
        tour={tour}
        stale={stale}
        setDirty={setDirty}
        onReset={reset}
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
  const [dirty, setDirty] = useState(false);
  const confirmDiscard = useConfirmDiscard();
  const writes = useTourWrites();

  const draft = useMutation(
    orpc.itineraries.createDraft.mutationOptions(
      useAfterChange([orpc.itineraries.key()], (created: { id: string }) => setPicked(created.id)),
    ),
  );

  const rows = versions.data ?? [];

  const shown =
    dirty && picked ? picked : (rows.find((row) => row.id === picked)?.id ?? rows[0]?.id);

  const edit = () => {
    if (shown) setPicked(shown);

    watch.onEdit?.();
  };

  const pick = async (id: string) => {
    if (id === shown || writes) return;

    if (dirty) {
      if (!(await confirmDiscard())) return;

      setDirty(false);
      watch.onDiscard?.();
    }

    setPicked(id);
  };

  return (
    <div className="flex flex-col gap-4">
      {!watch.onEdit && <LeaveGuard dirty={dirty || writes} />}
      <div className="flex flex-wrap items-center gap-2">
        {rows.map((row) => (
          <Button
            key={row.id}
            variant={row.id === shown ? 'secondary' : 'ghost'}
            disabled={writes}
            onClick={() => void pick(row.id)}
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
            disabled={dirty || writes}
            onClick={() => draft.mutate({ tourId: tour.id })}
          >
            {t('New version')}
          </Button>
        )}
        <ErrorText error={versions.error ?? draft.error} />
      </div>
      {shown ? (
        <VersionView
          key={shown}
          id={shown}
          tour={tour}
          dirty={dirty}
          setDirty={setDirty}
          {...watch}
          onEdit={edit}
        />
      ) : (
        <p className="text-xs text-muted-foreground">{t('No itinerary yet')}</p>
      )}
    </div>
  );
};
