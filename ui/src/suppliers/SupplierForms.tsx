import { useMutation, useQuery } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ContactName } from '../components/ContactName.tsx';
import { CurrencyInput } from '../components/CurrencyInput.tsx';
import { type Column, DataList } from '../components/DataList.tsx';
import { FormInput, FormSelect, FormTextarea, SaveForm } from '../components/Forms.tsx';
import { ErrorText, Section } from '../components/Page.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import { useAccess } from '../lib/access.tsx';
import type { Outputs, Supplier } from '../lib/api.ts';
import { optionalInt, text } from '../lib/form.ts';
import { label, money, toMinor } from '../lib/format.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { COST_CATEGORIES, oneOf, SERVICE_UNITS } from '../lib/options.ts';
import { orpc } from '../orpc.ts';
import { type CompanyChoice, CompanyField } from './CompanyField.tsx';

type Service = Outputs['suppliers']['get']['services'][number];

const fieldsOf = (form: FormData) => ({
  type: text(form, 'type'),
  contactName: text(form, 'contactName'),
  serviceArea: text(form, 'serviceArea'),
  contractReference: text(form, 'contractReference'),
  paymentTerms: text(form, 'paymentTerms'),
  currency: text(form, 'currency').toUpperCase() || null,
  rating: optionalInt(form, 'rating'),
  notes: text(form, 'notes'),
});

const SupplierFields = ({ supplier }: { supplier?: Supplier }) => {
  const { t } = useTranslation('tms');

  return (
    <div className="grid grid-cols-2 gap-3">
      <FormInput
        label={t('Type')}
        name="type"
        placeholder={t('Hotel')}
        defaultValue={supplier?.type}
      />
      <FormInput
        label={t('Service area')}
        name="serviceArea"
        defaultValue={supplier?.serviceArea}
      />
      <FormInput label={t('Contact')} name="contactName" defaultValue={supplier?.contactName} />
      <CurrencyInput
        label={t('Currency')}
        name="currency"
        defaultValue={supplier?.currency ?? ''}
      />
      <FormInput
        label={t('Contract')}
        name="contractReference"
        defaultValue={supplier?.contractReference}
      />
      <FormInput
        label={t('Payment terms')}
        name="paymentTerms"
        defaultValue={supplier?.paymentTerms}
      />
      <FormInput
        label={t('Rating (1–5)')}
        name="rating"
        type="number"
        min={1}
        max={5}
        defaultValue={supplier?.rating ?? ''}
      />
      <div className="col-span-2">
        <FormTextarea label={t('Notes')} name="notes" rows={3} defaultValue={supplier?.notes} />
      </div>
    </div>
  );
};

/** The supplier's company: its name, phone and email are edited in erxes. */
export const SupplierCompany = ({ supplier }: { supplier: Supplier }) => {
  const { t } = useTranslation('tms');

  return (
    <div className="flex flex-col gap-1 text-sm">
      <div>
        <ContactName kind="company" id={supplier.companyId} name={supplier.name} />
      </div>
      <p className="text-muted-foreground">{t('Name, phone and email are edited in erxes.')}</p>
    </div>
  );
};

/** A new supplier: an erxes company, picked or added here. New suppliers wait for approval. */
export const NewSupplierForm = ({ onDone }: { onDone: () => void }) => {
  const { t } = useTranslation('tms');
  const [company, setCompany] = useState<CompanyChoice | null>(null);

  const create = useMutation(
    orpc.suppliers.create.mutationOptions(useAfterChange([orpc.suppliers.key()], onDone)),
  );

  const save = (form: FormData) =>
    create.mutate({
      ...fieldsOf(form),
      ...(company?.companyId
        ? { companyId: company.companyId }
        : {
            name: company?.name,
            phone: text(form, 'phone'),
            email: text(form, 'email') || undefined,
          }),
    });

  return (
    <SaveForm save={save} error={create.error} pending={create.isPending}>
      <CompanyField value={company} onChange={setCompany} />
      {company && !company.companyId && (
        <div className="grid grid-cols-2 gap-3">
          <FormInput label={t('Phone')} name="phone" type="tel" />
          <FormInput label={t('Email')} name="email" type="email" />
        </div>
      )}
      <SupplierFields />
    </SaveForm>
  );
};

