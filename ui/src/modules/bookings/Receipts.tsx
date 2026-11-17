import { useQuery } from '@tanstack/react-query';
import { cn } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { type Column, DataList } from '~/components/DataList.tsx';
import { Section } from '~/components/Page.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import type { Outputs } from '~/lib/api.ts';
import { dateTime, money } from '~/lib/format.ts';
import { orpc } from '~/orpc.ts';

type Receipt = Outputs['receipts']['list'][number];

/** A returned or replaced receipt is crossed out. */
const Struck = ({ row, children }: { row: Receipt; children: ReactNode }) => (
  <span className={cn(row.inactiveAt && 'text-muted-foreground line-through')}>{children}</span>
);

const Buyer = ({ row }: { row: Receipt }) => {
  const { t } = useTranslation('tms');

  if (row.buyerType === 'B2B_RECEIPT') {
    return <>{[row.customerName, row.customerTin].filter(Boolean).join(' · ')}</>;
  }

  return <>{row.consumerNo ? t('Person {{no}}', { no: row.consumerNo }) : t('A person')}</>;
};

const Status = ({ row }: { row: Receipt }) => {
  const { t } = useTranslation('tms');

  return (
    <span className="flex flex-col gap-1">
      <span className="flex items-center gap-1">
        <StatusBadge status={row.status} />
        {row.kind === 'return' && <span className="text-xs">{t('Return')}</span>}
      </span>
      {row.status === 'failed' && row.error && (
        <span className="text-xs text-destructive">{row.error}</span>
      )}
    </span>
  );
};

const struck =
  (cell: (row: Receipt) => ReactNode) =>
  (row: Receipt): ReactNode => <Struck row={row}>{cell(row)}</Struck>;

const COLUMNS: Column<Receipt>[] = [
  { header: 'Issued', cell: struck((row) => dateTime(row.createdAt)) },
  { header: 'Status', cell: (row) => <Status row={row} /> },
  { header: 'Amount', cell: struck((row) => money(row.totalAmount, row.currency)) },
  { header: 'VAT', cell: struck((row) => money(row.totalVat, row.currency)) },
  { header: 'Buyer', cell: struck((row) => <Buyer row={row} />) },
  { header: 'Bill', cell: struck((row) => row.billId) },
  { header: 'Lottery', cell: struck((row) => row.lottery) },
];

/** The booking's eBarimt receipts, which core issues for its paid payments. */
export const Receipts = ({ bookingId }: { bookingId: string }) => {
  const { t } = useTranslation('tms');
  const receipts = useQuery(orpc.receipts.list.queryOptions({ input: { bookingId } }));

  return (
    <Section title={t('eBarimt')}>
      <DataList
        rows={receipts.data ?? []}
        pending={receipts.isPending}
        error={receipts.error}
        rowKey={(row) => row.id}
        columns={COLUMNS}
        empty={t('No receipts. erxes issues one for each paid payment when eBarimt is on.')}
      />
    </Section>
  );
};
