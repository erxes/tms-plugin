import { Download, Eye, FileText } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Badge, type Tone } from '../ui/badge.tsx';
import type { BookingParts } from './bookingParts.server.ts';

const METHODS = {
  online: 'Online',
  transfer: 'Bank transfer',
  cash: 'Cash',
  other: 'Other',
} as const;

const STATUS: Record<string, { tone: Tone; label: string }> = {
  paid: { tone: 'success', label: 'Paid' },
  pending: { tone: 'warning', label: 'Waiting' },
  refunded: { tone: 'neutral', label: 'Refunded' },
  cancelled: { tone: 'neutral', label: 'Cancelled' },
  expired: { tone: 'neutral', label: 'Expired' },
  failed: { tone: 'danger', label: 'Did not go through' },
};

/** Each payment: when, how much, how, and where it stands, as core keeps the invoice. */
export const PaymentHistory = ({ history }: { history: BookingParts['history'] }) => {
  const { t } = useTranslation();

  if (!history.length) return null;

  return (
    <section aria-labelledby="history-heading" className="flex flex-col gap-3">
      <h2 id="history-heading" className="font-display text-xl font-semibold">
        {t('Payments')}
      </h2>
      <ul className="flex flex-col divide-y divide-line rounded-2xl border border-line bg-raised">
        {history.map((payment) => {
          const status = STATUS[payment.status] ?? {
            tone: 'neutral' as const,
            label: payment.status,
          };

          return (
            <li
              key={payment.id}
              className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm"
            >
              <span className="flex flex-col">
                <span className="font-semibold tabular-nums">{payment.amount}</span>
                <span className="text-muted">
                  {payment.when} · {t(METHODS[payment.method])}
                </span>
                {payment.refunded && (
                  <span className="text-muted">
                    {t('{{amount}} refunded', { amount: payment.refunded })}
                  </span>
                )}
              </span>
              <Badge tone={status.tone}>{t(status.label)}</Badge>
            </li>
          );
        })}
      </ul>
    </section>
  );
};

/**
 * The eBarimt receipts core issued for the booking, to view or keep; a returned one says so.
 * None at all when the company issues no eBarimt receipts.
 */
export const Receipts = ({
  receipts,
  base,
}: {
  receipts: BookingParts['receipts'];
  /** The booking's address, under which each receipt opens. */
  base: string;
}) => {
  const { t } = useTranslation();

  if (receipts === null) {
    return (
      <p className="text-sm text-muted">
        {t('Receipts can’t be shown right now. Try again later.')}
      </p>
    );
  }

  if (!receipts.length) return null;

  return (
    <section aria-labelledby="receipts-heading" className="flex flex-col gap-3">
      <h2 id="receipts-heading" className="font-display text-xl font-semibold">
        {t('Receipts')}
      </h2>
      <ul className="flex flex-col divide-y divide-line rounded-2xl border border-line bg-raised">
        {receipts.map((receipt) => (
          <li key={receipt.id} className="flex flex-wrap items-center gap-3 p-4 text-sm">
            <FileText aria-hidden className="size-5 shrink-0 text-brand-ink" />
            <span className="flex min-w-0 flex-1 basis-48 flex-col">
              <span className="font-mono font-semibold break-all">
                {receipt.billId ?? t('Receipt')}
              </span>
              <span className="text-muted">
                {receipt.when} · {receipt.amount}
              </span>
            </span>
            {receipt.printable ? (
              <span className="flex gap-2">
                <a
                  href={`${base}/receipts/${receipt.id}`}
                  target="_blank"
                  rel="noopener"
                  className="inline-flex items-center gap-1 rounded-full border border-line-strong px-3 py-1.5 font-medium hover:bg-sunken"
                >
                  <Eye aria-hidden className="size-4" />
                  {t('View')}
                </a>
                <a
                  href={`${base}/receipts/${receipt.id}?download=1`}
                  download
                  className="inline-flex items-center gap-1 rounded-full border border-line-strong px-3 py-1.5 font-medium hover:bg-sunken"
                >
                  <Download aria-hidden className="size-4" />
                  {t('Download')}
                </a>
              </span>
            ) : (
              <Badge>{receipt.returned ? t('Returned') : t('Not issued yet')}</Badge>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
};
