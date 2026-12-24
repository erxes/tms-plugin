import { Services } from './Services.tsx';
import { RecordDetails } from '~/components/RecordDetails.tsx';
import { SupplierEdit } from './SupplierForms.tsx';
import { FormGroup } from '~/components/Forms.tsx';
import {
  type Icon,
  IconBuilding,
  IconCategory,
  IconCircleCheck,
  IconCircleOff,
  IconFileText,
  IconMail,
  IconMapPin,
  IconNotes,
  IconPhone,
  IconStar,
  IconUser,
  IconWallet,
} from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { type TRecordSlotProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { ContactName } from '~/components/ContactName.tsx';
import { Editable, EditNumber, EditCurrency, EditText } from '~/components/EditFields.tsx';
import { MoreMenu } from '~/components/MoreMenu.tsx';
import { Field, Loaded, PanelTitle, TabBody } from '~/components/Panel.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Inputs, Supplier } from '~/lib/api.ts';
import { SUPPLIER } from '~/lib/records.ts';
import { useEditItem } from '~/lib/editRecord.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { SupplierCommitments } from './Commitments.tsx';

const useSupplier = (id: string) => useQuery(orpc.suppliers.get.queryOptions({ input: { id } }));

export const SupplierTitle = ({ contentId }: TRecordSlotProps) => (
  <PanelTitle
    query={useSupplier(contentId)}
    title={(supplier) => supplier.name}
    status={(supplier) => supplier.status}
  />
);

type TermField =
  | 'type'
  | 'serviceArea'
  | 'contactName'
  | 'contractReference'
  | 'paymentTerms'
  | 'notes';

const TERMS: [TermField, string, Icon][] = [
  ['type', 'Type', IconCategory],
  ['serviceArea', 'Service area', IconMapPin],
  ['contactName', 'Contact', IconUser],
  ['contractReference', 'Contract', IconFileText],
  ['paymentTerms', 'Payment terms', IconWallet],
];

const CONTRACT_FIELDS = new Set<TermField>(['contractReference', 'paymentTerms']);

export const SupplierTerms = ({ supplier }: { supplier: Supplier }) => {
  const { can } = useAccess();
  const scope = `${SUPPLIER}.${supplier.id}`;

  const update = useMutation(
    orpc.suppliers.update.mutationOptions(useAfterChange([orpc.suppliers.key()])),
  );

  const save = (fields: Omit<Inputs['suppliers']['update'], 'id'>) =>
    update.mutate({ id: supplier.id, ...fields });

  const contracts = can('tms.supplier.contract');
  const terms = TERMS.filter(([field]) => contracts || !CONTRACT_FIELDS.has(field));

  return (
    <Editable editable={can('tms.supplier.manage')}>
      {terms.map(([field, label, icon]) => (
        <EditText
          key={field}
          label={label}
          icon={icon}
          scope={`${scope}.${field}`}
          value={supplier[field]}
          onSave={(value) => save({ [field]: value })}
        />
      ))}
      <EditCurrency
        scope={`${scope}.currency`}
        value={supplier.currency}
        onSave={(currency) => save({ currency })}
      />
      <EditNumber
        label="Rating (1–5)"
        icon={IconStar}
        scope={`${scope}.rating`}
        value={supplier.rating}
        format={(rating) => '★'.repeat(rating)}
        onSave={(rating) => save({ rating: rating || null })}
      />
      <EditText
        label="Notes"
        icon={IconNotes}
        scope={`${scope}.notes`}
        value={supplier.notes}
        onSave={(notes) => save({ notes })}
      />
    </Editable>
  );
};

const SupplierBody = ({ supplier }: { supplier: Supplier }) => {
  const { t } = useTranslation('tms');

  return (
    <RecordDetails
      key={supplier.id}
      title={t('Company')}
      record={{ type: SUPPLIER, id: supplier.id }}
      renderEdit={(done) => <SupplierEdit supplier={supplier} done={done} />}
    >
      <Field label="Company" icon={IconBuilding}>
        <ContactName kind="company" id={supplier.companyId} name={supplier.name} />
      </Field>
      <Field label="Status" icon={IconCircleCheck}>
        <StatusBadge status={supplier.status} />
      </Field>
      <Field label="Phone" icon={IconPhone}>
        {supplier.phone}
      </Field>
      <Field label="Email" icon={IconMail}>
        {supplier.email}
      </Field>

      <FormGroup title={t('Terms')}>
        <SupplierTerms supplier={supplier} />
      </FormGroup>
    </RecordDetails>
  );
};

export const SupplierDetail = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useSupplier(contentId)}>
    {(supplier) => <SupplierBody supplier={supplier} />}
  </Loaded>
);

export const SupplierServices = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useSupplier(contentId)}>
    {(supplier) => (
      <TabBody>
        <Services supplier={supplier} />
        <SupplierCommitments supplierId={supplier.id} />
      </TabBody>
    )}
  </Loaded>
);

const Approval = ({ supplier }: { supplier: Supplier }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();

  const setStatus = useMutation(
    orpc.suppliers.setStatus.mutationOptions(useAfterChange([orpc.suppliers.key()])),
  );

  const to = (status: 'approved' | 'inactive') => setStatus.mutate({ id: supplier.id, status });
  const approver = can('tms.supplier.approve');

  const edit = useEditItem(SUPPLIER, supplier.id);

  return (
    <MoreMenu
      items={[
        edit,
        {
          label: t('Approve'),
          icon: IconCircleCheck,
          primary: true,
          shown: approver && supplier.status !== 'approved',
          run: () => to('approved'),
        },
        {
          label: t('Deactivate'),
          icon: IconCircleOff,
          shown: approver && supplier.status !== 'inactive',
          run: () => to('inactive'),
          destructive: true,
        },
      ]}
    />
  );
};

export const SupplierActions = ({ contentId }: TRecordSlotProps) => {
  const supplier = useSupplier(contentId);

  return supplier.data ? <Approval supplier={supplier.data} /> : null;
};
