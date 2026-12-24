import { IconMap2 } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { oneOf, Spinner } from 'erxes-ui';
import { parseAsString, useQueryStates } from 'nuqs';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';
import { LeaveGuard, useConfirmDiscard } from '~/components/LeaveGuard.tsx';
import { ErrorText, Page } from '~/components/Page.tsx';
import { PlanGuard } from '~/lib/access.tsx';
import { dateTime } from '~/lib/format.ts';
import { orpc } from '~/orpc.ts';
import { tourPath } from '~/lib/recordNavigation.ts';
import { useChannelLink } from '@/channels/useChannel.ts';
import { TourDepartures } from '@/departures/TourDepartures.tsx';
import { Addons } from '@/tours/Addons.tsx';
import { BuilderHeader } from './BuilderHeader.tsx';
import { ContentStep } from './ContentStep.tsx';
import { ItineraryStep } from './ItineraryStep.tsx';
import { MediaStep } from './MediaStep.tsx';
import { PlacesStep } from './PlacesStep.tsx';
import { PricingStep } from './PricingStep.tsx';
import { PublishStep } from './PublishStep.tsx';
import { useTourWrites } from './writes.ts';
import { BuilderState, useBuilder } from './state.tsx';
import { StepLanguage } from './StepLanguage.tsx';
import { StepNav } from './StepNav.tsx';
import { StepFooter } from './StepActions.tsx';
import { FormActions } from '~/components/FormLayout.tsx';
import { type Facts, lacksOf, type Step, STEP_HINTS, STEP_NAMES, STEPS } from './steps.ts';

/** Saved or not, on the step's own line, so the fields below keep their place. */
const SaveState = () => {
  const { t } = useTranslation('tms');
  const { dirty, savedAt } = useBuilder();

  const writes = useTourWrites();

  if (writes) return <output className="text-xs text-muted-foreground">{t('Saving…')}</output>;

  if (dirty) return <output className="text-xs text-warning-text">{t('Unsaved changes')}</output>;

  return savedAt ? (
    <output className="text-xs text-muted-foreground">
      {t('Saved {{at}}', { at: dateTime(savedAt.toISOString()) })}
    </output>
  ) : null;
};

const StepBody = ({ step, facts }: { step: Step; facts: Facts }) => {
  const { tour } = facts;

  const bodies: Record<Step, () => ReactNode> = {
    basics: () => <ContentStep section="basics" tour={tour} translations={facts.translations} />,
    places: () => <PlacesStep tour={tour} />,
    content: () => <ContentStep section="content" tour={tour} translations={facts.translations} />,
    media: () => <MediaStep tour={tour} pictures={facts.pictures} />,
    itinerary: () => <ItineraryStep facts={facts} />,
    pricing: () => <PricingStep tour={tour} />,
    addons: () => (
      <PlanGuard feature="addons">
        <Addons tour={tour} />
      </PlanGuard>
    ),
    departures: () => <TourDepartures tour={tour} />,
    publish: () => <PublishStep facts={facts} />,
  };

  return bodies[step]();
};

const useFacts = (id: string) => {
  const tour = useQuery(orpc.tours.get.queryOptions({ input: { id } }));
  const checks = useQuery(orpc.tours.publishCheck.queryOptions({ input: { id } }));
  const pictures = useQuery(orpc.media.list.queryOptions({ input: { tourId: id } }));

  const translations = useQuery(
    orpc.tourContent.listTranslations.queryOptions({ input: { tourId: id } }),
  );

  const state = useQuery(orpc.tours.revisionState.queryOptions({ input: { id } }));

  const departures = useQuery(
    orpc.departures.list.queryOptions({ input: { tourId: id, limit: 1 } }),
  );

  const facts: Facts | null =
    tour.data && translations.data
      ? {
          tour: tour.data,
          checks: checks.data ?? [],
          pictures: pictures.data ?? [],
          translations: translations.data,
          state: state.data ?? { published: null, changed: [] },
          hasDeparture: (departures.data?.items.length ?? 0) > 0,
        }
      : null;

  return {
    facts,
    error: tour.error ?? checks.error ?? pictures.error ?? translations.error ?? state.error,
  };
};

