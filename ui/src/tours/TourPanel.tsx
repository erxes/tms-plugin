import {
  IconAlignLeft,
  IconCalendar,
  IconCheck,
  IconCategory,
  IconCircleCheck,
  IconCoins,
  IconMapPin,
  IconMountain,
  IconReceiptRefund,
  IconUsersGroup,
  IconX,
} from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { PanelSection, type TRecordSlotProps, useOpenRecord } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { FormInput, SaveForm } from '../components/Forms.tsx';
import { type MenuItem, MoreMenu } from '../components/MoreMenu.tsx';
import { Field, Loaded, PanelTitle, TabBody } from '../components/Panel.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import { TourDepartures } from '../departures/TourDepartures.tsx';
import { useAccess } from '../lib/access.tsx';
import type { Tour } from '../lib/api.ts';
import { text } from '../lib/form.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { usePanelForm } from '../lib/panelForm.ts';
import { TOUR } from '../lib/records.ts';
import { orpc } from '../orpc.ts';
import { Itinerary } from './Itinerary.tsx';
import { Prices } from './Prices.tsx';
import { policyText, TourEdit } from './TourForm.tsx';

/** The tour the panel shows; its slots share this one query. */
const useTour = (id: string) => useQuery(orpc.tours.get.queryOptions({ input: { id } }));

export const TourTitle = ({ contentId }: TRecordSlotProps) => (
  <PanelTitle query={useTour(contentId)} title={(tour) => tour.name} />
);

const Summary = ({ tour }: { tour: Tour }) => {
  const { t } = useTranslation('tms');

  return (
    <PanelSection title={t('Tour')}>
      <Field label="Status" icon={IconCircleCheck}>
        <StatusBadge status={tour.status} />
      </Field>
      <Field label="Days" icon={IconCalendar}>
        {tour.durationDays}
      </Field>
      <Field label="Group size" icon={IconUsersGroup}>
        {`${tour.minGroupSize}–${tour.maxGroupSize ?? '∞'}`}
      </Field>
      <Field label="Currency" icon={IconCoins}>
        {tour.currency}
      </Field>
      <Field label="Destination" icon={IconMapPin}>
        {tour.destination}
      </Field>
      <Field label="Category and type" icon={IconCategory}>
        {[tour.category, tour.tourType].filter(Boolean).join(' · ')}
      </Field>
      <Field label="Difficulty" icon={IconMountain}>
        {tour.difficulty}
      </Field>
      <Field label="Refunds (days:percent)" icon={IconReceiptRefund}>
        {policyText(tour.cancellationPolicy)}
      </Field>
      <Field label="Included" icon={IconCheck}>
        {tour.included.join(', ')}
      </Field>
      <Field label="Not included" icon={IconX}>
        {tour.excluded.join(', ')}
      </Field>
      <Field label="Description" icon={IconAlignLeft}>
        {tour.description}
      </Field>
    </PanelSection>
  );
};

const DuplicateForm = ({ tour, onDone }: { tour: Tour; onDone: () => void }) => {
  const { t } = useTranslation('tms');
  const { open } = useOpenRecord();
  const after = useAfterChange([orpc.tours.key()], onDone);

  const duplicate = useMutation(
    orpc.tours.duplicate.mutationOptions({
      ...after,
      onSuccess: (copy) => {
        after.onSuccess();
        open({ contentType: TOUR, contentId: copy.id });
      },
    }),
  );

  return (
    <PanelSection title={t('Duplicate {{name}}', { name: tour.name })}>
      <SaveForm
        save={(form) =>
          duplicate.mutate({ id: tour.id, code: text(form, 'code'), name: text(form, 'name') })
        }
        error={duplicate.error}
        pending={duplicate.isPending}
        submit={t('Duplicate')}
        onCancel={onDone}
      >
        <FormInput label={t('Code')} name="code" required defaultValue={`${tour.code}-COPY`} />
        <FormInput label={t('Name')} name="name" required defaultValue={tour.name} />
      </SaveForm>
    </PanelSection>
  );
};

/** The Detail tab: the tour's facts and fields, or the duplicate form its menu opened. */
const TourBody = ({ tour }: { tour: Tour }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const { form, close } = usePanelForm(TOUR, tour.id);

  if (form === 'duplicate') return <DuplicateForm tour={tour} onDone={close} />;

  return (
    <>
      <Summary tour={tour} />
      {can('tms.tour.manage') && (
        <PanelSection title={t('Details')}>
          <TourEdit key={new Date(tour.updatedAt).getTime()} tour={tour} />
        </PanelSection>
      )}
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

  const to = (status: 'published' | 'archived') => setStatus.mutate({ id: tour.id, status });

  return [
    {
      label: t('Publish'),
      shown: can('tms.tour.publish') && tour.status !== 'published',
      run: () => to('published'),
    },
    {
      label: t('Archive'),
      shown: can('tms.tour.publish') && tour.status === 'published',
      run: () => to('archived'),
    },
    { label: t('Duplicate'), shown: can('tms.tour.manage'), run: () => form.open('duplicate') },
  ];
};

const Menu = ({ tour }: { tour: Tour }) => <MoreMenu items={useTourMenu(tour)} />;

/** The panel header's menu: publish, archive and duplicate. */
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
export const TourDeparturesTab = tab(TourDepartures);
