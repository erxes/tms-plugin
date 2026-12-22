import {
  IconAlertTriangle,
  IconArrowLeft,
  IconArrowRight,
  IconExternalLink,
  IconInfoCircle,
  IconMap2,
} from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Alert, Badge, Button, buttonVariants, oneOf, Spinner } from 'erxes-ui';
import { useQueryState } from 'nuqs';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { LeaveGuard, useConfirmDiscard } from '~/components/LeaveGuard.tsx';
import { ErrorText, Page } from '~/components/Page.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { PlanGuard, useAccess } from '~/lib/access.tsx';
import { dateTime } from '~/lib/format.ts';
import { orpc } from '~/orpc.ts';
import { tourPath } from '~/lib/recordNavigation.ts';
import { useChannelLink } from '@/channels/useChannel.ts';
import { TourDepartures } from '@/departures/TourDepartures.tsx';
import { Addons } from '@/tours/Addons.tsx';
import { Itinerary } from '@/tours/Itinerary.tsx';
import { BasicsStep } from './BasicsStep.tsx';
import { ContentStep } from './ContentStep.tsx';
import { MediaStep } from './MediaStep.tsx';
import { PlacesStep } from './PlacesStep.tsx';
import { PricingStep } from './PricingStep.tsx';
import { PublishStep } from './PublishStep.tsx';
import { useTourWrites } from './writes.ts';
import { BuilderState, useBuilder } from './state.tsx';
import { StepNav } from './StepNav.tsx';
import {
  type Facts,
  type Lacks,
  lacksOf,
  type Step,
  STEP_HINTS,
  STEP_NAMES,
  STEPS,
} from './steps.ts';

/**
 * What the step still needs to publish, in a red frame no member can miss, or else what would
 * make it better, as a plain notice.
 */
const StepLacks = ({ lacks: { required, recommended } }: { lacks: Lacks }) => {
  const { t } = useTranslation('tms');
  const names = (list: string[]) => list.map((name) => t(name)).join(', ');

  if (required.length)
    return (
      <div
        role="note"
        className="flex gap-3 rounded-lg border border-destructive bg-background p-3"
      >
        <IconAlertTriangle aria-hidden className="mt-0.5 size-4 flex-none text-destructive" />
        <div className="flex min-w-0 flex-col gap-1 text-sm">
          <p className="font-medium text-destructive-text">{t('Needed to publish')}</p>
          <p>{names(required)}</p>
          {recommended.length > 0 && (
            <p className="text-muted-foreground">
              {t('Recommended')}: {names(recommended)}
            </p>
          )}
        </div>
      </div>
    );

  if (!recommended.length) return null;

  return (
    <Alert>
      <IconInfoCircle />
      <Alert.Title>{t('Recommended')}</Alert.Title>
      <Alert.Description>
        <p>{names(recommended)}</p>
      </Alert.Description>
    </Alert>
  );
};

/** Saved or not, said where the member looks for it. */
const SaveState = () => {
  const { t } = useTranslation('tms');
  const { dirty, savedAt } = useBuilder();

  const writes = useTourWrites();

  if (writes) return <output className="text-xs text-muted-foreground">{t('Saving…')}</output>;

  if (dirty) return <Badge variant="warning">{t('Unsaved changes')}</Badge>;

  return savedAt ? (
    <output className="text-xs text-muted-foreground">
      {t('Saved {{at}}', { at: dateTime(savedAt.toISOString()) })}
    </output>
  ) : null;
};

/** Back and on through the steps, below the step: the step nav's order, with its guard. */
const StepFooter = ({ step, onPick }: { step: Step; onPick: (step: Step) => void }) => {
  const { t } = useTranslation('tms');
  const index = STEPS.indexOf(step);
  const previous = STEPS[index - 1];
  const next = STEPS[index + 1];

  return (
    <nav
      aria-label={t('Previous and next step')}
      className="flex flex-wrap justify-between gap-2 border-t pt-4"
    >
      {previous ? (
        <Button
          type="button"
          variant="outline"
          className="max-w-full whitespace-normal text-start"
          onClick={() => onPick(previous)}
        >
          <IconArrowLeft />
          {t('Back')}: {t(STEP_NAMES[previous])}
        </Button>
      ) : (
        <span />
      )}
      {next && (
        <Button
          type="button"
          className="ml-auto max-w-full whitespace-normal text-start"
          onClick={() => onPick(next)}
        >
          {t('Next')}: {t(STEP_NAMES[next])}
          <IconArrowRight />
        </Button>
      )}
    </nav>
  );
};

