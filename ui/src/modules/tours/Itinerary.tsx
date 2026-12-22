import { useMutation, useQuery } from '@tanstack/react-query';
import { IconPencil } from '@tabler/icons-react';
import { Button } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ImageForm } from './ImageField.tsx';
import { LeaveGuard, useConfirmDiscard } from '~/components/LeaveGuard.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Outputs, Tour } from '~/lib/api.ts';
import { text } from '~/lib/form.ts';
import { useChangeEffects } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { galleryOf, itineraryOf, useDayPlan } from './dayPlan.ts';
import { DayList, VersionFields } from './ItineraryDayList.tsx';
import { NoItinerary, Stale, Unfinished } from './ItineraryNotes.tsx';
import { ItineraryOverview } from './ItineraryOverview.tsx';
import { useLeaveEdit, useSaveItinerary } from './itinerarySaving.ts';
import { useTourWrites } from './builder/writes.ts';

type Version = Outputs['itineraries']['get'];

/** What a page around the editor hears: an edit begun, a save done, changes dropped. */
interface Watch {
  onEdit?: () => void;
  onSaved?: () => void;
  onDiscard?: () => void;
}

/** Keep the form's starting point until an explicit save or discard replaces it. */
const VersionDays = ({
  version,
  base,
  tour,
  onReset,
  stale,
  setDirty,
  untouched,
  saving: { save, writes, pending, error },
  ...watch
}: {
  version: Version;
  base: Version;
  tour: Tour;
  onReset: () => void;
  stale: boolean;
  setDirty: (dirty: boolean) => void;
  /** An edit of a finished itinerary that has saved nothing yet: Cancel leaves it. */
  untouched: boolean;
  saving: ReturnType<typeof useSaveItinerary>;
} & Omit<Watch, 'onSaved'>) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const editable = version.status === 'draft' && can('tms.tour.manage');
  const leave = useLeaveEdit(version.id);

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
            days: itineraryOf(form, plan),
            gallery: { pictures: galleryOf(plan), reviewToken: base.reviewToken },
          })
        }
        onCancel={() => {
          if (writes) return;

          setDirty(false);
          watch.onDiscard?.();

          if (untouched) leave.mutate({ id: version.id });
          else onReset();
        }}
        error={error ?? leave.error}
        pending={pending || leave.isPending}
        disableSave={!editable || stale || writes}
        submit={t('Save itinerary')}
      >
        <DayList
          tour={tour}
          editable={editable}
          plan={plan}
          settings={<VersionFields version={base} editable={editable} onEdit={edited} />}
        />
      </ImageForm>
    </div>
  );
};

interface VersionEditorProps extends Watch {
  tour: Tour;
  /** A finished itinerary came before this one. */
  revises: boolean;
  onStart: () => void;
  busy: boolean;
  dirty: boolean;
  setDirty: (dirty: boolean) => void;
}

const VersionView = ({ id, ...props }: VersionEditorProps & { id: string }) => {
  const version = useQuery(orpc.itineraries.get.queryOptions({ input: { id } }));

  if (!version.data) return <ErrorText error={version.error} />;

  return (
    <SavedVersion
      version={version.data}
      loading={version.isFetching}
      error={version.error}
      {...props}
    />
  );
};

const SavedVersion = ({
  version,
  loading,
  error,
  tour,
  revises,
  onStart,
  busy,
  dirty,
  setDirty,
  onSaved,
  ...watch
}: VersionEditorProps & { version: Version; loading: boolean; error: Error | null }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const confirmDiscard = useConfirmDiscard();
  const writes = useTourWrites();
  const [editor, setEditor] = useState({ base: version, round: 0 });

  const stale =
    editor.base.reviewToken !== version.reviewToken || (dirty && version.status !== 'draft');

  const reset = (saved = version) => {
    setEditor(({ round }) => ({ base: saved, round: round + 1 }));
  };

  // Kept here, above the form: the form starts over on each save, and the save outlives it.
  const saving = useSaveItinerary(version.id, tour, (saved) => {
    setDirty(false);
    onSaved?.();
    reset(saved);
  });

  const reload = async () => {
    if (writes || (dirty && !(await confirmDiscard()))) return;

    setDirty(false);
    watch.onDiscard?.();
    reset();
  };

  if (version.status !== 'draft' && !dirty)
    return (
      <section className="flex flex-col gap-3">
        {can('tms.tour.manage') && (
          <Button className="self-end" disabled={busy} onClick={onStart}>
            <IconPencil />
            {t('Edit itinerary')}
          </Button>
        )}
        <ErrorText error={error} />
        <ItineraryOverview version={version} />
      </section>
    );

  return (
    <section className="flex flex-col gap-3">
      {stale && <Stale busy={loading || writes} onReload={() => void reload()} />}
      <ErrorText error={error} />
      {!dirty && <Unfinished version={version} tour={tour} />}
      <VersionDays
        key={editor.round}
        version={version}
        base={editor.base}
        tour={tour}
        stale={stale}
        setDirty={setDirty}
        onReset={reset}
        untouched={revises && version.updatedAt.getTime() === version.createdAt.getTime()}
        saving={saving}
        {...watch}
      />
    </section>
  );
};

/**
 * The tour's day-by-day plan: read it, edit it, save it. Each finished save is kept as a version
 * underneath, which departures and bookings hold on to; the member never handles one.
 */
export const Itinerary = ({ tour, ...watch }: { tour: Tour } & Watch) => {
  const versions = useQuery(orpc.itineraries.list.queryOptions({ input: { tourId: tour.id } }));
  const [dirty, setDirty] = useState(false);
  const writes = useTourWrites();

  const start = useMutation(
    orpc.itineraries.createDraft.mutationOptions(useChangeEffects([orpc.itineraries.key()])),
  );

  const rows = versions.data ?? [];
  const [latest] = rows;
  const busy = writes || start.isPending;
  const onStart = () => start.mutate({ tourId: tour.id });

  return (
    <div className="flex flex-col gap-4">
      {!watch.onEdit && <LeaveGuard dirty={dirty || writes} />}
      <ErrorText error={versions.error ?? start.error} />
      {latest ? (
        <VersionView
          key={latest.id}
          id={latest.id}
          tour={tour}
          revises={rows.some((row) => row.status === 'published')}
          onStart={onStart}
          busy={busy}
          dirty={dirty}
          setDirty={setDirty}
          {...watch}
        />
      ) : (
        !versions.isPending && <NoItinerary busy={busy} onStart={onStart} />
      )}
    </div>
  );
};
