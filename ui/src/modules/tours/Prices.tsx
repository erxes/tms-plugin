import { useMutation, useQuery } from '@tanstack/react-query';
import {
  IconBed,
  IconCalendar,
  IconCalendarEvent,
  IconCoins,
  IconPlus,
  IconTag,
  IconUsers,
} from '@tabler/icons-react';
import { Button, PanelSection, fromAmountInput, toAmountInput } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RowButton } from '~/components/Cells.tsx';
import { type Column, DataList } from '~/components/DataList.tsx';
import { FormGroup, FormInput, FormSelect, SaveForm } from '~/components/Forms.tsx';
import { FormDate } from '~/components/DateFields.tsx';
import { ErrorText, Section } from '~/components/Page.tsx';
import { channelOf, ChannelSelect, useChannelNames } from '@/channels/ChannelSelect.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Departure, Outputs, Tour } from '~/lib/api.ts';
import { int, optional, text } from '~/lib/form.ts';
import { day, label, money } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { oneOf, PASSENGER_TYPES, withSaved } from '~/lib/options.ts';
import { orpc } from '~/orpc.ts';

type Rule = Outputs['prices']['list'][number];

const EVERY_DEPARTURE = 'all';

const validity = (rule: Rule) =>
  rule.validFrom || rule.validUntil
    ? `${rule.validFrom ? day(rule.validFrom) : '…'} – ${rule.validUntil ? day(rule.validUntil) : '…'}`
    : '';

const RemoveRule = ({ rule }: { rule: Rule }) => {
  const { t } = useTranslation('tms');

  const remove = useMutation(
    orpc.prices.remove.mutationOptions(useAfterChange([orpc.prices.key()])),
  );

  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={remove.isPending}
      onClick={() => remove.mutate({ id: rule.id })}
    >
      {t('Remove')}
    </Button>
  );
};

const columnsOf = (
  currency: string,
  channels: Map<string, string>,
  departures: Map<string, string>,
  edit?: (rule: Rule) => void,
): Column<Rule>[] => [
  {
    header: 'Passenger',
    cell: (row) =>
      edit ? (
        <RowButton onClick={() => edit(row)}>{label(row.passengerType)}</RowButton>
      ) : (
        label(row.passengerType)
      ),
  },
  { header: 'Price', cell: (row) => money(row.amount, currency) },
  {
    header: 'Single room',
    cell: (row) => (row.singleSupplement ? money(row.singleSupplement, currency) : ''),
  },
  { header: 'From group of', cell: (row) => row.minPassengers },
  { header: 'Valid', cell: validity },
  {
    header: 'Departure only',
    cell: (row) => (row.departureId ? (departures.get(row.departureId) ?? '✓') : ''),
  },
  {
    header: 'Channel only',
    cell: (row) => (row.channelId ? (channels.get(row.channelId) ?? '✓') : ''),
  },
  { header: 'Label', cell: (row) => row.label },
  ...(edit ? [{ header: 'Actions', cell: (row: Rule) => <RemoveRule rule={row} /> }] : []),
];

const fieldsOf = (form: FormData, currency: string) => {
  const departureId = text(form, 'departureId');

  return {
    departureId: departureId === EVERY_DEPARTURE ? null : departureId || null,
    channelId: channelOf(form),
    passengerType: oneOf(PASSENGER_TYPES, text(form, 'passengerType')),
    amount: fromAmountInput(text(form, 'amount'), currency),
    singleSupplement: fromAmountInput(text(form, 'singleSupplement') || '0', currency),
    minPassengers: int(form, 'minPassengers') || 1,
    validFrom: optional(form, 'validFrom'),
    validUntil: optional(form, 'validUntil'),
    label: text(form, 'label'),
  };
};

const limitedBy = (rule?: Rule) =>
  Boolean(
    rule &&
    (rule.departureId ||
      rule.channelId ||
      rule.validFrom ||
      rule.validUntil ||
      rule.minPassengers > 1),
  );

const RuleLimits = ({ departures: listed, rule }: { departures: Departure[]; rule?: Rule }) => {
  const { t } = useTranslation('tms');

  const saved = useQuery({
    ...orpc.departures.get.queryOptions({ input: { id: rule?.departureId ?? '' } }),
    enabled: Boolean(rule?.departureId),
  });

  const departures = withSaved(listed, [saved.data]);

  return (
    <FormGroup title={t('Only for')}>
      <FormSelect
        icon={IconCalendarEvent}
        label={t('Departure')}
        name="departureId"
        options={[EVERY_DEPARTURE, ...departures.map((departure) => departure.id)]}
        names={{
          [EVERY_DEPARTURE]: t('Every departure'),
          ...Object.fromEntries(
            departures.map((departure) => [
              departure.id,
              `${departure.code} · ${day(departure.startDate)}`,
            ]),
          ),
        }}
        defaultValue={rule?.departureId ?? EVERY_DEPARTURE}
      />
      <FormDate
        icon={IconCalendar}
        label={t('Starts from')}
        name="validFrom"
        defaultValue={rule?.validFrom ?? ''}
      />
      <FormDate
        icon={IconCalendar}
        label={t('Starts until')}
        name="validUntil"
        defaultValue={rule?.validUntil ?? ''}
      />
      <FormInput
        icon={IconUsers}
        label={t('Group of')}
        name="minPassengers"
        type="number"
        min={1}
        hint={t('Applies from this many passengers.')}
        defaultValue={rule && rule.minPassengers > 1 ? rule.minPassengers : ''}
      />
      <ChannelSelect
        label={t('Channel')}
        none={t('Every channel')}
        defaultValue={rule?.channelId}
      />
    </FormGroup>
  );
};

