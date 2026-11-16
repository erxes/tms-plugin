import {
  IconBuilding,
  IconCategory,
  IconCircleCheck,
  IconCoins,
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
import { PanelSection, type TRecordSlotProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { ContactName } from '../components/ContactName.tsx';
import { MoreMenu } from '../components/MoreMenu.tsx';
import { Field, Loaded, PanelTitle, TabBody } from '../components/Panel.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import { useAccess } from '../lib/access.tsx';
import type { Supplier } from '../lib/api.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { orpc } from '../orpc.ts';
import { Services, SupplierForm } from './SupplierForms.tsx';

/** The supplier the panel shows; its slots share this one query. */
const useSupplier = (id: string) => useQuery(orpc.suppliers.get.queryOptions({ input: { id } }));

export const SupplierTitle = ({ contentId }: TRecordSlotProps) => (
  <PanelTitle query={useSupplier(contentId)} title={(supplier) => supplier.name} />
);

/** The supplier's terms, read-only: shown to members who may not change them, and on its company. */
export const SupplierTerms = ({ supplier }: { supplier: Supplier }) => (
  <>
    <Field label="Type" icon={IconCategory}>
      {supplier.type}
    </Field>
    <Field label="Service area" icon={IconMapPin}>
      {supplier.serviceArea}
    </Field>
    <Field label="Contact" icon={IconUser}>
      {supplier.contactName}
    </Field>
    <Field label="Currency" icon={IconCoins}>
      {supplier.currency}
    </Field>
    <Field label="Contract" icon={IconFileText}>
      {supplier.contractReference}
    </Field>
    <Field label="Payment terms" icon={IconWallet}>
      {supplier.paymentTerms}
    </Field>
    <Field label="Rating" icon={IconStar}>
      {supplier.rating ? '★'.repeat(supplier.rating) : ''}
    </Field>
    <Field label="Notes" icon={IconNotes}>
      {supplier.notes}
    </Field>
  </>
);

const SupplierBody = ({ supplier }: { supplier: Supplier }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();

  return (
    <>
      <PanelSection title={t('Supplier')}>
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
      </PanelSection>
      <PanelSection title={t('Terms')}>
        {can('tms.supplier.manage') ? (
          <SupplierForm key={new Date(supplier.updatedAt).getTime()} supplier={supplier} />
        ) : (
          <SupplierTerms supplier={supplier} />
        )}
      </PanelSection>
    </>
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

  return (
    <MoreMenu
      items={[
        {
          label: t('Approve'),
          shown: approver && supplier.status !== 'approved',
          run: () => to('approved'),
        },
        {
          label: t('Deactivate'),
          shown: approver && supplier.status !== 'inactive',
          run: () => to('inactive'),
          destructive: true,
        },
      ]}
    />
  );
};

/** The panel header's menu: approve or deactivate. */
export const SupplierActions = ({ contentId }: TRecordSlotProps) => {
  const supplier = useSupplier(contentId);

  return supplier.data ? <Approval supplier={supplier.data} /> : null;
};
