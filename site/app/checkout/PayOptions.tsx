import { Building2, CreditCard, ExternalLink } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useFetcher } from 'react-router';
import { Button } from '../ui/button.tsx';
import { CopyButton } from '../ui/copy.tsx';
import type { BookingView } from './bookingView.server.ts';
import type { PayAnswer } from './pay.server.ts';
import { ProblemNote } from './ProblemNote.tsx';
import { CompanyContact } from '../layout/CompanyContact.tsx';

type Part = 'deposit' | 'balance';

const JSON_POST = { method: 'post', encType: 'application/json' } as const;

/** The invoice TMS opened at core: a QR code, the payment page, and bank apps' links. */
const OnlineInvoice = ({
  online,
}: {
  online: Extract<PayAnswer, { online: unknown }>['online'];
}) => {
  const { t } = useTranslation();

  return (
    <div className="flex flex-col gap-4 rounded-2xl bg-sunken p-5">
      <p className="font-semibold">{t('Pay {{amount}}', { amount: online.amount })}</p>
      {online.qrImage && (
        <img
          src={online.qrImage}
          alt={t('QR code to pay {{amount}}', { amount: online.amount })}
          className="size-56 self-center rounded-xl bg-on-photo p-2"
        />
      )}
      {online.shortUrl && (
        <a
          href={online.shortUrl}
          className="inline-flex items-center gap-2 font-medium text-brand-ink underline underline-offset-4"
        >
          <ExternalLink aria-hidden className="size-4" />
          {t('Open the payment page')}
        </a>
      )}
      {online.links.length > 0 && (
        <ul
          aria-label={t('Pay in your bank’s app')}
          className="grid grid-cols-2 gap-2 sm:grid-cols-3"
        >
          {online.links.map((link) => (
            <li key={link.link}>
              <a
                href={link.link}
                className="flex h-full items-center gap-2 rounded-xl border border-line bg-raised p-2 text-sm hover:bg-surface"
              >
                {link.logo && <img src={link.logo} alt="" className="size-7 shrink-0 rounded-md" />}
                <span className="min-w-0 truncate">{link.name}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-muted">
        {t('The booking shows paid once the payment reaches the company, not when the page opens.')}
      </p>
    </div>
  );
};

/** The company's bank account, with the amount and the reference to write in the transfer. */
const Transfer = ({
  transfer,
}: {
  transfer: Extract<PayAnswer, { transfer: unknown }>['transfer'];
}) => {
  const { t } = useTranslation();

  // Each row: its label, what it shows, and what a copy takes (none for the bank's name).
  const rows: [string, string, string | null][] = [
    [t('Bank'), transfer.bankName, null],
    [t('Account number'), transfer.accountNumber, transfer.accountNumber],
    [t('Account holder'), transfer.recipient, transfer.recipient],
    [t('Amount'), `${transfer.amount} (${transfer.currency})`, transfer.plainAmount],
    [t('Payment reference'), transfer.reference, transfer.reference],
  ];

  return (
    <div className="flex flex-col gap-3 rounded-2xl bg-sunken p-5">
      <dl className="grid gap-2 text-sm sm:grid-cols-2">
        {rows.map(([label, value, copied]) => (
          <div key={label}>
            <dt className="text-muted">{label}</dt>
            <dd className="flex items-center gap-1 font-mono font-semibold break-all">
              {value}
              {copied && <CopyButton value={copied} label={label} />}
            </dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-muted">
        {t(
          'Write the reference in the transfer note. The company checks the transfer and then shows the booking paid.',
        )}
      </p>
    </div>
  );
};

const PartChoice = ({
  booking,
  part,
  onPart,
}: {
  booking: BookingView;
  part: Part;
  onPart: (part: Part) => void;
}) => {
  const { t } = useTranslation();

  if (!booking.deposit) return null;

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm font-medium">{t('How much to pay now')}</legend>
      {(
        [
          ['deposit', t('The deposit: {{amount}}', { amount: booking.deposit })],
          ['balance', t('Everything left: {{amount}}', { amount: booking.toPayText })],
        ] as const
      ).map(([value, label]) => (
        <label
          key={value}
          className="flex cursor-pointer items-center gap-3 rounded-xl border border-line p-3 text-sm has-checked:border-brand-ink"
        >
          <input
            type="radio"
            name="part"
            value={value}
            checked={part === value}
            onChange={() => onPart(value)}
            className="size-4 accent-brand"
          />
          {label}
        </label>
      ))}
    </fieldset>
  );
};

/**
 * How to pay what is left: the payment accounts and bank transfer the company offers on this
 * site, and nothing it doesn't. TMS opens one invoice per part, so pressing again shows it again.
 */
export const PayOptions = ({
  booking,
  ways,
}: {
  booking: BookingView;
  ways: { gateways: { id: string; name: string }[]; bankTransfer: boolean };
}) => {
  const { t } = useTranslation();
  // An invoice asks for what was left then: once a payment lands, the page starts over.
  const fetcher = useFetcher<PayAnswer>({ key: `pay:${booking.id}:${booking.toPay}` });
  const [chosen, setChosen] = useState<Part>('deposit');
  const part = booking.deposit ? chosen : 'balance';
  const busy = fetcher.state !== 'idle';
  const answer = fetcher.data;

  if (!ways.gateways.length && !ways.bankTransfer) {
    return (
      <div className="flex flex-col gap-1 rounded-2xl bg-sunken p-5 text-sm">
        <p className="font-semibold">{t('Paying online isn’t available')}</p>
        <p className="text-muted">
          {t(
            'This website takes no payment for this booking. Pay the company directly and quote your reference.',
          )}
        </p>
        <CompanyContact />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <PartChoice booking={booking} part={part} onPart={setChosen} />
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        {ways.gateways.map((gateway) => (
          <Button
            key={gateway.id}
            type="button"
            variant="accent"
            disabled={busy}
            onClick={() =>
              void fetcher.submit({ intent: 'pay', part, gatewayId: gateway.id }, JSON_POST)
            }
          >
            <CreditCard aria-hidden className="size-4" />
            {t('Pay with {{name}}', { name: gateway.name })}
          </Button>
        ))}
        {ways.bankTransfer && (
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => void fetcher.submit({ intent: 'transfer', part }, JSON_POST)}
          >
            <Building2 aria-hidden className="size-4" />
            {t('Pay by bank transfer')}
          </Button>
        )}
      </div>
      {busy && <output className="text-sm text-muted">{t('Asking the company’s bank…')}</output>}
      {answer?.ok === false && <ProblemNote problem={answer.problem} />}
      {answer && 'online' in answer && <OnlineInvoice online={answer.online} />}
      {answer && 'transfer' in answer && <Transfer transfer={answer.transfer} />}
    </div>
  );
};