/** A change to what TMS keeps about a supplier. */
export const SupplierForm = ({ supplier }: { supplier: Supplier }) => {
  const update = useMutation(
    orpc.suppliers.update.mutationOptions(useAfterChange([orpc.suppliers.key()])),
  );

  return (
    <SaveForm
      save={(form) => update.mutate({ id: supplier.id, ...fieldsOf(form) })}
      error={update.error}
      pending={update.isPending}
    >
      <SupplierFields supplier={supplier} />
    </SaveForm>
  );
};

const ToggleService = ({ service }: { service: Service }) => {
  const { t } = useTranslation('tms');

  const update = useMutation(
    orpc.suppliers.updateService.mutationOptions(useAfterChange([orpc.suppliers.key()])),
  );

  return (
    <Button
      size="sm"
      variant="ghost"
      disabled={update.isPending}
      onClick={() => update.mutate({ id: service.id, active: !service.active })}
    >
      {service.active ? t('Turn off') : t('Turn on')}
    </Button>
  );
};

const SERVICE_COLUMNS: Column<Service>[] = [
  { header: 'Service', cell: (row) => row.name },
  { header: 'Category', cell: (row) => label(row.category) },
  {
    header: 'Rate',
    cell: (row) => `${money(row.unitCost, row.currency)} ${label(row.unit).toLowerCase()}`,
  },
  { header: 'Status', cell: (row) => <StatusBadge status={row.active ? 'active' : 'inactive'} /> },
];

const TOGGLE: Column<Service> = {
  header: 'Actions',
  cell: (row) => <ToggleService service={row} />,
};

const NewService = ({ supplier }: { supplier: Supplier }) => {
  const { t } = useTranslation('tms');

  const add = useMutation(
    orpc.suppliers.addService.mutationOptions(useAfterChange([orpc.suppliers.key()])),
  );

  const save = (form: FormData) => {
    const currency = text(form, 'currency').toUpperCase();

    add.mutate({
      supplierId: supplier.id,
      name: text(form, 'name'),
      category: oneOf(COST_CATEGORIES, text(form, 'category')),
      unit: oneOf(SERVICE_UNITS, text(form, 'unit')),
      unitCost: toMinor(text(form, 'unitCost'), currency),
      currency,
    });
  };

  return (
    <SaveForm save={save} error={add.error} pending={add.isPending} submit={t('Add service')}>
      <div className="grid grid-cols-2 gap-3">
        <FormInput label={t('Service')} name="name" required />
        <FormSelect
          label={t('Category')}
          name="category"
          options={COST_CATEGORIES}
          defaultValue="accommodation"
        />
        <FormSelect
          label={t('Charged')}
          name="unit"
          options={SERVICE_UNITS}
          defaultValue="per_person"
        />
        <FormInput label={t('Rate')} name="unitCost" type="number" step="any" min={0} required />
        <CurrencyInput
          label={t('Currency')}
          name="currency"
          required
          defaultValue={supplier.currency ?? ''}
        />
      </div>
    </SaveForm>
  );
};

/** The services a supplier sells, at the rates costs are planned with. */
export const Services = ({ supplier }: { supplier: Supplier }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const manage = can('tms.supplier.manage');
  const detail = useQuery(orpc.suppliers.get.queryOptions({ input: { id: supplier.id } }));

  return (
    <Section title={t('Services')}>
      <ErrorText error={detail.error} />
      <DataList
        rows={detail.data?.services ?? []}
        rowKey={(row) => row.id}
        columns={manage ? [...SERVICE_COLUMNS, TOGGLE] : SERVICE_COLUMNS}
        empty={t('No services yet')}
      />
      {manage && <NewService supplier={supplier} />}
    </Section>
  );
};
