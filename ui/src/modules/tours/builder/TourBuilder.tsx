import { IconAlertTriangle, IconExternalLink, IconInfoCircle, IconMap2 } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Alert, Badge, buttonVariants, oneOf, Spinner } from 'erxes-ui';
import { parseAsString, useQueryStates } from 'nuqs';
import { type ReactNode, useState } from 'react';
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
import { ContentStep, LanguagePicker } from './ContentStep.tsx';
import { MediaStep } from './MediaStep.tsx';
import { PlacesStep } from './PlacesStep.tsx';
import { PricingStep } from './PricingStep.tsx';
import { PublishStep } from './PublishStep.tsx';
import { useTourWrites } from './writes.ts';
import { BuilderState, useBuilder } from './state.tsx';
import { StepNav } from './StepNav.tsx';
import { StepFooter } from './StepActions.tsx';
import { FormActions } from '~/components/FormLayout.tsx';
import {
  type Facts,
  type Lacks,
  lacksOf,
  type Step,
  STEP_HINTS,
  STEP_NAMES,
  STEPS,
} from './steps.ts';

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

const StepBody = ({ step, facts }: { step: Step; facts: Facts }) => {
  const { saved, touch, discard } = useBuilder();
  const { tour } = facts;

  const bodies: Record<Step, () => ReactNode> = {
    basics: () => <ContentStep section="basics" tour={tour} translations={facts.translations} />,
    places: () => <PlacesStep tour={tour} />,
    content: () => <ContentStep section="content" tour={tour} translations={facts.translations} />,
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
        <span className="text-xs text-muted-foreground">
          {t('Step {{n}} of {{total}}', { n: STEPS.indexOf(step) + 1, total: STEPS.length })}
        </span>
        <h1 className="text-lg font-semibold">{t(STEP_NAMES[step])}</h1>
        <p className="text-sm text-muted-foreground">{t(STEP_HINTS[step])}</p>
      </div>
      <div className="flex min-w-0 flex-col gap-1 sm:items-end">
        {(step === 'basics' || step === 'content') && (
          <LanguagePicker section={step} tour={facts.tour} translations={facts.translations} />
        )}
        <SaveState />
      </div>
    </header>
  );
};

const Builder = ({
  facts,
  step,
  recommended,
  onPick,
}: {
  facts: Facts;
  step: Step;
  recommended: Lacks['recommended'];
  onPick: (step: Step) => void;
}) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const { dirty, discard } = useBuilder();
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

  return (
    <div className="flex h-full min-h-0 flex-col gap-4 p-4 md:flex-row md:items-start md:gap-6 md:p-6">
      <aside className="flex min-h-0 shrink-0 flex-col gap-2 md:max-h-full md:w-72 md:rounded-lg md:border md:bg-card md:p-2">
        <StepNav facts={facts} step={step} onPick={(next) => void pick(next)} />
        <div className="flex shrink-0 flex-col gap-2 border-t pt-2">
          <div ref={setActions} className="empty:hidden" />
          <StepFooter step={step} disabled={writes} onPick={(next) => void pick(next)} />
        </div>
      </aside>
      <main
        key={step}
        className="flex min-h-0 w-full max-w-4xl min-w-0 flex-1 flex-col gap-4 overflow-y-auto scrollbar-gutter-stable px-1 pb-2 md:h-full [&>*]:shrink-0"
      >
        <StepHeader step={step} facts={facts} />
        {!can('tms.tour.manage') && (
          <p role="note" className="text-sm text-muted-foreground">
            {t(
              'You can look at this tour. Changing it needs the right to create and change tours.',
            )}
          </p>
        )}
        {recommended.length > 0 && (
          <Alert>
            <IconInfoCircle />
            <Alert.Title>{t('Recommended')}</Alert.Title>
            <Alert.Description>
              <p>{recommended.map((name) => t(name)).join(', ')}</p>
            </Alert.Description>
          </Alert>
        )}
        <FormActions value={{ target: actions, dirty }}>
          <StepBody step={step} facts={facts} />
        </FormActions>
      </main>
      <LeaveGuard dirty={dirty || writes} />
    </div>
  );
};

const Header = ({
  facts: { tour, state },
  required,
}: {
  facts: Facts;
  required: Lacks['required'];
}) => {
  const { t } = useTranslation('tms');
  const link = useChannelLink();

  return (
    <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
      <div className="flex min-w-0 items-center gap-2 max-sm:flex-1">
        <StatusBadge status={tour.status} />
        {required.length > 0 && (
          <Badge
            role="note"
            title={t('Needed to publish')}
            variant="destructive"
            className="h-auto min-h-6 min-w-0 whitespace-normal"
          >
            <IconAlertTriangle aria-hidden />
            <span>
              <span className="max-sm:sr-only">{t('Needed to publish')} · </span>
              {required.map((name) => t(name)).join(', ')}
            </span>
          </Badge>
        )}
      </div>
      {state.changed.length > 0 && <Badge variant="warning">{t('Not published yet')}</Badge>}
      <Link
        to={link(tourPath(tour.id))}
        title={t('Open tour')}
        className={buttonVariants({ variant: 'outline' })}
      >
        <IconExternalLink />
        <span className="max-sm:sr-only">{t('Open tour')}</span>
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
  const [picked, setPicked] = useQueryStates({ step: parseAsString, translation: parseAsString });
  const step = oneOf(STEPS, picked.step) ?? 'basics';
  const current = facts && { facts, ...lacksOf(step, facts) };

  return (
    <BuilderState>
      <Page
        icon={IconMap2}
        crumbs={[
          { label: t('Tours'), to: link('/tms/tours') },
          { label: facts?.tour.name ?? '…', to: link(tourPath(id)) },
          { label: t('Tour builder') },
        ]}
        wrapHeader
        actions={current && <Header facts={current.facts} required={current.required} />}
      >
        <ErrorText error={error} />
        {current ? (
          <Builder
            facts={current.facts}
            step={step}
            recommended={current.recommended}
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
