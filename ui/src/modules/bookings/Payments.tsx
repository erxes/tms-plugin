import {
  IconCoins,
  IconCreditCard,
  IconReceipt,
  IconReceiptRefund,
  IconRefresh,
} from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, fromAmountInput, toAmountInput } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type Column, DataList } from '~/components/DataList.tsx';
import { FormGroup, FormInput, FormSelect } from '~/components/Forms.tsx';
import { RowMenu } from '~/components/RowMenu.tsx';
import { FormSheet } from '~/components/FormSheet.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import { Section } from '~/components/Page.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { BookingDetail, Outputs } from '~/lib/api.ts';
import { text } from '~/lib/form.ts';
import { dateTime, money } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { Receipts } from './Receipts.tsx';
import { RecordPaymentForm } from './RecordPaymentForm.tsx';
import { Schedule } from './Schedule.tsx';
import { RefundForm } from './RefundForm.tsx';
import { BuyerFields, BuyerForm, buyerOf } from './TaxBuyer.tsx';

type Payment = BookingDetail['payments'][number];

type Link = Outputs['payments']['request'];

const keys = [orpc.bookings.key(), orpc.receipts.key()];

/** Where the customer pays: the QR code, the short link and each provider's link. */
const PayLink = ({ link }: { link: Link }) => {
  const { t } = useTranslation('tms');

  return (
    <div className="flex flex-col gap-3">
      {link.qrImage && <img src={link.qrImage} alt={t('QR code to pay')} className="size-48" />}
      {link.shortUrl && (
        <a
          href={link.shortUrl}
          target="_blank"
          rel="noreferrer"
          className="text-sm font-medium break-all hover:underline"
        >
          {link.shortUrl}
        </a>
      )}
      {link.links.map((provider) => (
        <a
          key={provider.link}
          href={provider.link}
          target="_blank"
          rel="noreferrer"
          className="text-sm hover:underline"
        >
          {provider.name}
        </a>
      ))}
    </div>
  );
};

const RequestForm = ({
  booking,
  due,
  onClose,
}: {
  booking: BookingDetail;
  due: number;
  onClose: () => void;
}) => {
  const { t } = useTranslation('tms');
  const request = useMutation(orpc.payments.request.mutationOptions(useAfterChange(keys)));

  const gateways = useQuery(
    orpc.payments.gateways.queryOptions({ input: { bookingId: booking.id } }),
  ).data;

  return (
    <FormSheet title={t('Ask to pay')} onClose={onClose}>
      {request.data ? (
        <div className="flex flex-col gap-3 overflow-y-auto p-3">
          <PayLink link={request.data} />
          <div>
            <Button variant="outline" onClick={onClose}>
              {t('Done')}
            </Button>
          </div>
        </div>
      ) : (
        <SaveForm
          save={(form) =>
            request.mutate({
              bookingId: booking.id,
              amount: fromAmountInput(text(form, 'amount'), booking.currency) || undefined,
              gatewayId: text(form, 'gatewayId') || undefined,
              ...buyerOf(form),
            })
          }
          error={request.error}
          pending={request.isPending}
          submit={t('Make payment link')}
          onCancel={onClose}
        >
          <FormGroup title={t('Payment details')}>
            <FormInput
              icon={IconCoins}
              label={t('Amount')}
              name="amount"
              hint={t('In {{currency}}.', { currency: booking.currency })}
              required
              type="number"
              step="any"
              min={0}
              defaultValue={toAmountInput(due, booking.currency)}
            />
            {gateways && gateways.length > 1 && (
              <FormSelect
                icon={IconCreditCard}
                label={t('Payment account')}
                name="gatewayId"
                options={gateways.map((gateway) => gateway.id)}
                names={Object.fromEntries(
                  gateways.map((gateway) => [gateway.id, `${gateway.name} · ${gateway.kind}`]),
                )}
                required
              />
            )}
          </FormGroup>
          <FormGroup title={t('Receipt')}>
            <BuyerFields />
          </FormGroup>
        </SaveForm>
      )}
    </FormSheet>
  );
};

