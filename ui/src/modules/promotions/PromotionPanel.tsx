import { ChannelRow } from '@/channels/ChannelScope.tsx';
import {
  IconCalendar,
  IconCircleCheck,
  IconCoins,
  IconMap2,
  IconDiscount,
  IconPlayerPause,
  IconPlayerPlay,
  IconTag,
  IconTicket,
  IconUser,
  IconUsers,
} from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { type TRecordSlotProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { FormGroup } from '~/components/Forms.tsx';
import { RecordDetails } from '~/components/RecordDetails.tsx';
import { PromotionEdit } from './PromotionForm.tsx';
import { useCanEdit } from '~/lib/access.tsx';
import { PROMOTION } from '~/lib/records.ts';
import { useEditItem } from '~/lib/editRecord.ts';
import { MoreMenu } from '~/components/MoreMenu.tsx';
import { Field, Loaded, PanelTitle } from '~/components/Panel.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import type { Inputs, Outputs } from '~/lib/api.ts';
import { day, money } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';

export type Promotion = Outputs['promotions']['get'];

type Changes = Omit<Inputs['promotions']['update'], 'id'>;

/** `3 / 100`, or `3` with no limit. */
export const usesOf = (promotion: Promotion) =>
  promotion.usageLimit === null
    ? String(promotion.uses)
    : `${promotion.uses} / ${promotion.usageLimit}`;

const usePromotion = (id: string) => useQuery(orpc.promotions.get.queryOptions({ input: { id } }));

const useSave = (id: string) => {
  const update = useMutation(
    orpc.promotions.update.mutationOptions(useAfterChange([orpc.promotions.key()])),
  );

  return (changes: Changes) => update.mutate({ id, ...changes });
};

export const PromotionTitle = ({ contentId }: TRecordSlotProps) => (
  <PanelTitle
    query={usePromotion(contentId)}
    title={(promotion) => promotion.code}
    status={(promotion) => promotion.state}
  />
);

export const takesOff = (row: Promotion) =>
  row.percent === null ? money(row.amount ?? 0, row.currency ?? '') : `${row.percent}%`;

const PromotionBody = ({ promotion }: { promotion: Promotion }) => {
  const { t } = useTranslation('tms');
  const { tourId, currency } = promotion;

  const tour = useQuery({
    ...orpc.tours.get.queryOptions({ input: { id: tourId ?? '' } }),
    enabled: !!tourId,
  });

  const picked = tourId
    ? {
        id: tourId,
        name: tour.data
          ? `${tour.data.code} · ${tour.data.name}`
          : tour.isError
            ? tourId
            : t('Loading…'),
      }
    : undefined;

  return (
    <RecordDetails
      key={promotion.id}
      title={t('Basic information')}
      createdBy={promotion.createdBy}
      record={{ type: PROMOTION, id: promotion.id }}
      renderEdit={(done) => <PromotionEdit promotion={promotion} tour={picked} done={done} />}
    >
      <Field label="Code" icon={IconTicket}>
        {promotion.code}
      </Field>
      <ChannelRow channelId={promotion.channelId} />
      {promotion.name && (
        <Field label="Name" icon={IconTag}>
          {promotion.name}
        </Field>
      )}
      <Field label="Status" icon={IconCircleCheck}>
        <StatusBadge status={promotion.state} />
      </Field>
      <FormGroup title={t('Discount')}>
        <Field label="Takes off" icon={IconDiscount}>
          {takesOff(promotion)}
        </Field>
        {promotion.minSubtotal !== null && currency && (
          <Field label="Minimum booking" icon={IconCoins}>
            {money(promotion.minSubtotal, currency)}
          </Field>
        )}
        {currency && promotion.kind === 'percent' && (
          <Field label="Currency" icon={IconCoins}>
            {currency}
          </Field>
        )}
      </FormGroup>
      <FormGroup title={t('Dates, tours and usage limits')}>
        {promotion.validFrom && (
          <Field label="Valid from" icon={IconCalendar}>
            {day(promotion.validFrom)}
          </Field>
        )}
        {promotion.validUntil && (
          <Field label="Valid until" icon={IconCalendar}>
            {day(promotion.validUntil)}
          </Field>
        )}
        <Field label="Tour" icon={IconMap2}>
          {picked?.name ?? t('Every tour')}
        </Field>
        <Field label="Uses" icon={IconUsers}>
          {usesOf(promotion)}
        </Field>
        <Field label="Bookings per traveller" icon={IconUser}>
          {promotion.perCustomerLimit ?? t('No limit')}
        </Field>
      </FormGroup>
    </RecordDetails>
  );
};

export const PromotionDetail = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={usePromotion(contentId)}>
    {(promotion) => <PromotionBody promotion={promotion} />}
  </Loaded>
);

export const PromotionActions = ({ contentId }: TRecordSlotProps) => {
  const { t } = useTranslation('tms');
  const manage = useCanEdit('tms.price.manage');
  const promotion = usePromotion(contentId).data;
  const save = useSave(contentId);

  const edit = useEditItem(PROMOTION, contentId);

  return promotion ? (
    <MoreMenu
      items={[
        edit,
        {
          label: promotion.active ? t('Switch off') : t('Switch on'),
          icon: promotion.active ? IconPlayerPause : IconPlayerPlay,
          shown: manage,
          run: () => save({ active: !promotion.active }),
          destructive: promotion.active,
        },
      ]}
    />
  ) : null;
};