const RuleFields = ({
  tour,
  departures,
  rule,
}: {
  tour: Tour;
  departures: Departure[];
  rule?: Rule;
}) => {
  const { t } = useTranslation('tms');
  const [limited, setLimited] = useState(() => limitedBy(rule));

  const major = (amount: number | undefined) =>
    amount === undefined ? undefined : toAmountInput(amount, tour.currency);

  return (
    <>
      <FormSelect
        icon={IconUsers}
        label={t('Passenger')}
        name="passengerType"
        options={PASSENGER_TYPES}
        defaultValue={rule?.passengerType ?? 'adult'}
      />
      <FormInput
        icon={IconCoins}
        label={t('Price')}
        name="amount"
        type="number"
        step="any"
        min={0}
        required
        placeholder={tour.currency}
        defaultValue={major(rule?.amount)}
      />
      <FormInput
        icon={IconBed}
        label={t('Single room')}
        name="singleSupplement"
        type="number"
        step="any"
        min={0}
        hint={t('Extra per passenger in a room alone.')}
        placeholder={tour.currency}
        defaultValue={rule?.singleSupplement ? major(rule.singleSupplement) : ''}
      />
      <FormInput icon={IconTag} label={t('Label')} name="label" defaultValue={rule?.label} />
      {limited ? (
        <RuleLimits departures={departures} rule={rule} />
      ) : (
        <div>
          <Button type="button" size="sm" variant="ghost" onClick={() => setLimited(true)}>
            <IconPlus />
            {t('Limit to dates, a departure, a group size or a channel')}
          </Button>
        </div>
      )}
    </>
  );
};

const RuleForm = ({
  tour,
  departures,
  rule,
  onDone,
}: {
  tour: Tour;
  departures: Departure[];
  rule?: Rule;
  onDone: () => void;
}) => {
  const { t } = useTranslation('tms');
  const after = useAfterChange([orpc.prices.key()], onDone);
  const create = useMutation(orpc.prices.create.mutationOptions(after));
  const update = useMutation(orpc.prices.update.mutationOptions(after));
  const saving = rule ? update : create;

  const save = (form: FormData) => {
    const fields = fieldsOf(form, tour.currency);

    if (rule) update.mutate({ id: rule.id, ...fields });
    else create.mutate({ tourId: tour.id, ...fields });
  };

  return (
    <PanelSection title={rule ? t('Edit price') : t('New price')}>
      <SaveForm
        save={save}
        error={saving.error}
        pending={saving.isPending}
        submit={rule ? t('Save price') : t('Add price')}
        onCancel={onDone}
      >
        <RuleFields tour={tour} departures={departures} rule={rule} />
      </SaveForm>
    </PanelSection>
  );
};

/**
 * Price rules. A channel's own rule wins, then a departure's, then a dated
 * (seasonal) one, then the rule for the largest group size the booking reaches.
 */
export const Prices = ({ tour }: { tour: Tour }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const manage = can('tms.price.manage');
  const rules = useQuery(orpc.prices.list.queryOptions({ input: { tourId: tour.id } }));

  const departures = useQuery(
    orpc.departures.list.queryOptions({ input: { tourId: tour.id, limit: 200 } }),
  );

  const channels = useChannelNames();
  const [editing, setEditing] = useState<Rule | 'new' | null>(null);
  const rows = departures.data?.items ?? [];

  if (editing) {
    return (
      <RuleForm
        tour={tour}
        departures={rows}
        rule={editing === 'new' ? undefined : editing}
        onDone={() => setEditing(null)}
      />
    );
  }

  const codes = new Map(rows.map((row) => [row.id, row.code]));

  return (
    <Section
      title={t('Prices')}
      actions={
        manage && (
          <Button variant="outline" onClick={() => setEditing('new')}>
            <IconPlus />
            {t('New price')}
          </Button>
        )
      }
    >
      <ErrorText error={rules.error} />
      <DataList
        rows={rules.data ?? []}
        rowKey={(row) => row.id}
        columns={columnsOf(tour.currency, channels, codes, manage ? setEditing : undefined)}
        empty={rules.isPending ? t('Loading…') : t('No prices yet')}
      />
    </Section>
  );
};
