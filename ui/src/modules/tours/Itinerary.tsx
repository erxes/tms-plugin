import { useMutation, useQuery } from '@tanstack/react-query';
import { IconPencil } from '@tabler/icons-react';
import { Button } from 'erxes-ui';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ImageForm } from './ImageField.tsx';
import { LeaveGuard, useConfirmDiscard } from '~/components/LeaveGuard.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Outputs, Tour } from '~/lib/api.ts';
import { text } from '~/lib/form.ts';
import { useChangeEffects } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { ApplyTemplate } from './ApplyTemplate.tsx';
import { type Template, galleryOf, itineraryOf, useDayPlan } from './dayPlan.ts';
import { DayList } from './ItineraryDayList.tsx';
import { VersionFields } from './VersionFields.tsx';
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
  template,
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
  template?: Template;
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

  const plan = useDayPlan(template ?? base, template?.durationDays ?? tour.durationDays, edited);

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
          settings={
            <VersionFields version={template ?? base} editable={editable} onEdit={edited} />
          }
        />
      </ImageForm>
    </div>
  );
};

interface VersionEditorProps extends Watch {
  picker: ReactNode;
  choice?: { key: string; template: Template };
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
  picker,
  choice,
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

  if ((version.status !== 'draft' && !dirty) || !can('tms.tour.manage'))
    return (
      <section className="flex flex-col gap-3">
        {can('tms.tour.manage') && (
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            <div className="min-w-0 flex-1 basis-64">{picker}</div>
            <Button className="ml-auto" disabled={busy || loading} onClick={onStart}>
              <IconPencil />
              {t('Edit itinerary')}
            </Button>
          </div>
        )}
        <ErrorText error={error} />
        <ItineraryOverview version={version} />
      </section>
    );

  return (
    <section className="flex flex-col gap-3">
      {stale && <Stale busy={loading || writes} onReload={() => void reload()} />}
      <ErrorText error={error} />
      {!stale && !error && picker}
      {!dirty && <Unfinished version={version} tour={tour} showMissing={version.days.length > 0} />}
      <VersionDays
        key={choice?.key ?? editor.round}
        template={choice?.template}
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
  const { can } = useAccess();
  const [changed, setChanged] = useState(false);
  const [choice, setChoice] = useState<{ id: string; key: string; template: Template }>();

  const setDirty = (value: boolean) => {
    setChanged(value);

    if (!value) setChoice(undefined);
  };

  const writes = useTourWrites();

  const start = useMutation(
    orpc.itineraries.createDraft.mutationOptions(useChangeEffects([orpc.itineraries.key()])),
  );

  const rows = versions.data ?? [];
  const [latest] = rows;
  const current = choice && choice.id === latest?.id ? choice : undefined;
  const dirty = changed || !!current;
  const busy = writes || start.isPending || (!!choice && !current);
  const onStart = () => start.mutate({ tourId: tour.id });

  const apply = (template: Template) => {
    const stage = ({ id }: { id: string }) => {
      setChoice({ id, key: crypto.randomUUID(), template });
      watch.onEdit?.();
    };

    if (latest?.status === 'draft') stage(latest);
    else start.mutate({ tourId: tour.id }, { onSuccess: stage });
  };

  const picker = can('tms.tour.manage') && (
    <ApplyTemplate
      tour={tour}
      selected={current?.template}
      busy={busy || versions.isFetching}
      onApply={apply}
    />
  );

  return (
    <div className="flex flex-col gap-4">
      {!watch.onEdit && <LeaveGuard dirty={dirty || writes} />}
      <ErrorText error={versions.error ?? start.error} />
      {latest ? (
        <VersionView
          key={latest.id}
          picker={picker}
          choice={current}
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
        versions.data && (
          <>
            {picker}
            <NoItinerary busy={busy} onStart={onStart} />
          </>
        )
      )}
    </div>
  );
};
