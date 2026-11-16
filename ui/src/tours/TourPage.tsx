import { IconMap2 } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, Tabs } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import { FormInput, FormSheet, SaveForm } from '../components/Forms.tsx';
import { ErrorText, Page, Stat } from '../components/Page.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import { TourDepartures } from '../departures/TourDepartures.tsx';
import { useAccess } from '../lib/access.tsx';
import type { Tour } from '../lib/api.ts';
import { text } from '../lib/form.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { orpc } from '../orpc.ts';
import { Itinerary } from './Itinerary.tsx';
import { Prices } from './Prices.tsx';
import { policyText, TourSheet } from './TourSheet.tsx';

const Details = ({ tour }: { tour: Tour }) => {
  const { t } = useTranslation('tms');
  const none = t('None');

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label={t('Status')} value={<StatusBadge status={tour.status} />} />
        <Stat label={t('Days')} value={tour.durationDays} />
        <Stat label={t('Group size')} value={`${tour.minGroupSize}–${tour.maxGroupSize ?? '∞'}`} />
        <Stat label={t('Currency')} value={tour.currency} />
      </div>
      <dl className="grid gap-x-6 gap-y-3 text-sm md:grid-cols-4">
        <dt className="text-muted-foreground">{t('Destination')}</dt>
        <dd className="md:col-span-3">{tour.destination || none}</dd>
        <dt className="text-muted-foreground">{t('Category and type')}</dt>
        <dd className="md:col-span-3">
          {[tour.category, tour.tourType].filter(Boolean).join(' · ') || none}
        </dd>
        <dt className="text-muted-foreground">{t('Difficulty')}</dt>
        <dd className="md:col-span-3">{tour.difficulty || none}</dd>
        <dt className="text-muted-foreground">{t('Description')}</dt>
        <dd className="whitespace-pre-wrap md:col-span-3">{tour.description || none}</dd>
        <dt className="text-muted-foreground">{t('Included')}</dt>
        <dd className="md:col-span-3">{tour.included.join(', ') || none}</dd>
        <dt className="text-muted-foreground">{t('Not included')}</dt>
        <dd className="md:col-span-3">{tour.excluded.join(', ') || none}</dd>
        <dt className="text-muted-foreground">{t('Refunds (days:percent)')}</dt>
        <dd className="md:col-span-3">{policyText(tour.cancellationPolicy) || none}</dd>
      </dl>
    </div>
  );
};

const DuplicateSheet = ({
  tour,
  open,
  onClose,
}: {
  tour: Tour;
  open: boolean;
  onClose: () => void;
}) => {
  const { t } = useTranslation('tms');
  const navigate = useNavigate();
  const after = useAfterChange([orpc.tours.key()], onClose);

  const duplicate = useMutation(
    orpc.tours.duplicate.mutationOptions({
      ...after,
      onSuccess: (copy) => {
        after.onSuccess();
        void navigate(`/tms/tours/${copy.id}`);
      },
    }),
  );

  return (
    <FormSheet open={open} onClose={onClose} title={t('Duplicate {{name}}', { name: tour.name })}>
      <SaveForm
        save={(form) =>
          duplicate.mutate({ id: tour.id, code: text(form, 'code'), name: text(form, 'name') })
        }
        error={duplicate.error}
        pending={duplicate.isPending}
        submit={t('Duplicate')}
      >
        <FormInput label={t('Code')} name="code" required defaultValue={`${tour.code}-COPY`} />
        <FormInput label={t('Name')} name="name" required defaultValue={tour.name} />
      </SaveForm>
    </FormSheet>
  );
};

const TourActions = ({ tour }: { tour: Tour }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const [sheet, setSheet] = useState<'edit' | 'duplicate' | null>(null);

  const setStatus = useMutation(
    orpc.tours.setStatus.mutationOptions(useAfterChange([orpc.tours.key()])),
  );

  const close = () => setSheet(null);

  return (
    <>
      {can('tms.tour.publish') && tour.status !== 'published' && (
        <Button
          disabled={setStatus.isPending}
          onClick={() => setStatus.mutate({ id: tour.id, status: 'published' })}
        >
          {t('Publish')}
        </Button>
      )}
      {can('tms.tour.publish') && tour.status === 'published' && (
        <Button
          variant="outline"
          onClick={() => setStatus.mutate({ id: tour.id, status: 'archived' })}
        >
          {t('Archive')}
        </Button>
      )}
      {can('tms.tour.manage') && (
        <>
          <Button variant="outline" onClick={() => setSheet('duplicate')}>
            {t('Duplicate')}
          </Button>
          <Button variant="outline" onClick={() => setSheet('edit')}>
            {t('Edit')}
          </Button>
          <TourSheet tour={tour} open={sheet === 'edit'} onClose={close} />
          <DuplicateSheet tour={tour} open={sheet === 'duplicate'} onClose={close} />
        </>
      )}
    </>
  );
};

/** One tour: its details, itinerary versions, prices and departures. */
export const TourPage = () => {
  const { t } = useTranslation('tms');
  const { id = '' } = useParams();
  const tour = useQuery(orpc.tours.get.queryOptions({ input: { id } }));

  return (
    <Page
      icon={IconMap2}
      crumbs={[{ label: t('Tours'), to: '/tms/tours' }, { label: tour.data?.name ?? '…' }]}
      actions={tour.data && <TourActions tour={tour.data} />}
    >
      <div className="flex flex-col gap-4 p-4">
        <ErrorText error={tour.error} />
        {tour.data && (
          <Tabs defaultValue="details">
            <Tabs.List variant="underline">
              <Tabs.Trigger value="details">{t('Details')}</Tabs.Trigger>
              <Tabs.Trigger value="itinerary">{t('Itinerary')}</Tabs.Trigger>
              <Tabs.Trigger value="prices">{t('Prices')}</Tabs.Trigger>
              <Tabs.Trigger value="departures">{t('Departures')}</Tabs.Trigger>
            </Tabs.List>
            <Tabs.Content value="details">
              <div className="pt-4">
                <Details tour={tour.data} />
              </div>
            </Tabs.Content>
            <Tabs.Content value="itinerary">
              <div className="pt-4">
                <Itinerary tour={tour.data} />
              </div>
            </Tabs.Content>
            <Tabs.Content value="prices">
              <div className="pt-4">
                <Prices tour={tour.data} />
              </div>
            </Tabs.Content>
            <Tabs.Content value="departures">
              <div className="pt-4">
                <TourDepartures tour={tour.data} />
              </div>
            </Tabs.Content>
          </Tabs>
        )}
      </div>
    </Page>
  );
};
