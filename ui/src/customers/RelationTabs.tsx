import { useQuery } from '@tanstack/react-query';
import { Button, PanelSection, type TRelationTabProps, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { BOOKING_COLUMNS } from '../bookings/columns.tsx';
import { DataList } from '../components/DataList.tsx';
import { ErrorText } from '../components/Page.tsx';
import { TabBody } from '../components/Panel.tsx';
import type { Supplier } from '../lib/api.ts';
import { SUPPLIER } from '../lib/records.ts';
import { orpc } from '../orpc.ts';
import { SupplierTerms } from '../suppliers/SupplierPanel.tsx';

const CustomerBookings = ({ customerId }: { customerId: string }) => {
  const { t } = useTranslation('tms');

  const bookings = useQuery(orpc.bookings.list.queryOptions({ input: { customerId, limit: 100 } }));

  return (
    <>
      <ErrorText error={bookings.error} />
      <DataList
        rows={bookings.data?.items ?? []}
        rowKey={(row) => row.id}
        columns={BOOKING_COLUMNS}
        empty={bookings.isPending ? t('Loading…') : t('No bookings yet')}
      />
    </>
  );
};

/** The customer's bookings, as booker or passenger. */
export const BookingsTab = ({ customerIds }: TRelationTabProps) => {
  const { t } = useTranslation('tms');

  return (
    <TabBody>
      {customerIds.length === 0 && (
        <p className="text-xs text-muted-foreground">{t('No bookings yet')}</p>
      )}
      {customerIds.map((customerId) => (
        <CustomerBookings key={customerId} customerId={customerId} />
      ))}
    </TabBody>
  );
};

const SupplierCard = ({ supplier }: { supplier: Supplier }) => {
  const { t } = useTranslation('tms');
  const { open } = useOpenRecord();

  return (
    <PanelSection title={supplier.name}>
      <SupplierTerms supplier={supplier} />
      <div className="px-2">
        <Button
          variant="outline"
          onClick={() => open({ contentType: SUPPLIER, contentId: supplier.id })}
        >
          {t('Open supplier')}
        </Button>
      </div>
    </PanelSection>
  );
};

const CompanySuppliers = ({ companyId }: { companyId: string }) => {
  const suppliers = useQuery(orpc.suppliers.list.queryOptions({ input: { companyId } }));

  return (
    <>
      <ErrorText error={suppliers.error} />
      {(suppliers.data ?? []).map((supplier) => (
        <SupplierCard key={supplier.id} supplier={supplier} />
      ))}
    </>
  );
};

/** The company's supplier record: its terms, and a link to its services and approval. */
export const SupplierTab = ({ companyIds }: TRelationTabProps) => {
  const { t } = useTranslation('tms');

  return (
    <TabBody>
      {companyIds.length === 0 && (
        <p className="text-xs text-muted-foreground">{t('Not a supplier')}</p>
      )}
      {companyIds.map((companyId) => (
        <CompanySuppliers key={companyId} companyId={companyId} />
      ))}
    </TabBody>
  );
};