const PaymentMenu = ({
  payment,
  refundDue,
  onRefund,
  onBuyer,
}: {
  payment: Payment;
  refundDue: number | null;
  onRefund?: () => void;
  onBuyer: () => void;
}) => {
  const { t } = useTranslation('tms');
  const refresh = useMutation(orpc.payments.refresh.mutationOptions(useAfterChange(keys)));
  const refunded = payment.status === 'refunded';

  return (
    <RowMenu
      items={[
        {
          label: t('Check status'),
          icon: IconRefresh,
          shown: payment.status === 'pending',
          run: () => refresh.mutate({ paymentId: payment.id }),
        },
        {
          label: t('Receipt'),
          icon: IconReceipt,
          shown: payment.status === 'paid',
          run: onBuyer,
        },
        {
          label: refunded || refundDue === 0 ? t('Refund status') : t('Refund'),
          icon: IconReceiptRefund,
          shown: onRefund !== undefined && (payment.status === 'paid' || refunded),
          run: () => onRefund?.(),
        },
      ]}
    />
  );
};

const columnsOf = (currency: string): Column<Payment>[] => [
  { header: 'Requested', cell: (row) => dateTime(row.createdAt) },
  { header: 'Amount', cell: (row) => money(row.amount, currency), align: 'end' },
  { header: 'Paid', cell: (row) => money(row.paidAmount, currency), align: 'end' },
  { header: 'Refunded', cell: (row) => money(row.refundedAmount, currency), align: 'end' },
  { header: 'Status', cell: (row) => <StatusBadge status={row.status} /> },
];

type Form = 'request' | 'record' | { kind: 'refund' | 'buyer'; payment: Payment };

const PaymentForm = ({
  form,
  booking,
  onClose,
}: {
  form: Form;
  booking: BookingDetail;
  onClose: () => void;
}) => {
  if (form === 'request') {
    return <RequestForm booking={booking} due={booking.toPay} onClose={onClose} />;
  }

  if (form === 'record') {
    return <RecordPaymentForm booking={booking} due={booking.toPay} onClose={onClose} />;
  }

  return form.kind === 'buyer' ? (
    <BuyerForm paymentId={form.payment.id} bookingId={booking.id} onClose={onClose} />
  ) : (
    <RefundForm booking={booking} paymentId={form.payment.id} onClose={onClose} />
  );
};

/** Payments run on core invoices; core reports when one is paid. */
export const Payments = ({ booking }: { booking: BookingDetail }) => {
  const { t } = useTranslation('tms');
  const { can, needs } = useAccess();
  const [form, setForm] = useState<Form | null>(null);

  const manage = can('tms.payment.manage');
  const records = can('tms.payment.record');
  const refundDue = booking.status === 'cancelled' ? booking.refundDue : null;
  const due = booking.toPay;

  return (
    <>
      {!needs('schedules') && <Schedule booking={booking} />}
      <Section
        title={t('Payments')}
        actions={
          due > 0 && (
            <div className="flex gap-2">
              {records && (
                <Button variant="outline" onClick={() => setForm('record')}>
                  {t('Record payment')}
                </Button>
              )}
              {manage && <Button onClick={() => setForm('request')}>{t('Ask to pay')}</Button>}
            </div>
          )
        }
      >
        {refundDue !== null && (
          <p className="text-sm">
            {t('Refunds completed')}: {money(booking.refundedAmount, booking.currency)}
            {' · '}
            {t('Refund due')}: {money(refundDue, booking.currency)}
          </p>
        )}
        <DataList
          rows={booking.payments}
          rowKey={(row) => row.id}
          renderMenu={
            manage
              ? (row) => (
                  <PaymentMenu
                    payment={row}
                    refundDue={refundDue}
                    onRefund={
                      can('tms.booking.manage')
                        ? () => setForm({ kind: 'refund', payment: row })
                        : undefined
                    }
                    onBuyer={() => setForm({ kind: 'buyer', payment: row })}
                  />
                )
              : undefined
          }
          columns={columnsOf(booking.currency)}
          empty={t('No payments yet')}
        />
      </Section>
      <Receipts bookingId={booking.id} email={booking.customerEmail} />
      {form && <PaymentForm form={form} booking={booking} onClose={() => setForm(null)} />}
    </>
  );
};
