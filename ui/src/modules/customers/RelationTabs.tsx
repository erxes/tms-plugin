import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Button, PanelSection, type TRelationTabProps, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { BOOKING_COLUMNS } from '@/bookings/columns.tsx';
import { DataList } from '~/components/DataList.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { TabBody } from '~/components/Panel.tsx';
import { PlanGuard } from '~/lib/access.tsx';
import type { Supplier } from '~/lib/api.ts';
import { SUPPLIER } from '~/lib/records.ts';
import { pagesOf, rowsOf } from '~/lib/paging.ts';
import { orpc } from '~/orpc.ts';
import { SupplierTerms } from '@/suppliers/SupplierPanel.tsx';

const CustomerBookings = ({ customerId }: { customerId: string }) => {
  const { t } = useTranslation('tms');

  const bookings = useInfiniteQuery(orpc.bookings.list.infiniteOptions(pagesOf({ customerId })));

  return (
    <>
      <DataList
        rows={rowsOf(bookings.data)}
        more={bookings}
        rowKey={(row) => row.id}
        columns={BOOKING_COLUMNS}
        pending={bookings.isPending}
        error={bookings.error}
        empty={t('No bookings yet')}
      />
    </>
  );
};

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
  const { t } = useTranslation('tms');
  const suppliers = useQuery(orpc.suppliers.list.queryOptions({ input: { companyId } }));
  const found = suppliers.data?.items ?? [];

  if (suppliers.error) return <ErrorText error={suppliers.error} />;

  if (!found.length) {
    return (
      <p className="text-xs text-muted-foreground">
        {suppliers.isPending ? t('Loading…') : t('Not a supplier')}
      </p>
    );
  }

  return found.map((supplier) => <SupplierCard key={supplier.id} supplier={supplier} />);
};

export const SupplierTab = ({ companyIds }: TRelationTabProps) => {
  const { t } = useTranslation('tms');

  return (
    <TabBody>
      <PlanGuard feature="suppliers">
        {companyIds.length === 0 && (
          <p className="text-xs text-muted-foreground">{t('Not a supplier')}</p>
        )}
        {companyIds.map((companyId) => (
          <CompanySuppliers key={companyId} companyId={companyId} />
        ))}
      </PlanGuard>
    </TabBody>
  );
};
