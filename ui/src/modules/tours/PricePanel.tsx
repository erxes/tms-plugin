import {
  IconBed,
  IconCalendar,
  IconCoins,
  IconMap2,
  IconShare,
  IconTag,
  IconTrash,
  IconUsers,
} from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { PanelSection, type TRecordSlotProps, useConfirm, useRecordPanel } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import {
  EditChoice,
  Editable,
  EditDay,
  EditMoney,
  EditNumber,
  EditText,
} from '~/components/EditFields.tsx';
import { MoreMenu } from '~/components/MoreMenu.tsx';
import { Field, Loaded, PanelTitle, RecordLink } from '~/components/Panel.tsx';
import { DeparturePicker } from '~/components/RecordPickers.tsx';
import { channelIdOf, OFFICE, useChannelChoices } from '@/channels/ChannelSelect.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Inputs, Tour } from '~/lib/api.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { PASSENGER_TYPES } from '~/lib/options.ts';
import { PRICE, TOUR } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { departureOf, pricedFor, priceName, type Rule } from './price.ts';

type Changes = Omit<Inputs['prices']['update'], 'id'>;

const AFTER_PRICES = [orpc.prices.key(), orpc.tours.publishCheck.key()];

const usePrice = (id: string) => useQuery(orpc.prices.get.queryOptions({ input: { id } }));

/** The tour a price is of, whose currency and pricing mode it is shown in. */
const useTourOf = (tourId: string | undefined) =>
  useQuery({
    ...orpc.tours.get.queryOptions({ input: { id: tourId ?? '' } }),
    enabled: tourId !== undefined,
  });

const useSave = (id: string) => {
  const update = useMutation(orpc.prices.update.mutationOptions(useAfterChange(AFTER_PRICES)));

  return (changes: Changes) => update.mutate({ id, ...changes });
};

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

/** What the price is for and what it costs. */
const AmountRows = ({ tour, rule }: { tour: Tour; rule: Rule }) => {
  const save = useSave(rule.id);
  const scope = `${PRICE}.${rule.id}`;
  const perGroup = tour.pricingMode === 'per_group';

  return (
    <>
      {perGroup ? (
        <Field label="Passenger" icon={IconUsers}>
          {pricedFor(tour, rule)}
        </Field>
      ) : (
        <EditChoice
          label="Passenger"
          icon={IconUsers}
          scope={`${scope}.passengerType`}
          value={rule.passengerType}
          options={PASSENGER_TYPES}
          onSave={(passengerType) => save({ passengerType })}
        />
      )}
      <EditMoney
        label={perGroup ? 'Group price' : 'Price'}
        icon={IconCoins}
        scope={`${scope}.amount`}
        value={rule.amount}
        currency={tour.currency}
        onSave={(amount) => save({ amount })}
      />
      <EditMoney
        label="Single room"
        icon={IconBed}
        scope={`${scope}.singleSupplement`}
        value={rule.singleSupplement}
        currency={tour.currency}
        onSave={(singleSupplement) => save({ singleSupplement })}
      />
      <EditText
        label="Label"
        icon={IconTag}
        scope={`${scope}.label`}
        value={rule.label}
        onSave={(label) => save({ label })}
      />
    </>
  );
};

/** What limits the price: a departure, start dates, a group size or a channel. */
const LimitRows = ({ rule }: { rule: Rule }) => {
  const { t } = useTranslation('tms');
  const save = useSave(rule.id);
  const scope = `${PRICE}.${rule.id}`;
  const channels = useChannelChoices({ none: t('Every channel'), chosen: rule.channelId });

  return (
    <>
      <DeparturePicker
        key={rule.departureId ?? 'every'}
        name="departureId"
        label={t('Departure only')}
        filter={{ tourId: rule.tourId }}
        none={{ value: '', label: t('Every departure') }}
        defaultValue={rule.departureId ? { id: rule.departureId, name: departureOf(rule) } : null}
        onChange={(picked) => save({ departureId: picked?.id ?? null })}
      />
      <EditDay
        label="Starts from"
        icon={IconCalendar}
        scope={`${scope}.validFrom`}
        value={rule.validFrom}
        onSave={(validFrom) => save({ validFrom })}
      />
      <EditDay
        label="Starts until"
        icon={IconCalendar}
        scope={`${scope}.validUntil`}
        value={rule.validUntil}
        onSave={(validUntil) => save({ validUntil })}
      />
      <EditNumber
        label="Group of"
        icon={IconUsers}
        scope={`${scope}.minPassengers`}
        value={rule.minPassengers}
        onSave={(minPassengers) => save({ minPassengers: Math.max(1, minPassengers) })}
      />
      <EditChoice
        label="Channel only"
        icon={IconShare}
        scope={`${scope}.channelId`}
        value={rule.channelId ?? OFFICE}
        {...channels}
        onSave={(channel) => save({ channelId: channelIdOf(channel) })}
      />
    </>
  );
};

const PriceBody = ({ tour, rule }: { tour: Tour; rule: Rule }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();

  return (
    <PanelSection title={t('Price')}>
      <Field label="Tour" icon={IconMap2}>
        <RecordLink contentType={TOUR} contentId={tour.id}>
          {tour.name}
        </RecordLink>
      </Field>
      <Editable editable={can('tms.price.manage')}>
        <AmountRows tour={tour} rule={rule} />
        <LimitRows rule={rule} />
      </Editable>
    </PanelSection>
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
  const panel = useRecordPanel();
  const manage = useAccess().can('tms.price.manage');

  const remove = useMutation(
    orpc.prices.remove.mutationOptions(
      useAfterChange(
        AFTER_PRICES,
        () => panel?.dismiss(),
        orpc.prices.get.queryKey({ input: { id: rule.id } }),
      ),
    ),
  );

  const ask = () =>
    void confirm({
      message: t('Remove this price?'),
      options: { okLabel: t('Remove'), variants: { ok: 'destructive' } },
    }).then(() => remove.mutate({ id: rule.id }));

  return (
    <MoreMenu
      items={[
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
