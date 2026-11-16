import { useMutation, useQuery } from '@tanstack/react-query';
import { Fragment, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CurrencyInput } from '../components/CurrencyInput.tsx';
import { FormInput, FormSelect, SaveForm } from '../components/Forms.tsx';
import type { Departure, Outputs } from '../lib/api.ts';
import { text } from '../lib/form.ts';
import { label, money, toMajor, toMinor } from '../lib/format.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { COST_CATEGORIES, oneOf } from '../lib/options.ts';
import { orpc } from '../orpc.ts';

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
        label={t('Supplier (approved only)')}
        name="supplierId"
        options={(suppliers.data?.items ?? []).map((row) => row.id)}
        names={Object.fromEntries((suppliers.data?.items ?? []).map((row) => [row.id, row.name]))}
        onChange={setSupplierId}
      />
      <FormSelect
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
  const [service, setService] = useState<Outputs['suppliers']['get']['services'][number]>();

  const add = useMutation(
    orpc.costs.addPlanned.mutationOptions(useAfterChange([orpc.costs.key()], onDone)),
  );

  const fallback = service?.currency ?? currency;

  const save = (form: FormData) => {
    const lineCurrency = text(form, 'currency').toUpperCase() || fallback;

    add.mutate({
      departureId: departure.id,
      serviceId: text(form, 'serviceId') || null,
      supplierId: text(form, 'supplierId') || null,
      category: oneOf(COST_CATEGORIES, text(form, 'category')),
      description: text(form, 'description'),
      quantity: number(form, 'quantity'),
      unitCost: text(form, 'unitCost') ? toMinor(text(form, 'unitCost'), lineCurrency) : undefined,
      currency: lineCurrency,
      exchangeRate: text(form, 'exchangeRate') ? number(form, 'exchangeRate') : undefined,
    });
  };

  return (
    <SaveForm
      save={save}
      error={add.error}
      pending={add.isPending}
      submit={t('Add planned cost')}
      onCancel={onDone}
    >
      <ServicePicker onPick={setService} />
      <Fragment key={service?.id ?? 'typed'}>
        <FormSelect
          label={t('Category')}
          name="category"
          options={COST_CATEGORIES}
          defaultValue={service?.category ?? 'other'}
        />
        <FormInput label={t('Description')} name="description" defaultValue={service?.name} />
        <FormInput
          label={t('Quantity')}
          name="quantity"
          type="number"
          step="any"
          min={0}
          required
          defaultValue={1}
        />
        <FormInput
          label={t('Unit cost')}
          name="unitCost"
          type="number"
          step="any"
          min={0}
          placeholder={service && service.unitCost === null ? t('Supplier rate') : undefined}
          defaultValue={
            service && service.unitCost !== null ? toMajor(service.unitCost, service.currency) : ''
          }
        />
        <CurrencyInput label={t('Currency')} name="currency" placeholder={fallback} />
        <FormInput
          label={t('Rate to {{currency}}', { currency })}
          name="exchangeRate"
          type="number"
          step="any"
          min={0}
          placeholder="1"
        />
      </Fragment>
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
          actualUnitCost: toMinor(text(form, 'actualUnitCost'), cost.currency),
          exchangeRate: number(form, 'exchangeRate') || cost.exchangeRate,
        })
      }
      error={record.error}
      pending={record.isPending}
      submit={t('Record actual cost')}
      onCancel={onDone}
    >
      <FormInput
        label={t('Quantity')}
        name="actualQuantity"
        type="number"
        step="any"
        min={0}
        required
        defaultValue={cost.actualQuantity ?? cost.plannedQuantity}
      />
      <FormInput
        label={t('Unit cost ({{currency}})', { currency: cost.currency })}
        name="actualUnitCost"
        type="number"
        step="any"
        min={0}
        required
        defaultValue={toMajor(cost.actualUnitCost ?? cost.plannedUnitCost, cost.currency)}
      />
      <FormInput
        label={t('Exchange rate')}
        name="exchangeRate"
        type="number"
        step="any"
        min={0}
        defaultValue={cost.exchangeRate}
      />
    </SaveForm>
  );
};