const StepHeader = ({ step, facts }: { step: Step; facts: Facts }) => {
  const { t } = useTranslation('tms');

  return (
    <header className="flex flex-wrap items-start justify-between gap-2 border-b pb-3">
      <div className="flex flex-col gap-0.5">
        <span className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
          {t('Step {{n}} of {{total}}', { n: STEPS.indexOf(step) + 1, total: STEPS.length })}
          <SaveState />
        </span>
        <h1 className="text-lg font-semibold">{t(STEP_NAMES[step])}</h1>
        <p className="text-sm text-muted-foreground">{t(STEP_HINTS[step])}</p>
      </div>
      <StepLanguage step={step} facts={facts} />
    </header>
  );
};

const Builder = ({
  facts,
  step,
  onPick,
}: {
  facts: Facts;
  step: Step;
  onPick: (step: Step) => void;
}) => {
  const { dirty, discard, afterSave } = useBuilder();
  const confirmDiscard = useConfirmDiscard();
  const writes = useTourWrites();
  const [actions, setActions] = useState<HTMLDivElement | null>(null);

  const pick = async (next: Step) => {
    if (next === step || writes) return;

    if (dirty) {
      if (!(await confirmDiscard())) return;

      discard();
    }

    onPick(next);
  };

  // The step's own Save, so its checks run; a step without one asks about what is not saved.
  const goOn = (next: Step) => {
    const save = actions?.querySelector<HTMLButtonElement>('button[type="submit"]');

    if (!dirty || !save) {
      void pick(next);

      return;
    }

    afterSave(() => onPick(next));
    save.click();
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-4 p-4 md:flex-row md:items-start md:gap-6 md:p-6">
      <aside className="flex min-h-0 shrink-0 flex-col gap-2 md:max-h-full md:w-72 md:rounded-lg xl:w-88 md:border md:bg-card md:p-2">
        <StepNav facts={facts} step={step} onPick={(next) => void pick(next)} />
        <div className="flex shrink-0 flex-col gap-2 border-t pt-2">
          <div ref={setActions} className="empty:hidden" />
          <StepFooter
            step={step}
            disabled={writes}
            dirty={dirty}
            onPick={(next) => void pick(next)}
            onNext={goOn}
          />
        </div>
      </aside>
      <main
        key={step}
        className="min-h-0 w-full min-w-0 flex-1 overflow-y-auto px-1 pt-1 pb-2 md:h-full"
      >
        <div className="flex max-w-5xl flex-col gap-4">
          <StepHeader step={step} facts={facts} />
          <FormActions value={{ target: actions, dirty }}>
            <StepBody step={step} facts={facts} />
          </FormActions>
        </div>
      </main>
      <LeaveGuard dirty={dirty || writes} />
    </div>
  );
};

/** Tour builder: a tour's product page made step by step, saved as it goes, then published. */
export const TourBuilder = () => {
  const { t } = useTranslation('tms');
  const id = useParams().id ?? '';
  const link = useChannelLink();
  const { facts, error } = useFacts(id);
  const [picked, setPicked] = useQueryStates({ step: parseAsString, translation: parseAsString });
  const step = oneOf(STEPS, picked.step) ?? 'basics';
  const current = facts && { facts, lacks: lacksOf(step, facts) };

  return (
    <BuilderState>
      <Page
        icon={IconMap2}
        crumbs={[
          { label: t('Tours'), to: link('/tms/tours') },
          { label: facts?.tour.name ?? '…', to: link(tourPath(id)) },
          { label: t('Tour builder') },
        ]}
        actions={current && <BuilderHeader facts={current.facts} lacks={current.lacks} />}
      >
        <ErrorText error={error} />
        {current ? (
          <Builder
            facts={current.facts}
            step={step}
            onPick={(next) => void setPicked({ step: next, translation: null })}
          />
        ) : (
          !error && (
            <div className="flex justify-center p-8">
              <Spinner />
            </div>
          )
        )}
      </Page>
    </BuilderState>
  );
};
