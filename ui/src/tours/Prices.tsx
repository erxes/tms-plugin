import { useMutation, useQuery } from '@tanstack/react-query';
import { IconPlus } from '@tabler/icons-react';
import { Button, PanelSection } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type Column, DataList } from '../components/DataList.tsx';
import { FormInput, FormSelect, SaveForm } from '../components/Forms.tsx';
import { ErrorText, Section } from '../components/Page.tsx';
import { channelOf, ChannelSelect, useChannelNames } from '../channels/ChannelSelect.tsx';
import { useAccess } from '../lib/access.tsx';
import type { Outputs, Tour } from '../lib/api.ts';
import { int, optional, text } from '../lib/form.ts';
import { day, label, money, toMinor } from '../lib/format.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { oneOf, PASSENGER_TYPES } from '../lib/options.ts';
import { orpc } from '../orpc.ts';

type Rule = Outputs['prices']['list'][number];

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
  manage: boolean,
  channels: Map<string, string>,
): Column<Rule>[] => [
  { header: 'Passenger', cell: (row) => label(row.passengerType) },
  { header: 'Price', cell: (row) => money(row.amount, currency) },
  {
    header: 'Single room',
    cell: (row) => (row.singleSupplement ? money(row.singleSupplement, currency) : ''),
  },
  { header: 'From group of', cell: (row) => row.minPassengers },
  { header: 'Valid', cell: validity },
  { header: 'Departure only', cell: (row) => (row.departureId ? '✓' : '') },
  {
    header: 'Channel only',
    cell: (row) => (row.channelId ? (channels.get(row.channelId) ?? '✓') : ''),
  },
  { header: 'Label', cell: (row) => row.label },
  ...(manage ? [{ header: 'Actions', cell: (row: Rule) => <RemoveRule rule={row} /> }] : []),
];

const NewRule = ({ tour, onDone }: { tour: Tour; onDone: () => void }) => {
  const { t } = useTranslation('tms');

  const create = useMutation(
    orpc.prices.create.mutationOptions(useAfterChange([orpc.prices.key()], onDone)),
  );

  const save = (form: FormData) =>
    create.mutate({
      tourId: tour.id,
      channelId: channelOf(form),
      passengerType: oneOf(PASSENGER_TYPES, text(form, 'passengerType')),
      amount: toMinor(text(form, 'amount'), tour.currency),
      singleSupplement: toMinor(text(form, 'singleSupplement'), tour.currency),
      minPassengers: int(form, 'minPassengers') || 1,
      validFrom: optional(form, 'validFrom'),
      validUntil: optional(form, 'validUntil'),
      label: text(form, 'label'),
    });

  return (
    <PanelSection title={t('New price')}>
      <SaveForm
        save={save}
        error={create.error}
        pending={create.isPending}
        submit={t('Add price')}
        onCancel={onDone}
      >
        <FormSelect
          label={t('Passenger')}
          name="passengerType"
          options={PASSENGER_TYPES}
          defaultValue="adult"
        />
        <FormInput
          label={t('Price ({{currency}})', { currency: tour.currency })}
          name="amount"
          type="number"
          step="any"
          min={0}
          required
        />
        <FormInput
          label={t('Single room extra')}
          name="singleSupplement"
          type="number"
          step="any"
          min={0}
        />
        <FormInput
          label={t('From group of')}
          name="minPassengers"
          type="number"
          min={1}
          defaultValue={1}
        />
        <FormInput label={t('Valid from')} name="validFrom" type="date" />
        <FormInput label={t('Valid until')} name="validUntil" type="date" />
        <FormInput label={t('Label')} name="label" />
        <ChannelSelect label={t('For channel')} none={t('Everyone')} />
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
  const channels = useChannelNames();
  const [adding, setAdding] = useState(false);

  if (adding) return <NewRule tour={tour} onDone={() => setAdding(false)} />;

  return (
    <Section
      title={t('Prices')}
      actions={
        manage && (
          <Button variant="outline" onClick={() => setAdding(true)}>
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
        columns={columnsOf(tour.currency, manage, channels)}
        empty={rules.isPending ? t('Loading…') : t('No prices yet')}
      />
    </Section>
  );
};
