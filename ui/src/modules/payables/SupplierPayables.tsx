import { useQuery } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { fileUrl } from '@/tours/pictures/upload.tsx';
import { ErrorText, Section } from '~/components/Page.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Departure } from '~/lib/api.ts';
import { day, label, money } from '~/lib/format.ts';
import { DEPARTURE, detailPath } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import {
  actionLabel,
  type Payable,
  type PayableAction,
  PayableTransitionForm,
  SupplierPaymentForm,
} from './PayableEditor.tsx';

const Evidence = ({ id }: { id: string }) => {
  const { t } = useTranslation('tms');

  return (
    <a className="underline" href={`${fileUrl(id)}?download=1`}>
      {t('Download attachment')}
    </a>
  );
};

const PaymentHistory = ({ row }: { row: Payable }) => {
  const { t } = useTranslation('tms');

  const history = useQuery(
    orpc.supplierPayables.listPayments.queryOptions({ input: { id: row.id } }),
  );

  return (
    <>
      <ErrorText error={history.error} />
      {history.isPending && <output>{t('Loading…')}</output>}
      <ul className="grid gap-2">
        {history.data?.map((payment) => (
          <li key={payment.id} className="grid min-w-0 gap-1 rounded-md border p-2 text-sm">
            <span className="wrap-anywhere">
              {day(payment.paidOn)} · {label(payment.method)} · {payment.reference}
            </span>
            <span>
              {money(payment.amount, row.currency)} ·{' '}
              {money(payment.convertedAmount, row.tourCurrency)}
            </span>
            <span>
              {t('Rate ({{to}} per 1 {{from}})', { to: row.tourCurrency, from: row.currency })}{' '}
              {payment.exchangeRate}
            </span>
            {payment.evidenceFileId && <Evidence id={payment.evidenceFileId} />}
          </li>
        ))}
      </ul>
    </>
  );
};

const PayableValues = ({ row }: { row: Payable }) => {
  const { t } = useTranslation('tms');

  const values = [
    { label: t('Agreed supplier amount'), value: money(row.amount, row.currency) },
    { label: t('Supplier payments recorded'), value: money(row.paidAmount, row.currency) },
    {
      label: t('Remaining supplier balance'),
      value: row.state === 'cancelled' ? '—' : money(row.remainingAmount, row.currency),
    },
    {
      label: t('Agreed amount in tour currency'),
      value: money(row.convertedAmount, row.tourCurrency),
    },
    {
      label: t('Balance in tour currency'),
      value: row.state === 'cancelled' ? '—' : money(row.convertedRemaining, row.tourCurrency),
    },
    {
      label: t('Rate ({{to}} per 1 {{from}})', { to: row.tourCurrency, from: row.currency }),
      value: row.exchangeRate,
    },
  ];

  return (
    <dl className="grid gap-2 sm:grid-cols-2 text-sm">
      {values.map(({ label: title, value }) => (
        <div key={title} className="grid min-w-0 gap-1">
          <dt className="text-muted-foreground">{title}</dt>
          <dd className="font-medium wrap-anywhere">{value}</dd>
        </div>
      ))}
    </dl>
  );
};

const PayableCard = ({ row }: { row: Payable }) => {
  const { t } = useTranslation('tms');
  const { can, readOnly } = useAccess();
  const approve = can('tms.cost.approve') && !readOnly;
  const actions: PayableAction[] = [];
  const [editor, setEditor] = useState<{ action: PayableAction; row: Payable } | null>(null);
  const [history, setHistory] = useState(false);

  if (row.state === 'draft' && approve) actions.push('approve');

  if (row.state === 'approved' && row.remainingAmount > 0 && !readOnly) {
    if (can('tms.payment.record')) actions.push('record');

    if (can('tms.cost.manage')) actions.push('dispute');
  }

  if (row.state === 'disputed' && approve) actions.push('release');

  if (approve && row.state !== 'cancelled' && !row.paidAmount) actions.push('cancel');

  return (
    <li className="grid min-w-0 gap-3 rounded-lg border p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="font-medium wrap-anywhere">
            {row.supplierName} · {row.invoiceReference}
          </h3>
          <p className="text-sm text-muted-foreground">
            {t('Payable due date')} · {day(row.dueDate)}
          </p>
        </div>
        <StatusBadge status={row.status} />
      </div>
      <PayableValues row={row} />
      {row.reason && <p className="text-sm wrap-anywhere">{row.reason}</p>}
      <div className="flex flex-wrap gap-3 text-sm">
        <Link
          className="underline"
          to={`${detailPath(DEPARTURE)(row.departureId)}?tab=readiness&commitment=${encodeURIComponent(row.commitmentId)}`}
        >
          {t('Open source supplier commitment')}
        </Link>
        {row.evidenceFileId && <Evidence id={row.evidenceFileId} />}
      </div>
      {editor ? (
        editor.action === 'record' ? (
          <SupplierPaymentForm payable={editor.row} close={() => setEditor(null)} />
        ) : (
          <PayableTransitionForm
            payable={editor.row}
            action={editor.action}
            close={() => setEditor(null)}
          />
        )
      ) : (
        <div className="flex flex-wrap gap-2">
          {actions.map((action) => (
            <Button
              key={action}
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setEditor({ action, row })}
            >
              {t(actionLabel(action))}
            </Button>
          ))}
          {row.paidAmount > 0 && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              aria-expanded={history}
              onClick={() => setHistory(!history)}
            >
              {t('Supplier payment history')}
            </Button>
          )}
        </div>
      )}
      {history && <PaymentHistory row={row} />}
    </li>
  );
};

export const SupplierPayables = ({ departure }: { departure: Departure }) => {
  const { t } = useTranslation('tms');

  const payables = useQuery(
    orpc.supplierPayables.list.queryOptions({ input: { departureId: departure.id } }),
  );

  return (
    <Section title={t('Supplier payables')}>
      <p className="text-sm text-muted-foreground">
        {t('Draft payables from fully confirmed supplier commitments with an agreed amount.')}
      </p>
      <Link
        className="text-sm underline"
        to={`${detailPath(DEPARTURE)(departure.id)}?tab=readiness`}
      >
        {t('Review supplier commitments')}
      </Link>
      <ErrorText error={payables.error} />
      {payables.isPending && <output>{t('Loading…')}</output>}
      {payables.data?.length === 0 && <p className="text-sm">{t('No supplier payables yet')}</p>}
      <ul className="grid gap-3">
        {payables.data?.map((row) => (
          <PayableCard key={row.id} row={row} />
        ))}
      </ul>
    </Section>
  );
};
