import { FieldRows } from '@/fields/FieldRows.tsx';
import { useMutation } from '@tanstack/react-query';
import {
  IconCategory,
  IconStar,
  IconWallet,
  IconFileText,
  IconMail,
  IconMapPin,
  IconNotes,
  IconPhone,
  IconUser,
} from '@tabler/icons-react';
import { type TDataValue, type TRecordDraftProps } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { OptionalSection, MoreFields } from '~/components/OptionalSection.tsx';
import { CurrencySelect, useDefaultCurrency } from '~/components/CurrencySelect.tsx';
import { FormGroup, FormInput, FormTextarea } from '~/components/Forms.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Supplier } from '~/lib/api.ts';
import { optionalInt, text } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { type CompanyChoice, CompanyField } from './CompanyField.tsx';

const fieldsOf = (form: FormData) => ({
  type: text(form, 'type'),
  contactName: text(form, 'contactName'),
  serviceArea: text(form, 'serviceArea'),
  currency: text(form, 'currency').toUpperCase() || null,
  notes: text(form, 'notes'),
});

const SupplierFields = ({ supplier }: { supplier?: Supplier }) => {
  const { t } = useTranslation('tms');
  const currency = useDefaultCurrency();

  return (
    <FormGroup title={t('Service details')}>
      <FormInput
        icon={IconCategory}
        label={t('Type')}
        name="type"
        defaultValue={supplier?.type ?? undefined}
        placeholder={t('Hotel')}
      />
      <FormInput
        icon={IconMapPin}
        label={t('Area')}
        name="serviceArea"
        defaultValue={supplier?.serviceArea ?? undefined}
      />
      <FormInput
        icon={IconUser}
        label={t('Contact')}
        name="contactName"
        defaultValue={supplier?.contactName ?? undefined}
      />
      <CurrencySelect defaultValue={supplier ? supplier.currency : currency} />
    </FormGroup>
  );
};

const SupplierNotes = ({ supplier }: { supplier?: Supplier }) => {
  const { t } = useTranslation('tms');

  return (
    <MoreFields>
      <OptionalSection filled={!!supplier?.notes} label={t('Notes')} icon={IconNotes}>
        <FormTextarea
          icon={IconNotes}
          label={t('Notes')}
          name="notes"
          defaultValue={supplier?.notes ?? undefined}
          rows={3}
        />
      </OptionalSection>
    </MoreFields>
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
      <SupplierNotes />
      <FieldRows recordType="tms.supplier" appliesTo={{}} values={values} onChange={setValues} />
    </SaveForm>
  );
};

export const SupplierEdit = ({ supplier, done }: { supplier: Supplier; done: () => void }) => {
  const { t } = useTranslation('tms');
  const contracts = useAccess().can('tms.supplier.contract');

  const update = useMutation(
    orpc.suppliers.update.mutationOptions(useAfterChange([orpc.suppliers.key()], done)),
  );

  return (
    <SaveForm
      save={(form) =>
        update.mutate({
          id: supplier.id,
          ...fieldsOf(form),
          rating: optionalInt(form, 'rating'),
          ...(contracts && {
            contractReference: text(form, 'contractReference'),
            paymentTerms: text(form, 'paymentTerms'),
          }),
        })
      }
      onCancel={done}
      error={update.error}
      pending={update.isPending}
      lockWhileSaving
    >
      <SupplierFields supplier={supplier} />
      <FormGroup title={t('Terms')}>
        <FormInput
          icon={IconStar}
          name="rating"
          type="number"
          label={t('Rating (1–5)')}
          min={1}
          max={5}
          defaultValue={supplier.rating ?? undefined}
        />
        {contracts && (
          <>
            <FormInput
              icon={IconFileText}
              name="contractReference"
              label={t('Contract')}
              defaultValue={supplier.contractReference}
            />
            <FormInput
              icon={IconWallet}
              name="paymentTerms"
              label={t('Payment terms')}
              defaultValue={supplier.paymentTerms}
            />
          </>
        )}
      </FormGroup>
      <SupplierNotes supplier={supplier} />
    </SaveForm>
  );
};
