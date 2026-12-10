import {
  IconAlertCircle,
  IconArrowLeft,
  IconArrowRight,
  IconCircleCheck,
  IconCircleDashed,
  IconExternalLink,
  IconMap2,
} from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Badge, Button, buttonVariants, cn, oneOf, Spinner } from 'erxes-ui';
import { useQueryState } from 'nuqs';
import { type ReactNode, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { LeaveGuard, useConfirmDiscard } from '~/components/LeaveGuard.tsx';
import { ErrorText, Page } from '~/components/Page.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import { dateTime } from '~/lib/format.ts';
import { orpc } from '~/orpc.ts';
import { Itinerary } from '@/tours/Itinerary.tsx';
import { BasicsStep } from './BasicsStep.tsx';
import { ContentStep } from './ContentStep.tsx';
import { MediaStep } from './MediaStep.tsx';
import { PlacesStep } from './PlacesStep.tsx';
import { PricingStep } from './PricingStep.tsx';
import { PublishStep } from './PublishStep.tsx';
import { useTourWrites } from './writes.ts';
import { BuilderState, useBuilder } from './state.tsx';
import {
  type Facts,
  type Lacks,
  lacksOf,
  type Step,
  STEP_NAMES,
  type StepState,
  STEPS,
  stateOf,
} from './steps.ts';

const STATE_ICONS = {
  done: IconCircleCheck,
  partial: IconAlertCircle,
  todo: IconCircleDashed,
} as const;

const STATE_NAMES: Record<StepState, string> = {
  done: 'Complete',
  partial: 'Could be better',
  todo: 'Needed to publish',
};

const StateIcon = ({ state }: { state: StepState }) => {
  const Icon = STATE_ICONS[state];

  return (
    <Icon
      aria-hidden
      className={cn(
        'size-4 shrink-0',
        state === 'done' && 'text-success-text',
        state === 'partial' && 'text-warning-text',
        state === 'todo' && 'text-muted-foreground',
      )}
    />
  );
};

/** The steps in order, each with how complete it is; a step with unsaved changes asks first. */
const StepNav = ({
  facts,
  step,
  onPick,
}: {
  facts: Facts;
  step: Step;
  onPick: (step: Step) => void;
}) => {
  const { t } = useTranslation('tms');
  const nav = useRef<HTMLElement>(null);

  // On a narrow screen the steps scroll sideways: keep the current one in sight.
  useEffect(() => {
    const current = nav.current?.querySelector<HTMLElement>(`[data-step="${step}"]`);
    const list = nav.current;

    if (current && list && list.scrollWidth > list.clientWidth) {
      list.scrollTo({ left: current.offsetLeft - (list.clientWidth - current.offsetWidth) / 2 });
    }
  }, [step]);

  return (
    <nav
      ref={nav}
      aria-label={t('Tour builder steps')}
      className="-mx-4 shrink-0 self-stretch overflow-x-auto px-4 md:mx-0 md:w-64 md:self-start md:px-0"
    >
      <ol className="flex gap-1 md:flex-col">
        {STEPS.map((each, index) => {
          const state = stateOf(lacksOf(each, facts));

          return (
            <li key={each} className="shrink-0">
              <Button
                type="button"
                variant="nav"
                className="justify-start md:w-full"
                data-step={each}
                aria-current={each === step ? 'step' : undefined}
                onClick={() => onPick(each)}
              >
                <StateIcon state={state} />
                {index + 1}. {t(STEP_NAMES[each])}
                <span className="sr-only">: {t(STATE_NAMES[state])}</span>
              </Button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
};

/** What the step still needs to publish, and what would make it better. */
const StepLacks = ({ lacks }: { lacks: Lacks }) => {
  const { t } = useTranslation('tms');

  if (!lacks.required.length && !lacks.recommended.length) return null;

  return (
    <div className="flex flex-col gap-1 rounded-md border p-3 text-sm">
      {lacks.required.length > 0 && (
        <p>
          <span className="font-medium">{t('Needed to publish')}: </span>
          {lacks.required.map((name) => t(name)).join(', ')}
        </p>
      )}
      {lacks.recommended.length > 0 && (
        <p className="text-muted-foreground">
          <span className="font-medium">{t('Recommended')}: </span>
          {lacks.recommended.map((name) => t(name)).join(', ')}
        </p>
      )}
    </div>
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

  const facts: Facts | null = tour.data
    ? {
        tour: tour.data,
        checks: checks.data ?? [],
        pictures: pictures.data ?? [],
        translations: translations.data ?? [],
        state: state.data ?? { published: null, changed: [] },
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
    <div className="flex flex-col gap-4 p-4 md:flex-row md:items-start">
      <StepNav facts={facts} step={step} onPick={(next) => void pick(next)} />
      <main className="flex min-w-0 flex-1 flex-col gap-4">
        <header className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-base font-semibold">{t(STEP_NAMES[step])}</h1>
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

  return (
    <div className="flex items-center gap-2">
      <StatusBadge status={tour.status} />
      {state.changed.length > 0 && <Badge variant="warning">{t('Not published yet')}</Badge>}
      <Link to={`/tms/tours/${tour.id}`} className={buttonVariants({ variant: 'outline' })}>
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
  const { facts, error } = useFacts(id);

  return (
    <BuilderState>
      <Page
        icon={IconMap2}
        crumbs={[
          { label: t('Tours'), to: '/tms/tours' },
          { label: facts?.tour.name ?? '…', to: `/tms/tours/${id}` },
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
