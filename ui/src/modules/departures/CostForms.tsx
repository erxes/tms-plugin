import {
  IconArrowsExchange,
  IconBuildingStore,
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
import { CurrencyInput } from '~/components/CurrencyInput.tsx';
import { FormInput, FormSelect, SaveForm } from '~/components/Forms.tsx';
import type { Departure, Outputs } from '~/lib/api.ts';
import { text } from '~/lib/form.ts';
import { label, money } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { COST_CATEGORIES, oneOf } from '~/lib/options.ts';
import { orpc } from '~/orpc.ts';

export type Cost = Outputs['costs']['list'][number];

const number = (form: FormData, name: string) => Number(text(form, name) || 0);

const ServicePicker = ({
  onPick,
}: {
  onPick: (service: Outputs['suppliers']['get']['services'][number] | undefined) => void;
}) => {
  const { t } = useTranslation('tms');
  const [supplierId, setSupplierId] = useState('');
  const suppliers = useQuery(orpc.suppliers.list.queryOptions({ input: { status: 'approved' } }));

  const supplier = useQuery({
    ...orpc.suppliers.get.queryOptions({ input: { id: supplierId } }),
    enabled: Boolean(supplierId),
  });

  const services = supplier.data?.services.filter((service) => service.active) ?? [];

  return (
    <>
      <FormSelect
        icon={IconBuildingStore}
        label={t('Supplier')}
        name="supplierId"
        options={(suppliers.data?.items ?? []).map((row) => row.id)}
        names={Object.fromEntries((suppliers.data?.items ?? []).map((row) => [row.id, row.name]))}
        onChange={setSupplierId}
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

const plannedOf = (form: FormData, departureId: string, fallback: string) => {
  const lineCurrency = text(form, 'currency').toUpperCase() || fallback;

  return {
    departureId,
    serviceId: text(form, 'serviceId') || null,
    supplierId: text(form, 'supplierId') || null,
    category: oneOf(COST_CATEGORIES, text(form, 'category')),
    description: text(form, 'description'),
    quantity: number(form, 'quantity'),
    unitCost: text(form, 'unitCost')
      ? fromAmountInput(text(form, 'unitCost'), lineCurrency)
      : undefined,
    currency: lineCurrency,
    exchangeRate: text(form, 'exchangeRate') ? number(form, 'exchangeRate') : undefined,
  };
};

type SupplierService = Outputs['suppliers']['get']['services'][number];

const PlannedFields = ({ service, currency }: { service?: SupplierService; currency: string }) => {
  const { t } = useTranslation('tms');
  const fallback = service?.currency ?? currency;
  const [lineCurrency, setLineCurrency] = useState(fallback);

  return (
    <>
      <FormInput
        icon={IconNotes}
        label={t('Description')}
        name="description"
        defaultValue={service?.name}
      />
      <FormSelect
        icon={IconCategory}
        label={t('Category')}
        name="category"
        options={COST_CATEGORIES}
        defaultValue={service?.category ?? 'other'}
      />
      <FormInput
        icon={IconUsers}
        label={t('Quantity')}
        name="quantity"
        type="number"
        step="any"
        min={0}
        required
        defaultValue={1}
      />
      <FormInput
        icon={IconCoins}
        label={t('Unit cost')}
        name="unitCost"
        type="number"
        step="any"
        min={0}
        placeholder={service && service.unitCost === null ? t('Supplier rate') : lineCurrency}
        defaultValue={
          service && service.unitCost !== null
            ? toAmountInput(service.unitCost, service.currency)
            : ''
        }
      />
      <CurrencyInput
        icon={IconCoins}
        label={t('Currency')}
        name="currency"
        defaultValue={fallback}
        onChange={(event) => setLineCurrency(event.currentTarget.value.trim().toUpperCase())}
      />
      {lineCurrency && lineCurrency !== currency && (
        <FormInput
          icon={IconArrowsExchange}
          label={t('Rate to {{currency}}', { currency })}
          name="exchangeRate"
          type="number"
          step="any"
          min={0}
          required
        />
      )}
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

  const add = useMutation(
    orpc.costs.addPlanned.mutationOptions(useAfterChange([orpc.costs.key()], onDone)),
  );

  const fallback = service?.currency ?? currency;

  return (
    <SaveForm
      save={(form) => add.mutate(plannedOf(form, departure.id, fallback))}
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

/** What a planned line really cost. */
export const RecordActual = ({ cost, onDone }: { cost: Cost; onDone: () => void }) => {
  const { t } = useTranslation('tms');

  const record = useMutation(
    orpc.costs.recordActual.mutationOptions(useAfterChange([orpc.costs.key()], onDone)),
  );

  return (
    <SaveForm
      save={(form) =>
        record.mutate({
          id: cost.id,
          actualQuantity: number(form, 'actualQuantity'),
          actualUnitCost: fromAmountInput(text(form, 'actualUnitCost'), cost.currency),
          exchangeRate: number(form, 'exchangeRate') || cost.exchangeRate,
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
      {cost.exchangeRate !== 1 && (
        <FormInput
          icon={IconArrowsExchange}
          label={t('Exchange rate')}
          name="exchangeRate"
          type="number"
          step="any"
          min={0}
          defaultValue={cost.exchangeRate}
        />
      )}
    </SaveForm>
  );
};
