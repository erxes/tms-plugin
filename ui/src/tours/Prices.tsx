import { useMutation, useQuery } from '@tanstack/react-query';
import { IconPlus } from '@tabler/icons-react';
import { Button, PanelSection } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RowButton } from '../components/Cells.tsx';
import { type Column, DataList } from '../components/DataList.tsx';
import { FormInput, FormSelect, SaveForm } from '../components/Forms.tsx';
import { ErrorText, Section } from '../components/Page.tsx';
import { channelOf, ChannelSelect, useChannelNames } from '../channels/ChannelSelect.tsx';
import { useAccess } from '../lib/access.tsx';
import type { Departure, Outputs, Tour } from '../lib/api.ts';
import { int, optional, text } from '../lib/form.ts';
import { day, label, money, toMajor, toMinor } from '../lib/format.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { oneOf, PASSENGER_TYPES } from '../lib/options.ts';
import { orpc } from '../orpc.ts';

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
    amount: toMinor(text(form, 'amount'), currency),
    singleSupplement: toMinor(text(form, 'singleSupplement'), currency),
    minPassengers: int(form, 'minPassengers') || 1,
    validFrom: optional(form, 'validFrom'),
    validUntil: optional(form, 'validUntil'),
    label: text(form, 'label'),
  };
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

  const major = (amount: number | undefined) =>
    amount === undefined ? undefined : toMajor(amount, tour.currency);

  return (
    <>
      <FormSelect
        label={t('Passenger')}
        name="passengerType"
        options={PASSENGER_TYPES}
        defaultValue={rule?.passengerType ?? 'adult'}
      />
      <FormInput
        label={t('Price ({{currency}})', { currency: tour.currency })}
        name="amount"
        type="number"
        step="any"
        min={0}
        required
        defaultValue={major(rule?.amount)}
      />
      <FormInput
        label={t('Single room extra')}
        name="singleSupplement"
        type="number"
        step="any"
        min={0}
        defaultValue={major(rule?.singleSupplement)}
      />
      <FormInput
        label={t('From group of')}
        name="minPassengers"
        type="number"
        min={1}
        defaultValue={rule?.minPassengers ?? 1}
      />
      <FormInput
        label={t('Valid from')}
        name="validFrom"
        type="date"
        defaultValue={rule?.validFrom ?? ''}
      />
      <FormInput
        label={t('Valid until')}
        name="validUntil"
        type="date"
        defaultValue={rule?.validUntil ?? ''}
      />
      <FormSelect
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
      <FormInput label={t('Label')} name="label" defaultValue={rule?.label} />
      <ChannelSelect label={t('For channel')} none={t('Everyone')} defaultValue={rule?.channelId} />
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
