import {
  IconArrowsExchange,
  IconCategory,
  IconCoins,
  IconNotes,
  IconTool,
  IconUsers,
} from '@tabler/icons-react';
import { fromAmountInput, toAmountInput } from 'erxes-ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CurrencySelect } from '~/components/CurrencySelect.tsx';
import { FormInput, FormSelect } from '~/components/Forms.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import { SupplierPicker } from '~/components/RecordPickers.tsx';
import type { Departure, Outputs } from '~/lib/api.ts';
import { text } from '~/lib/form.ts';
import { label, money } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { COST_CATEGORIES, oneOf } from '~/lib/options.ts';
import { orpc } from '~/orpc.ts';

export type Cost = Outputs['costs']['list'][number];

const number = (form: FormData, name: string) => Number(text(form, name) || 0);

export const costKeys = [orpc.costs.key(), orpc.reports.key()];

const rateInput = (form: FormData, from: string, to: string) => ({
  exchangeRate: text(form, 'exchangeRate') ? number(form, 'exchangeRate') : undefined,
  rateFromCurrency: from,
  rateToCurrency: to,
});

const RateField = ({ from, to, rate }: { from: string; to: string; rate?: number | null }) => {
  const { t } = useTranslation('tms');

  return from === to ? null : (
    <FormInput
      key={from}
      icon={IconArrowsExchange}
      label={t('Rate ({{to}} per 1 {{from}})', { to, from })}
      name="exchangeRate"
      type="number"
      step="any"
      min={0.00000001}
      max={1_000_000}
      defaultValue={rate ?? undefined}
      required
    />
  );
};

export const ServicePicker = ({
  onPick,
}: {
  onPick: (service: Outputs['suppliers']['get']['services'][number] | undefined) => void;
}) => {
  const { t } = useTranslation('tms');
  const [supplierId, setSupplierId] = useState('');

  const supplier = useQuery({
    ...orpc.suppliers.get.queryOptions({ input: { id: supplierId } }),
    enabled: Boolean(supplierId),
  });

  const services = supplier.data?.services.filter((service) => service.active) ?? [];

  return (
    <>
      <SupplierPicker
        name="supplierId"
        onChange={(picked) => {
          // Another supplier's services: the one picked before no longer applies.
          setSupplierId(picked?.id ?? '');
          onPick(undefined);
        }}
      />
      {services.length > 0 && (
        <FormSelect
          icon={IconTool}
          key={supplierId}
          label={t('Service')}
          name="serviceId"
          options={services.map((service) => service.id)}
          names={Object.fromEntries(
            services.map((service) => [
              service.id,
              [
                service.name,
                service.unitCost === null ? null : money(service.unitCost, service.currency),
                label(service.unit),
              ]
                .filter(Boolean)
                .join(' · '),
            ]),
          )}
          onChange={(id) => onPick(services.find((service) => service.id === id))}
        />
      )}
    </>
  );
};

const plannedOf = (form: FormData, tourCurrency: string) => {
  const lineCurrency = text(form, 'currency').toUpperCase();

  return {
    category: oneOf(COST_CATEGORIES, text(form, 'category')),
    description: text(form, 'description'),
    quantity: number(form, 'quantity'),
    unitCost: text(form, 'unitCost')
      ? fromAmountInput(text(form, 'unitCost'), lineCurrency)
      : undefined,
    currency: lineCurrency,
    ...rateInput(form, lineCurrency, tourCurrency),
  };
};

export type SupplierService = Outputs['suppliers']['get']['services'][number];

