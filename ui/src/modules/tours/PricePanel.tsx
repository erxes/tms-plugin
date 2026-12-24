import {
  IconBed,
  IconCalendar,
  IconCoins,
  IconMap2,
  IconTag,
  IconTrash,
  IconUsers,
} from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { type TRecordSlotProps, useConfirm } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { RecordDetails, useDismissRecord } from '~/components/RecordDetails.tsx';
import { FormGroup } from '~/components/Forms.tsx';
import { PriceEdit } from './PriceForm.tsx';
import { useCanEdit } from '~/lib/access.tsx';
import { useEditItem } from '~/lib/editRecord.ts';
import { MoreMenu } from '~/components/MoreMenu.tsx';
import { Field, Loaded, PanelTitle, RecordLink } from '~/components/Panel.tsx';
import { day, money } from '~/lib/format.ts';
import { ChannelRow } from '@/channels/ChannelScope.tsx';
import type { Tour } from '~/lib/api.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { PRICE, TOUR } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { hasLimits, departureOf, pricedFor, priceName, type Rule } from './price.ts';

const AFTER_PRICES = [orpc.prices.key(), orpc.tours.publishCheck.key()];

const usePrice = (id: string) => useQuery(orpc.prices.get.queryOptions({ input: { id } }));

/** The tour a price is of, whose currency and pricing mode it is shown in. */
const useTourOf = (tourId: string | undefined) =>
  useQuery({
    ...orpc.tours.get.queryOptions({ input: { id: tourId ?? '' } }),
    enabled: tourId !== undefined,
  });

export const PriceTitle = ({ contentId }: TRecordSlotProps) => {
  const rule = usePrice(contentId);
  const tour = useTourOf(rule.data?.tourId);
  const { data } = rule;

  // The price names its passenger and amount in the tour's terms, so it waits for the tour.
  return data ? (
    <PanelTitle query={tour} title={(priced) => priceName(priced, data)} />
  ) : (
    <PanelTitle query={rule} title={() => ''} />
  );
};

const PriceBody = ({ tour, rule }: { tour: Tour; rule: Rule }) => {
  const { t } = useTranslation('tms');

  return (
    <RecordDetails
      key={rule.id}
      title={t('Pricing')}
      record={{ type: PRICE, id: rule.id }}
      renderEdit={(done) => <PriceEdit tour={tour} rule={rule} done={done} />}
    >
      <Field label="Tour" icon={IconMap2}>
        <RecordLink contentType={TOUR} contentId={tour.id}>
          {tour.name}
        </RecordLink>
      </Field>
      <Field label="Passenger" icon={IconUsers}>
        {pricedFor(tour, rule)}
      </Field>
      <Field label={tour.pricingMode === 'per_group' ? 'Group price' : 'Price'} icon={IconCoins}>
        {money(rule.amount, tour.currency)}
      </Field>
      {rule.singleSupplement > 0 && (
        <Field label="Single room" icon={IconBed}>
          {money(rule.singleSupplement, tour.currency)}
        </Field>
      )}
      {rule.label && (
        <Field label="Label" icon={IconTag}>
          {rule.label}
        </Field>
      )}
      {hasLimits(rule) && (
        <FormGroup title={t('Limit by date, departure, group or channel')}>
          {rule.departureId && (
            <Field label="Departure only" icon={IconCalendar}>
              {departureOf(rule)}
            </Field>
          )}
          {rule.validFrom && (
            <Field label="Starts from" icon={IconCalendar}>
              {day(rule.validFrom)}
            </Field>
          )}
          {rule.validUntil && (
            <Field label="Starts until" icon={IconCalendar}>
              {day(rule.validUntil)}
            </Field>
          )}
          {rule.minPassengers > 1 && (
            <Field label="Group of" icon={IconUsers}>
              {rule.minPassengers}
            </Field>
          )}
          <ChannelRow channelId={rule.channelId} />
        </FormGroup>
      )}
    </RecordDetails>
  );
};

const PriceOfTour = ({ rule }: { rule: Rule }) => (
  <Loaded query={useTourOf(rule.tourId)}>{(tour) => <PriceBody tour={tour} rule={rule} />}</Loaded>
);

export const PriceDetail = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={usePrice(contentId)}>{(rule) => <PriceOfTour rule={rule} />}</Loaded>
);

const Menu = ({ rule }: { rule: Rule }) => {
  const { t } = useTranslation('tms');
  const { confirm } = useConfirm();
  const dismiss = useDismissRecord(TOUR);
  const manage = useCanEdit('tms.price.manage');

  const remove = useMutation(
    orpc.prices.remove.mutationOptions(
      useAfterChange(AFTER_PRICES, dismiss, orpc.prices.get.queryKey({ input: { id: rule.id } })),
    ),
  );

  const ask = () =>
    void confirm({
      message: t('Remove this price?'),
      options: { okLabel: t('Remove'), variants: { ok: 'destructive' } },
    }).then(() => remove.mutate({ id: rule.id }));

  const edit = useEditItem(PRICE, rule.id);

  return (
    <MoreMenu
      items={[
        edit,
        {
          label: t('Remove'),
          icon: IconTrash,
          shown: manage,
          run: ask,
          destructive: true,
        },
      ]}
    />
  );
};

export const PriceActions = ({ contentId }: TRecordSlotProps) => {
  const rule = usePrice(contentId).data;

  return rule ? <Menu rule={rule} /> : null;
};
