import { IconCategory, IconCoins, IconReceipt, IconTool } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  fromAmountInput,
  toAmountInput,
  type TRecordDraftProps,
  type TRecordSlotProps,
} from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { CurrencySelect, useDefaultCurrency } from '~/components/CurrencySelect.tsx';
import { FormGroup, FormInput, FormSelect } from '~/components/Forms.tsx';
import { Loaded, PanelTitle } from '~/components/Panel.tsx';
import { useDismissRecord } from '~/components/RecordDetails.tsx';
import { useCanEdit, useAccess } from '~/lib/access.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import { activeState } from '~/components/StatusBadge.tsx';
import type { Outputs, Supplier } from '~/lib/api.ts';
import { text } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { COST_CATEGORIES, oneOf, SERVICE_UNITS } from '~/lib/options.ts';
import { SUPPLIER } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';

type Service = Outputs['suppliers']['getService'];

const useService = (id: string) =>
  useQuery(orpc.suppliers.getService.queryOptions({ input: { id } }));

const fieldsOf = (form: FormData) => ({
  name: text(form, 'name'),
  category: oneOf(COST_CATEGORIES, text(form, 'category')),
  unit: oneOf(SERVICE_UNITS, text(form, 'unit')),
});

const rateOf = (form: FormData) => {
  const currency = text(form, 'currency').toUpperCase();

  return { unitCost: fromAmountInput(text(form, 'unitCost'), currency), currency };
};

const RateFields = ({ service, currency }: { service?: Service; currency?: string }) => {
  const { t } = useTranslation('tms');

  return (
    <>
      <FormInput
        icon={IconCoins}
        label={t('Rate')}
        name="unitCost"
        type="number"
        step="any"
        min={0}
        hint={service && t('Costs already planned keep the old rate.')}
        defaultValue={
          service && service.unitCost !== null
            ? toAmountInput(service.unitCost, service.currency)
            : undefined
        }
        required
      />
      <CurrencySelect required defaultValue={currency} />
    </>
  );
};

/** A service's fields; its rate shows only to members who may see contracts. */
const ServiceFields = ({ service, currency }: { service?: Service; currency?: string }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();

  return (
    <>
      <FormGroup title={t('Basic information')}>
        <FormInput
          icon={IconTool}
          label={t('Service')}
          name="name"
          defaultValue={service?.name}
          required
        />
        <FormSelect
          icon={IconCategory}
          label={t('Category')}
          name="category"
          options={COST_CATEGORIES}
          defaultValue={service?.category ?? 'accommodation'}
        />
      </FormGroup>
      <FormGroup title={t('Rates')}>
        <FormSelect
          icon={IconReceipt}
          label={t('Charged')}
          name="unit"
          options={SERVICE_UNITS}
          defaultValue={service?.unit ?? 'per_person'}
        />
        {can('tms.supplier.contract') && <RateFields service={service} currency={currency} />}
      </FormGroup>
    </>
  );
};

const NewService = ({ supplier, done }: { supplier: Supplier; done: () => void }) => {
  const { t } = useTranslation('tms');
  const fallback = useDefaultCurrency();

  const add = useMutation(
    orpc.suppliers.addService.mutationOptions(useAfterChange([orpc.suppliers.key()], done)),
  );

  return (
    <SaveForm
      save={(form) => add.mutate({ supplierId: supplier.id, ...fieldsOf(form), ...rateOf(form) })}
      error={add.error}
      pending={add.isPending}
      submit={t('Add service')}
      onCancel={done}
    >
      <ServiceFields currency={supplier.currency ?? fallback} />
    </SaveForm>
  );
};

/**
 * The side panel's form for a supplier's new service, opened with the supplier's id. Saving goes
 * back to the supplier, whose list shows it.
 */
export const ServiceNew = ({ defaults, onCancel }: TRecordDraftProps) => {
  const id = typeof defaults.supplierId === 'string' ? defaults.supplierId : '';

  return (
    <Loaded query={useQuery(orpc.suppliers.get.queryOptions({ input: { id } }))}>
      {(supplier) => <NewService supplier={supplier} done={onCancel} />}
    </Loaded>
  );
};

export const ServiceTitle = ({ contentId }: TRecordSlotProps) => (
  <PanelTitle
    query={useService(contentId)}
    title={(service) => service.name}
    status={activeState}
  />
);

const EditService = ({ service }: { service: Service }) => {
  const { can } = useAccess();
  const manage = useCanEdit('tms.supplier.manage');
  const done = useDismissRecord(SUPPLIER);

  // A commitment shows its service's name.
  const update = useMutation(
    orpc.suppliers.updateService.mutationOptions(
      useAfterChange([orpc.suppliers.key(), orpc.supplierCommitments.key()], done),
    ),
  );

  return (
    <SaveForm
      save={(form) =>
        update.mutate({
          id: service.id,
          ...fieldsOf(form),
          ...(can('tms.supplier.contract') && rateOf(form)),
        })
      }
      error={update.error}
      pending={update.isPending}
      readOnly={!manage}
      lockWhileSaving
      onCancel={done}
    >
      <ServiceFields service={service} currency={service.currency} />
    </SaveForm>
  );
};

/** A service opens straight on the form it was added with. */
export const ServiceDetail = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useService(contentId)}>
    {(service) => <EditService key={service.id} service={service} />}
  </Loaded>
);
