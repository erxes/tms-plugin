import { IconMail } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, cn, PanelSection, printHtml, toast } from 'erxes-ui';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type Column, DataList } from '~/components/DataList.tsx';
import { FormInput } from '~/components/Forms.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import { Section } from '~/components/Page.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Outputs } from '~/lib/api.ts';
import { text } from '~/lib/form.ts';
import { dateTime, money } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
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
  { header: 'Amount', cell: struck((row) => money(row.totalAmount, row.currency)), align: 'end' },
  { header: 'VAT', cell: struck((row) => money(row.totalVat, row.currency)), align: 'end' },
  { header: 'Buyer', cell: struck((row) => <Buyer row={row} />) },
  { header: 'Bill', cell: struck((row) => row.billId) },
  { header: 'Lottery', cell: struck((row) => row.lottery) },
];

/** Only an issued receipt still in force prints or goes by email; core refuses the rest. */
const inForce = (row: Receipt) => row.kind === 'put' && row.status === 'success' && !row.inactiveAt;

const failed = (error: Error) => {
  toast({ variant: 'destructive', title: error.message });
};

const ReceiptButtons = ({
  row,
  onEmail,
}: {
  row: Receipt;
  onEmail: ((row: Receipt) => void) | null;
}) => {
  const { t } = useTranslation('tms');

  const print = useMutation(
    orpc.receipts.print.mutationOptions(
      useAfterChange([], ({ html }: { html: string }) => {
        printHtml(html).catch(failed);
      }),
    ),
  );

  if (!inForce(row)) return null;

  return (
    <div className="flex gap-1">
      <Button
        size="sm"
        variant="ghost"
        disabled={print.isPending}
        onClick={() => print.mutate({ id: row.id })}
      >
        {t('Print')}
      </Button>
      {onEmail && (
        <Button size="sm" variant="ghost" onClick={() => onEmail(row)}>
          {t('Send by email')}
        </Button>
      )}
    </div>
  );
};

const actionsColumn = (onEmail: ((row: Receipt) => void) | null): Column<Receipt> => ({
  header: 'Actions',
  cell: (row) => <ReceiptButtons row={row} onEmail={onEmail} />,
});

/** Emails an issued receipt; the address starts as the booking customer's. */
const EmailForm = ({
  receipt,
  email,
  onClose,
}: {
  receipt: Receipt;
  email: string;
  onClose: () => void;
}) => {
  const { t } = useTranslation('tms');

  const send = useMutation(
    orpc.receipts.email.mutationOptions(
      useAfterChange([], (_sent: { ok: true }) => {
        toast({ title: t('Receipt sent') });
        onClose();
      }),
    ),
  );

  return (
    <PanelSection title={t('Email the receipt')}>
      <SaveForm
        save={(form) => send.mutate({ id: receipt.id, to: text(form, 'to') })}
        error={send.error}
        pending={send.isPending}
        submit={t('Send')}
        onCancel={onClose}
      >
        <FormInput
          icon={IconMail}
          label={t('Email')}
          name="to"
          type="email"
          required
          defaultValue={email}
        />
      </SaveForm>
    </PanelSection>
  );
};

/** The booking's eBarimt receipts, which core issues for its paid payments. */
export const Receipts = ({ bookingId, email }: { bookingId: string; email: string }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const [emailing, setEmailing] = useState<Receipt | null>(null);
  const receipts = useQuery(orpc.receipts.list.queryOptions({ input: { bookingId } }));
  const onEmail = can('tms.payment.manage') ? setEmailing : null;

  if (emailing) {
    return <EmailForm receipt={emailing} email={email} onClose={() => setEmailing(null)} />;
  }

  return (
    <Section title={t('eBarimt')}>
      <DataList
        rows={receipts.data ?? []}
        pending={receipts.isPending}
        error={receipts.error}
        rowKey={(row) => row.id}
        columns={[...COLUMNS, actionsColumn(onEmail)]}
        empty={t('No receipts. erxes issues one for each paid payment when eBarimt is on.')}
      />
    </Section>
  );
};
