import { IconArchive, IconCopy, IconEyeOff, IconUser, IconWorldUpload } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { PanelSection, type TRecordSlotProps, useOpenRecord } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { FormInput, SaveForm } from '~/components/Forms.tsx';
import { type MenuItem, MoreMenu } from '~/components/MoreMenu.tsx';
import { Loaded, PanelTitle, TabBody } from '~/components/Panel.tsx';
import { TourDepartures } from '@/departures/TourDepartures.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Tour } from '~/lib/api.ts';
import { text } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { usePanelForm } from '~/lib/panelForm.ts';
import { TOUR } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { TourImages } from './TourImages.tsx';
import { Itinerary } from './Itinerary.tsx';
import { Prices } from './Prices.tsx';
import { Addons } from './Addons.tsx';
import { Translations } from './Translations.tsx';
import { TourDetails, TourFacts } from './TourFacts.tsx';

const useTour = (id: string) => useQuery(orpc.tours.get.queryOptions({ input: { id } }));

export const TourTitle = ({ contentId }: TRecordSlotProps) => (
  <PanelTitle
    query={useTour(contentId)}
    title={(tour) => tour.name}
    status={(tour) => tour.status}
  />
);

const DuplicateForm = ({ tour, onDone }: { tour: Tour; onDone: () => void }) => {
  const { t } = useTranslation('tms');
  const { open } = useOpenRecord();

  const duplicate = useMutation(
    orpc.tours.duplicate.mutationOptions(
      useAfterChange([orpc.tours.key()], (copy: { id: string }) => {
        onDone();
        open({ contentType: TOUR, contentId: copy.id });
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
  const { form, close } = usePanelForm(TOUR, tour.id);

  if (form === 'duplicate') return <DuplicateForm tour={tour} onDone={close} />;

  return (
    <>
      <TourFacts tour={tour} />
      <TourDetails tour={tour} />
      <TourImages tour={tour} />
    </>
  );
};

export const TourDetail = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useTour(contentId)}>{(tour) => <TourBody tour={tour} />}</Loaded>
);

const useTourMenu = (tour: Tour): MenuItem[] => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const form = usePanelForm(TOUR, tour.id);

  const setStatus = useMutation(
    orpc.tours.setStatus.mutationOptions(useAfterChange([orpc.tours.key()])),
  );

  const to = (status: 'draft' | 'published' | 'archived') =>
    setStatus.mutate({ id: tour.id, status });

  return [
    {
      label: t('Publish'),
      icon: IconWorldUpload,
      primary: true,
      shown: can('tms.tour.publish') && tour.status !== 'published',
      run: () => to('published'),
    },
    {
      label: t('Unpublish'),
      icon: IconEyeOff,
      shown: can('tms.tour.publish') && tour.status === 'published',
      run: () => to('draft'),
    },
    {
      label: t('Archive'),
      icon: IconArchive,
      shown: can('tms.tour.publish') && tour.status === 'published',
      run: () => to('archived'),
    },
    {
      label: t('Duplicate'),
      icon: IconCopy,
      shown: can('tms.tour.manage'),
      run: () => form.open('duplicate'),
    },
  ];
};

const Menu = ({ tour }: { tour: Tour }) => <MoreMenu items={useTourMenu(tour)} />;

export const TourActions = ({ contentId }: TRecordSlotProps) => {
  const tour = useTour(contentId);

  return tour.data ? <Menu tour={tour.data} /> : null;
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
export const TourAddonsTab = tab(Addons);
export const TourDeparturesTab = tab(TourDepartures);
export const TourTranslationsTab = tab(Translations);