const StepBody = ({ step, facts }: { step: Step; facts: Facts }) => {
  const { saved, touch, discard } = useBuilder();
  const { tour } = facts;

  const bodies: Record<Step, () => ReactNode> = {
    basics: () => <BasicsStep tour={tour} />,
    places: () => <PlacesStep tour={tour} />,
    content: () => <ContentStep tour={tour} translations={facts.translations} />,
    media: () => <MediaStep tour={tour} pictures={facts.pictures} />,
    itinerary: () => <Itinerary tour={tour} onEdit={touch} onSaved={saved} onDiscard={discard} />,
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

  const facts: Facts | null = tour.data
    ? {
        tour: tour.data,
        checks: checks.data ?? [],
        pictures: pictures.data ?? [],
        translations: translations.data ?? [],
        state: state.data ?? { published: null, changed: [] },
        hasDeparture: (departures.data?.items.length ?? 0) > 0,
      }
    : null;

  return {
    facts,
    error: tour.error ?? checks.error ?? pictures.error ?? translations.error ?? state.error,
  };
};

const Builder = ({ facts }: { facts: Facts }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const { dirty, discard } = useBuilder();
  const confirmDiscard = useConfirmDiscard();
  const [picked, setPicked] = useQueryState('step');
  const step = oneOf(STEPS, picked) ?? 'basics';
  const writes = useTourWrites();

  const pick = async (next: Step) => {
    if (next === step || writes) return;

    if (dirty) {
      if (!(await confirmDiscard())) return;

      discard();
    }

    void setPicked(next);
  };

  return (
    <div className="flex flex-col gap-6 p-4 md:flex-row md:items-start md:p-6">
      <StepNav facts={facts} step={step} onPick={(next) => void pick(next)} />
      <main className="flex w-full max-w-4xl min-w-0 flex-1 flex-col gap-4">
        <header className="flex flex-wrap items-start justify-between gap-2 border-b pb-3">
          <div className="flex flex-col gap-0.5">
            <span className="text-xs text-muted-foreground">
              {t('Step {{n}} of {{total}}', { n: STEPS.indexOf(step) + 1, total: STEPS.length })}
            </span>
            <h1 className="text-lg font-semibold">{t(STEP_NAMES[step])}</h1>
            <p className="text-sm text-muted-foreground">{t(STEP_HINTS[step])}</p>
          </div>
          <SaveState />
        </header>
        {!can('tms.tour.manage') && (
          <p role="note" className="text-sm text-muted-foreground">
            {t(
              'You can look at this tour. Changing it needs the right to create and change tours.',
            )}
          </p>
        )}
        <StepLacks lacks={lacksOf(step, facts)} />
        <StepBody key={step} step={step} facts={facts} />
        <StepFooter step={step} onPick={(next) => void pick(next)} />
      </main>
      <LeaveGuard dirty={dirty || writes} />
    </div>
  );
};

const Header = ({ facts: { tour, state } }: { facts: Facts }) => {
  const { t } = useTranslation('tms');
  const link = useChannelLink();

  return (
    <div className="flex items-center gap-2">
      <StatusBadge status={tour.status} />
      {state.changed.length > 0 && <Badge variant="warning">{t('Not published yet')}</Badge>}
      <Link to={link(tourPath(tour.id))} className={buttonVariants({ variant: 'outline' })}>
        <IconExternalLink />
        {t('Open tour')}
      </Link>
    </div>
  );
};

/** Tour builder: a tour's product page made step by step, saved as it goes, then published. */
export const TourBuilder = () => {
  const { t } = useTranslation('tms');
  const id = useParams().id ?? '';
  const link = useChannelLink();
  const { facts, error } = useFacts(id);

  return (
    <BuilderState>
      <Page
        icon={IconMap2}
        crumbs={[
          { label: t('Tours'), to: link('/tms/tours') },
          { label: facts?.tour.name ?? '…', to: link(tourPath(id)) },
          { label: t('Tour builder') },
        ]}
        actions={facts && <Header facts={facts} />}
      >
        <ErrorText error={error} />
        {facts ? (
          <Builder facts={facts} />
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
