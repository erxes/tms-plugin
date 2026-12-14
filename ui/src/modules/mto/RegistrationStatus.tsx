import { IconBuildingBank, IconExternalLink, IconPencil, IconRefresh } from '@tabler/icons-react';
import { Alert, Button, buttonVariants, Card, cn, formatter, Spinner } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { CopyButton } from '~/components/CopyButton.tsx';
import { dateTime, day } from '~/lib/format.ts';
import { ApprovalSteps, inApproval } from './ApprovalSteps.tsx';
import type { RegistrationPage } from './form/model.ts';

type Review = NonNullable<RegistrationPage['review']>;

const DOTS: Record<string, string> = {
  draft: 'bg-muted-foreground',
  admin_pending: 'bg-info',
  ceo_pending: 'bg-info',
  payment_pending: 'bg-warning',
  active: 'bg-success',
  expired: 'bg-destructive',
  materials_ended: 'bg-warning',
  suspended: 'bg-destructive',
  rejected: 'bg-destructive',
};

const useStatusText = () => {
  const { t } = useTranslation('tms');

  return (status: string) => {
    switch (status) {
      case 'draft':
        return t('Not sent yet');
      case 'admin_pending':
      case 'ceo_pending':
        return t('Under review');
      case 'payment_pending':
        return t('Waiting for payment');
      case 'active':
        return t('Active member');
      case 'expired':
        return t('Expired');
      case 'materials_ended':
        return t('Documents expired');
      case 'suspended':
        return t('Suspended');
      case 'rejected':
        return t('Rejected');
      default:
        return status;
    }
  };
};

const usePaymentText = () => {
  const { t } = useTranslation('tms');

  return (status: string) => {
    switch (status) {
      case 'paid':
        return t('Paid online');
      case 'manual_verified':
        return t('Paid by transfer');
      default:
        return t('Not paid');
    }
  };
};

const Item = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex min-w-0 flex-col gap-1">
    <dt className="text-xs text-muted-foreground">{label}</dt>
    <dd className="min-w-0 text-sm font-medium wrap-break-word">{children}</dd>
  </div>
);

const tugrik = (amount: number, language: string) => `${formatter(language).number(amount)} ₮`;

const BankTransfer = ({ bank }: { bank: RegistrationPage['bank'] }) => {
  const { t } = useTranslation('tms');

  return (
    <Alert>
      <IconBuildingBank />
      <Alert.Title>{t('Pay by bank transfer')}</Alert.Title>
      <Alert.Description>
        <dl className="mb-2 grid gap-3 sm:grid-cols-2">
          <Item label={t('Bank')}>{bank.bank}</Item>
          <Item label={t('Account name')}>{bank.accountName}</Item>
          <Item label={t('Account number')}>
            <span className="inline-flex items-center gap-1">
              {bank.accountNumber}
              <CopyButton value={bank.accountNumber} variant="ghost" />
            </span>
          </Item>
          {bank.iban && <Item label={t('IBAN')}>{bank.iban}</Item>}
        </dl>
        <p>
          {t(
            'mto-transfer-description',
            'In the transfer description write: "Company name + Registration number".',
          )}
        </p>
      </Alert.Description>
    </Alert>
  );
};

const OnlinePayment = ({ payment }: { payment: NonNullable<Review['payment']> }) => {
  const { t } = useTranslation('tms');

  return (
    <div className="flex flex-wrap items-center gap-4">
      {payment.qrImage && (
        <img
          src={payment.qrImage}
          alt={t('Payment QR code')}
          className="size-32 rounded-md border bg-white p-1"
        />
      )}
      <div className="flex flex-col gap-2">
        {payment.paymentUrl && (
          <a
            href={payment.paymentUrl}
            target="_blank"
            rel="noreferrer"
            className={buttonVariants({ className: 'self-start' })}
          >
            <IconExternalLink />
            {t('Pay online')}
          </a>
        )}
        <p className="text-xs text-muted-foreground">
          {t('Open until {{time}}', { time: dateTime(payment.expiresAt) })}
        </p>
      </div>
    </div>
  );
};

const Alerts = ({ review, onFix }: { review: Review | null; onFix: () => void }) => {
  const { t } = useTranslation('tms');

  return (
    <>
      {review?.status === 'rejected' && (
        <Alert variant="destructive">
          <Alert.Title>{t('MTO sent your registration back')}</Alert.Title>
          <Alert.Description>
            {review.rejectionReason && <p>{review.rejectionReason}</p>}
            <Button variant="outline" size="sm" className="mt-2" onClick={onFix}>
              <IconPencil />
              {t('Fix and send again')}
            </Button>
          </Alert.Description>
        </Alert>
      )}
      {review?.renewalForm === 'due' && (
        <Alert variant="warning">
          <Alert.Title>{t('Your yearly renewal is due')}</Alert.Title>
          <Alert.Description>
            {t('Fill the renewal form below and send it to MTO.')}
          </Alert.Description>
        </Alert>
      )}
    </>
  );
};

export const RegistrationStatus = ({
  page,
  refreshing,
  onRefresh,
  onFix,
}: {
  page: RegistrationPage;
  refreshing: boolean;
  onRefresh: () => void;
  onFix: () => void;
}) => {
  const { t, i18n } = useTranslation('tms');
  const statusText = useStatusText();
  const paymentText = usePaymentText();
  const { registration, review, fee } = page;
  const status = review?.status ?? (registration.status === 'draft' ? 'draft' : 'admin_pending');

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-lg font-semibold">
        {registration.companyName ?? t('Membership registration')}
      </h1>
      <Card>
        <Card.Header>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Card.Title>{t('Registration status')}</Card.Title>
            <Button variant="outline" size="sm" disabled={refreshing} onClick={onRefresh}>
              {refreshing ? <Spinner size="sm" /> : <IconRefresh />}
              {t('Refresh')}
            </Button>
          </div>
        </Card.Header>
        <Card.Content>
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Item label={t('Status')}>
              <span className="inline-flex items-center gap-2">
                <span
                  aria-hidden
                  className={cn('size-2 rounded-full', DOTS[status] ?? 'bg-muted-foreground')}
                />
                {statusText(status)}
              </span>
            </Item>
            <Item label={t('Payment')}>{paymentText(review?.paymentStatus ?? 'unpaid')}</Item>
            <Item label={t('Registered on')}>{day(registration.createdAt)}</Item>
            <Item label={t('Membership valid until')}>
              {review?.membershipValidUntil ? day(review.membershipValidUntil) : '—'}
            </Item>
            {fee && (
              <Item label={t('Joining fee')}>
                {tugrik(review?.joiningFee ?? fee.joining, i18n.language)}
              </Item>
            )}
            {fee && !fee.oneTime && (
              <Item label={t('Annual fee')}>{tugrik(fee.annual, i18n.language)}</Item>
            )}
          </dl>
        </Card.Content>
      </Card>
      <Alerts review={review} onFix={onFix} />
      {inApproval(status) ? (
        <ApprovalSteps
          status={status}
          payment={
            <>
              {review?.payment && <OnlinePayment payment={review.payment} />}
              {fee && <BankTransfer bank={page.bank} />}
            </>
          }
        />
      ) : (
        review?.payment && <OnlinePayment payment={review.payment} />
      )}
    </div>
  );
};