const PlannedFields = ({
  service,
  cost,
  currency,
}: {
  service?: SupplierService;
  cost?: Cost;
  currency: string;
}) => {
  const { t } = useTranslation('tms');
  const fallback = cost?.currency ?? service?.currency ?? currency;
  const [lineCurrency, setLineCurrency] = useState(fallback);
  const unitCost = cost?.plannedUnitCost ?? service?.unitCost;

  return (
    <>
      <FormInput
        icon={IconNotes}
        label={t('Description')}
        name="description"
        defaultValue={cost?.description ?? service?.name}
      />
      <FormSelect
        icon={IconCategory}
        label={t('Category')}
        name="category"
        options={COST_CATEGORIES}
        defaultValue={cost?.category ?? service?.category ?? 'other'}
      />
      <FormInput
        icon={IconUsers}
        label={t('Quantity')}
        name="quantity"
        type="number"
        step="any"
        min={0}
        required
        defaultValue={cost?.plannedQuantity ?? 1}
      />
      <FormInput
        key={lineCurrency}
        icon={IconCoins}
        label={t('Unit cost')}
        name="unitCost"
        type="number"
        step="any"
        min={0}
        placeholder={service && service.unitCost === null ? t('Supplier rate') : undefined}
        defaultValue={
          lineCurrency === fallback && unitCost != null ? toAmountInput(unitCost, lineCurrency) : ''
        }
      />
      <CurrencySelect required defaultValue={fallback} onChange={setLineCurrency} />
      <RateField
        from={lineCurrency}
        to={currency}
        rate={
          cost?.plannedRateVerified && lineCurrency === fallback ? cost.exchangeRate : undefined
        }
      />
    </>
  );
};

/** A planned line: from a supplier's service (its rate and currency), or typed in. */
export const PlanCost = ({
  departure,
  currency,
  onDone,
}: {
  departure: Departure;
  currency: string;
  onDone: () => void;
}) => {
  const { t } = useTranslation('tms');
  const [service, setService] = useState<SupplierService>();

  const add = useMutation(orpc.costs.addPlanned.mutationOptions(useAfterChange(costKeys, onDone)));

  return (
    <SaveForm
      save={(form) =>
        add.mutate({
          departureId: departure.id,
          serviceId: text(form, 'serviceId') || null,
          supplierId: text(form, 'supplierId') || null,
          ...plannedOf(form, currency),
        })
      }
      error={add.error}
      pending={add.isPending}
      submit={t('Add planned cost')}
      onCancel={onDone}
    >
      <ServicePicker onPick={setService} />
      <PlannedFields key={service?.id ?? 'typed'} service={service} currency={currency} />
    </SaveForm>
  );
};

export const EditPlanned = ({ cost, onDone }: { cost: Cost; onDone: () => void }) => {
  const tms = useMutation(
    orpc.costs.updatePlanned.mutationOptions(useAfterChange(costKeys, onDone)),
  );

  return (
    <SaveForm
      save={(form) => {
        const { quantity, unitCost, ...fields } = plannedOf(form, cost.tourCurrency);

        tms.mutate({
          ...fields,
          id: cost.id,
          plannedQuantity: quantity,
          plannedUnitCost: unitCost,
        });
      }}
      error={tms.error}
      pending={tms.isPending}
      onCancel={onDone}
    >
      <PlannedFields currency={cost.tourCurrency} cost={cost} />
    </SaveForm>
  );
};

/** What a planned line really cost. */
export const RecordActual = ({ cost, onDone }: { cost: Cost; onDone: () => void }) => {
  const { t } = useTranslation('tms');

  const record = useMutation(
    orpc.costs.recordActual.mutationOptions(useAfterChange(costKeys, onDone)),
  );

  return (
    <SaveForm
      save={(form) =>
        record.mutate({
          id: cost.id,
          actualQuantity: number(form, 'actualQuantity'),
          actualUnitCost: fromAmountInput(text(form, 'actualUnitCost'), cost.currency),
          ...rateInput(form, cost.currency, cost.tourCurrency),
        })
      }
      error={record.error}
      pending={record.isPending}
      submit={t('Record actual cost')}
      onCancel={onDone}
    >
      <FormInput
        icon={IconUsers}
        label={t('Quantity')}
        name="actualQuantity"
        type="number"
        step="any"
        min={0}
        required
        defaultValue={cost.actualQuantity ?? cost.plannedQuantity}
      />
      <FormInput
        icon={IconCoins}
        label={t('Unit cost')}
        placeholder={cost.currency}
        name="actualUnitCost"
        type="number"
        step="any"
        min={0}
        required
        defaultValue={toAmountInput(cost.actualUnitCost ?? cost.plannedUnitCost, cost.currency)}
      />
      <RateField from={cost.currency} to={cost.tourCurrency} rate={cost.actualExchangeRate} />
    </SaveForm>
  );
};
