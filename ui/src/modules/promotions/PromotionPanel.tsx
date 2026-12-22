import { EditChannel } from '@/channels/ChannelScope.tsx';
import {
  IconCalendar,
  IconCircleCheck,
  IconCoins,
  IconPercentage,
  IconPlayerPause,
  IconPlayerPlay,
  IconTag,
  IconTicket,
  IconUser,
  IconUsers,
} from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { fromAmountInput, PanelSection, type TRecordSlotProps, toAmountInput } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { EditChoice, Editable, EditDay, EditNumber, EditText } from '~/components/EditFields.tsx';
import { MoreMenu } from '~/components/MoreMenu.tsx';
import { Field, Loaded, MemberRow, PanelTitle } from '~/components/Panel.tsx';
import { TourPicker } from '~/components/RecordPickers.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Inputs, Outputs } from '~/lib/api.ts';
import { CURRENCY_CODES, money } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { PROMOTION } from '~/lib/records.ts';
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

/** A limit or minimum of 0 is none. */
const orNone = (value: number) => (value > 0 ? value : null);

export const PromotionTitle = ({ contentId }: TRecordSlotProps) => (
  <PanelTitle
    query={usePromotion(contentId)}
    title={(promotion) => promotion.code}
    status={(promotion) => promotion.state}
  />
);

/** The code, its name and what it takes off. */
const DiscountRows = ({ promotion, currency }: { promotion: Promotion; currency: string }) => {
  const save = useSave(promotion.id);
  const scope = `${PROMOTION}.${promotion.id}`;

  const inMajor = (amount: number | null) =>
    amount === null ? null : Number(toAmountInput(amount, currency));

  return (
    <>
      {promotion.uses ? (
        <Field label="Code" icon={IconTicket}>
          {promotion.code}
        </Field>
      ) : (
        <EditText
          label="Code"
          icon={IconTicket}
          scope={`${scope}.code`}
          value={promotion.code}
          onSave={(code) => save({ code })}
        />
      )}
      <EditText
        label="Name"
        icon={IconTag}
        scope={`${scope}.name`}
        value={promotion.name}
        onSave={(name) => save({ name })}
      />
      <EditNumber
        label="Percent off"
        icon={IconPercentage}
        scope={`${scope}.percent`}
        value={promotion.percent}
        format={(percent) => `${percent}%`}
        onSave={(percent) => save({ kind: 'percent', percent })}
      />
      <EditNumber
        label="Amount off"
        icon={IconCoins}
        scope={`${scope}.amount`}
        value={inMajor(promotion.amount)}
        format={() => money(promotion.amount ?? 0, currency)}
        onSave={(amount) =>
          save({ kind: 'amount', amount: fromAmountInput(String(amount), currency), currency })
        }
      />
      <EditChoice
        label="Currency"
        icon={IconCoins}
        scope={`${scope}.currency`}
        value={promotion.currency}
        options={CURRENCY_CODES}
        onSave={(next) => save({ currency: next })}
      />
      <EditNumber
        label="Minimum booking"
        icon={IconCoins}
        scope={`${scope}.minSubtotal`}
        value={inMajor(promotion.minSubtotal)}
        format={() => money(promotion.minSubtotal ?? 0, currency)}
        onSave={(minimum) =>
          save({ minSubtotal: orNone(fromAmountInput(String(minimum), currency)), currency })
        }
      />
    </>
  );
};

/** When, for which tour and how often the code may be used. */
const LimitRows = ({ promotion }: { promotion: Promotion }) => {
  const { t } = useTranslation('tms');
  const save = useSave(promotion.id);
  const scope = `${PROMOTION}.${promotion.id}`;

  const tour = useQuery({
    ...orpc.tours.get.queryOptions({ input: { id: promotion.tourId ?? '' } }),
    enabled: Boolean(promotion.tourId),
  }).data;

  return (
    <>
      <EditDay
        label="Valid from"
        icon={IconCalendar}
        scope={`${scope}.validFrom`}
        value={promotion.validFrom}
        onSave={(validFrom) => save({ validFrom })}
      />
      <EditDay
        label="Valid until"
        icon={IconCalendar}
        scope={`${scope}.validUntil`}
        value={promotion.validUntil}
        onSave={(validUntil) => save({ validUntil })}
      />
      <TourPicker
        key={tour?.id ?? 'none'}
        name="tourId"
        defaultValue={tour ? { id: tour.id, name: `${tour.code} · ${tour.name}` } : null}
        none={{ value: '', label: t('Every tour') }}
        onChange={(picked) => save({ tourId: picked?.id ?? null })}
      />
      <EditNumber
        label="Bookings in all"
        icon={IconUsers}
        scope={`${scope}.usageLimit`}
        value={promotion.usageLimit}
        onSave={(limit) => save({ usageLimit: orNone(limit) })}
      />
      <EditNumber
        label="Bookings per traveller"
        icon={IconUser}
        scope={`${scope}.perCustomerLimit`}
        value={promotion.perCustomerLimit}
        onSave={(limit) => save({ perCustomerLimit: orNone(limit) })}
      />
    </>
  );
};

const PromotionBody = ({ promotion }: { promotion: Promotion }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const save = useSave(promotion.id);
  const settings = useQuery(orpc.settings.get.queryOptions());
  const currency = promotion.currency ?? settings.data?.defaultCurrency ?? 'MNT';

  return (
    <PanelSection title={t('Promo code')}>
      <Field label="Status" icon={IconCircleCheck}>
        <StatusBadge status={promotion.state} />
      </Field>
      <Field label="Uses" icon={IconUsers}>
        {usesOf(promotion)}
      </Field>
      <Editable editable={can('tms.price.manage')}>
        <EditChannel
          scope={`${PROMOTION}.${promotion.id}`}
          channelId={promotion.channelId}
          onSave={(channelId) => save({ channelId })}
        />
        <DiscountRows promotion={promotion} currency={currency} />
        <LimitRows promotion={promotion} />
      </Editable>
      <MemberRow label="Created by" memberId={promotion.createdBy} />
    </PanelSection>
  );
};

export const PromotionDetail = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={usePromotion(contentId)}>
    {(promotion) => <PromotionBody promotion={promotion} />}
  </Loaded>
);

export const PromotionActions = ({ contentId }: TRecordSlotProps) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const promotion = usePromotion(contentId).data;
  const save = useSave(contentId);

  return promotion ? (
    <MoreMenu
      items={[
        {
          label: promotion.active ? t('Switch off') : t('Switch on'),
          icon: promotion.active ? IconPlayerPause : IconPlayerPlay,
          shown: can('tms.price.manage'),
          run: () => save({ active: !promotion.active }),
          destructive: promotion.active,
        },
      ]}
    />
  ) : null;
};
