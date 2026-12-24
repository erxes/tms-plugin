import { RecordDetails } from '~/components/RecordDetails.tsx';
import { TourEdit } from './TourForm.tsx';
import {
  IconArchive,
  IconCopy,
  IconEyeOff,
  IconLayoutList,
  IconRestore,
  IconUser,
  IconWorldUpload,
} from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  buttonVariants,
  PanelSection,
  type TRecordSlotProps,
  usePanelExpanded,
  useRecordPanel,
} from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate } from 'react-router-dom';
import { FormInput } from '~/components/Forms.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import { type MenuItem, MoreMenu } from '~/components/MoreMenu.tsx';
import { Loaded, PanelTitle, TabBody } from '~/components/Panel.tsx';
import { TourDepartures } from '@/departures/TourDepartures.tsx';
import { PlanGuard, useAccess } from '~/lib/access.tsx';
import type { Tour } from '~/lib/api.ts';
import { text } from '~/lib/form.ts';
import { useEditItem } from '~/lib/editRecord.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { usePanelForm } from '~/lib/panelForm.ts';
import { useChannelLink } from '@/channels/useChannel.ts';
import { builderPath, tourPath, useRecordNavigation } from '~/lib/recordNavigation.ts';
import { TOUR } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { TourImages } from './TourImages.tsx';
import { Itinerary } from './Itinerary.tsx';
import { Prices } from './Prices.tsx';
import { PublishChecklist, useTourStatus } from './PublishChecklist.tsx';
import { Addons } from './Addons.tsx';
import { Translations } from './Translations.tsx';
import { TourDetails, TourFacts } from './TourFacts.tsx';

const useTour = (id: string) => useQuery(orpc.tours.get.queryOptions({ input: { id } }));

const PageTitle = ({ contentId }: TRecordSlotProps) => (
  <PanelTitle
    query={useTour(contentId)}
    title={(tour) => tour.name}
    status={(tour) => tour.status}
  />
);

/** Core can also open a saved tour from a panel link outside the TMS lists. */
export const TourTitle = (props: TRecordSlotProps) => {
  const expanded = usePanelExpanded();
  const panel = useRecordPanel();
  const link = useChannelLink();

  if (expanded) return <PageTitle {...props} />;

  const tab = panel?.tab;
  const search = tab && tab !== 'detail' ? `?tab=${encodeURIComponent(tab)}` : '';

  return <Navigate replace to={link(tourPath(props.contentId) + search)} />;
};

const DuplicateForm = ({ tour, onDone }: { tour: Tour; onDone: () => void }) => {
  const { t } = useTranslation('tms');
  const { openRecord } = useRecordNavigation();

  const duplicate = useMutation(
    orpc.tours.duplicate.mutationOptions(
      useAfterChange([orpc.tours.key()], (copy: { id: string }) => {
        onDone();
        openRecord(TOUR, copy.id);
      }),
    ),
  );

  return (
    <PanelSection title={t('Duplicate {{name}}', { name: tour.name })}>
      <SaveForm
        save={(form) => duplicate.mutate({ id: tour.id, name: text(form, 'name') })}
        error={duplicate.error}
        pending={duplicate.isPending}
        submit={t('Duplicate')}
        onCancel={onDone}
      >
        <FormInput
          icon={IconUser}
          label={t('Name')}
          name="name"
          required
          defaultValue={t('{{name}} (copy)', { name: tour.name })}
        />
      </SaveForm>
    </PanelSection>
  );
};

const TourBody = ({ tour }: { tour: Tour }) => {
  const { t } = useTranslation('tms');
  const { form, close } = usePanelForm(TOUR, tour.id);
  const link = useChannelLink();

  if (form === 'duplicate') return <DuplicateForm tour={tour} onDone={close} />;

  return (
    <RecordDetails
      key={tour.id}
      title={t('Basic information')}
      record={{ type: TOUR, id: tour.id }}
      renderEdit={(done) => <TourEdit tour={tour} done={done} />}
    >
      <div>
        <Link
          to={link(builderPath(tour.id))}
          className={buttonVariants({ variant: 'outline', size: 'sm' })}
        >
          <IconLayoutList />
          {t('Open tour builder')}
        </Link>
      </div>
      <TourFacts tour={tour} />
      <PublishChecklist tour={tour} />
      <TourDetails tour={tour} />
      <TourImages tour={tour} />
    </RecordDetails>
  );
};

export const TourDetail = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useTour(contentId)}>{(tour) => <TourBody tour={tour} />}</Loaded>
);

const useTourMenu = (tour: Tour): MenuItem[] => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const form = usePanelForm(TOUR, tour.id);

  const status = useTourStatus(tour);
  const publisher = can('tms.tour.publish');
  const { openBuilder } = useRecordNavigation();

  const edit = useEditItem(TOUR, tour.id);

  return [
    edit,
    {
      label: t('Publish'),
      icon: IconWorldUpload,
      primary: true,
      shown: publisher && tour.status === 'draft',
      run: () => status.to('published'),
    },
    {
      label: t('Unpublish'),
      icon: IconEyeOff,
      shown: publisher && tour.status === 'published',
      run: () => status.to('draft'),
    },
    {
      label: t('Restore as draft'),
      icon: IconRestore,
      shown: publisher && tour.status === 'archived',
      run: () => status.to('draft'),
    },
    {
      label: t('Archive'),
      icon: IconArchive,
      shown: publisher && tour.status !== 'archived',
      run: () => status.to('archived'),
    },
    {
      label: t('Duplicate'),
      icon: IconCopy,
      shown: can('tms.tour.manage'),
      run: () => form.open('duplicate'),
    },
    {
      label: t('Open tour builder'),
      icon: IconLayoutList,
      shown: true,
      run: () => openBuilder(tour.id),
    },
  ];
};

const Menu = ({ tour }: { tour: Tour }) => <MoreMenu items={useTourMenu(tour)} />;

// Core skips a hidden toggle when routing Ctrl/⌘ + Shift + Enter. Scope it to this header.
const hidePanelToggle = (actions: HTMLDivElement | null) => {
  const toggle = actions?.parentElement?.querySelector<HTMLElement>('[data-panel-expand]');

  if (!toggle) return;
  toggle.hidden = true;

  return () => {
    toggle.hidden = false;
  };
};

export const TourActions = ({ contentId }: TRecordSlotProps) => {
  const tour = useTour(contentId);

  return (
    <div ref={hidePanelToggle} className="contents">
      {tour.data && <Menu tour={tour.data} />}
    </div>
  );
};

const tab =
  (Body: (props: { tour: Tour }) => ReactNode) =>
  ({ contentId }: TRecordSlotProps) => (
    <Loaded query={useTour(contentId)}>
      {(tour) => (
        <TabBody>
          <Body tour={tour} />
        </TabBody>
      )}
    </Loaded>
  );

export const TourItineraryTab = tab(Itinerary);
export const TourPricesTab = tab(Prices);

export const TourAddonsTab = tab(({ tour }) => (
  <PlanGuard feature="addons">
    <Addons tour={tour} />
  </PlanGuard>
));

export const TourDeparturesTab = tab(TourDepartures);
export const TourTranslationsTab = tab(Translations);
