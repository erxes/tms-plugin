import { useMutation, useQuery } from '@tanstack/react-query';
import {
  IconCategory,
  IconCoins,
  IconMail,
  IconMapPin,
  IconNotes,
  IconPhone,
  IconPlus,
  IconReceipt,
  IconTool,
  IconUser,
} from '@tabler/icons-react';
import {
  Button,
  PanelSection,
  type TDataValue,
  type TRecordDraftProps,
  fromAmountInput,
} from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { OptionalSection, MoreFields } from '~/components/OptionalSection.tsx';
import { CurrencySelect } from '~/components/CurrencySelect.tsx';
import { type Column, DataList } from '~/components/DataList.tsx';
import { FormGroup, FormInput, FormSelect, FormTextarea } from '~/components/Forms.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import { Section } from '~/components/Page.tsx';
import { activeState, StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Outputs, Supplier } from '~/lib/api.ts';
import { text } from '~/lib/form.ts';
import { label, money } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { COST_CATEGORIES, oneOf, SERVICE_UNITS } from '~/lib/options.ts';
import { orpc } from '~/orpc.ts';
import { FieldRows } from '@/fields/FieldRows.tsx';
import { type CompanyChoice, CompanyField } from './CompanyField.tsx';

type Service = Outputs['suppliers']['get']['services'][number];

const fieldsOf = (form: FormData) => ({
  type: text(form, 'type'),
  contactName: text(form, 'contactName'),
  serviceArea: text(form, 'serviceArea'),
  currency: text(form, 'currency').toUpperCase() || null,
  notes: text(form, 'notes'),
});

const useDefaultCurrency = () =>
  useQuery(orpc.settings.get.queryOptions()).data?.defaultCurrency ?? undefined;

const SupplierFields = () => {
  const { t } = useTranslation('tms');
  const currency = useDefaultCurrency();

  return (
    <>
      <FormGroup title={t('Service details')}>
        <FormInput icon={IconCategory} label={t('Type')} name="type" placeholder={t('Hotel')} />
        <FormInput icon={IconMapPin} label={t('Area')} name="serviceArea" />
        <FormInput icon={IconUser} label={t('Contact')} name="contactName" />
        <CurrencySelect defaultValue={currency} />
      </FormGroup>
      <MoreFields>
        <OptionalSection label={t('Notes')} icon={IconNotes}>
          <FormTextarea icon={IconNotes} label={t('Notes')} name="notes" rows={3} />
        </OptionalSection>
      </MoreFields>
    </>
  );
};

export const SupplierNew = ({ onCreated, onCancel }: TRecordDraftProps) => {
  const { t } = useTranslation('tms');
  const [company, setCompany] = useState<CompanyChoice | null>(null);
  const [values, setValues] = useState<Record<string, TDataValue>>({});

  const create = useMutation(
    orpc.suppliers.create.mutationOptions(
      useAfterChange([orpc.suppliers.key()], (saved: { id: string }) => onCreated(saved.id)),
    ),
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
      values,
    });

  return (
    <SaveForm
      save={save}
      error={create.error}
      pending={create.isPending}
      submit={t('Create supplier')}
      onCancel={onCancel}
    >
      <FormGroup title={t('Company')}>
        <CompanyField value={company} onChange={setCompany} />
        {company && !company.companyId && (
          <>
            <FormInput icon={IconPhone} label={t('Phone')} name="phone" type="tel" />
            <FormInput icon={IconMail} label={t('Email')} name="email" type="email" />
          </>
        )}
      </FormGroup>
      <SupplierFields />
      <FieldRows recordType="tms.supplier" appliesTo={{}} values={values} onChange={setValues} />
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
    cell: (row) =>
      `${row.unitCost === null ? '•••' : money(row.unitCost, row.currency)} ${label(row.unit).toLowerCase()}`,
  },
  { header: 'Status', cell: (row) => <StatusBadge status={activeState(row)} /> },
];

const TOGGLE: Column<Service> = {
  header: 'Actions',
  cell: (row) => <ToggleService service={row} />,
};

const NewService = ({ supplier, onDone }: { supplier: Supplier; onDone: () => void }) => {
  const { t } = useTranslation('tms');
  const fallback = useDefaultCurrency();

  const add = useMutation(
    orpc.suppliers.addService.mutationOptions(useAfterChange([orpc.suppliers.key()], onDone)),
  );

  const save = (form: FormData) => {
    const currency = text(form, 'currency').toUpperCase();

    add.mutate({
      supplierId: supplier.id,
      name: text(form, 'name'),
      category: oneOf(COST_CATEGORIES, text(form, 'category')),
      unit: oneOf(SERVICE_UNITS, text(form, 'unit')),
      unitCost: fromAmountInput(text(form, 'unitCost'), currency),
      currency,
    });
  };

  return (
    <PanelSection title={t('New service')}>
      <SaveForm
        save={save}
        error={add.error}
        pending={add.isPending}
        submit={t('Add service')}
        onCancel={onDone}
      >
        <FormGroup title={t('Basic information')}>
          <FormInput icon={IconTool} label={t('Service')} name="name" required />
          <FormSelect
            icon={IconCategory}
            label={t('Category')}
            name="category"
            options={COST_CATEGORIES}
            defaultValue="accommodation"
          />
        </FormGroup>
        <FormGroup title={t('Rates')}>
          <FormSelect
            icon={IconReceipt}
            label={t('Charged')}
            name="unit"
            options={SERVICE_UNITS}
            defaultValue="per_person"
          />
          <FormInput
            icon={IconCoins}
            label={t('Rate')}
            name="unitCost"
            type="number"
            step="any"
            min={0}
            required
          />
          <CurrencySelect required defaultValue={supplier.currency ?? fallback} />
        </FormGroup>
      </SaveForm>
    </PanelSection>
  );
};

/** The services a supplier sells, at the rates costs are planned with. */
export const Services = ({ supplier }: { supplier: Supplier }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const manage = can('tms.supplier.manage');
  const detail = useQuery(orpc.suppliers.get.queryOptions({ input: { id: supplier.id } }));
  const [adding, setAdding] = useState(false);

  if (adding) return <NewService supplier={supplier} onDone={() => setAdding(false)} />;

  return (
    <Section
      title={t('Services')}
      actions={
        manage &&
        can('tms.supplier.contract') && (
          <Button variant="outline" onClick={() => setAdding(true)}>
            <IconPlus />
            {t('Add service')}
          </Button>
        )
      }
    >
      <DataList
        rows={detail.data?.services ?? []}
        pending={detail.isPending}
        error={detail.error}
        rowKey={(row) => row.id}
        columns={manage ? [...SERVICE_COLUMNS, TOGGLE] : SERVICE_COLUMNS}
        empty={t('No services yet')}
      />
    </Section>
  );
};
