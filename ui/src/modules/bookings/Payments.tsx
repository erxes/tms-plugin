import { IconCoins, IconCreditCard } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, PanelSection, fromAmountInput, toAmountInput } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type Column, DataList } from '~/components/DataList.tsx';
import { FormGroup, FormInput, FormSelect } from '~/components/Forms.tsx';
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
    <PanelSection title={t('Ask to pay')}>
      {request.data ? (
        <div className="flex flex-col gap-3">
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
    </PanelSection>
  );
};

interface PaymentActions {
  onRefund?: (payment: Payment) => void;
  refundDue: number | null;
  onBuyer: (payment: Payment) => void;
}

const PaymentButtons = ({
  payment,
  onRefund,
  onBuyer,
  refundDue,
}: PaymentActions & { payment: Payment }) => {
  const { t } = useTranslation('tms');
  const refresh = useMutation(orpc.payments.refresh.mutationOptions(useAfterChange(keys)));

  return (
    <div className="flex gap-1">
      {payment.status === 'pending' && (
        <Button
          size="sm"
          variant="ghost"
          disabled={refresh.isPending}
          onClick={() => refresh.mutate({ paymentId: payment.id })}
        >
          {t('Check status')}
        </Button>
      )}
      {payment.status === 'paid' && (
        <Button size="sm" variant="ghost" onClick={() => onBuyer(payment)}>
          {t('Receipt')}
        </Button>
      )}
      {onRefund && (payment.status === 'paid' || payment.status === 'refunded') && (
        <Button size="sm" variant="outline" onClick={() => onRefund(payment)}>
          {payment.status === 'refunded' || refundDue === 0 ? t('Refund status') : t('Refund')}
        </Button>
      )}
    </div>
  );
};

const columnsOf = (currency: string): Column<Payment>[] => [
  { header: 'Requested', cell: (row) => dateTime(row.createdAt) },
  { header: 'Amount', cell: (row) => money(row.amount, currency), align: 'end' },
  { header: 'Paid', cell: (row) => money(row.paidAmount, currency), align: 'end' },
  { header: 'Refunded', cell: (row) => money(row.refundedAmount, currency), align: 'end' },
  { header: 'Status', cell: (row) => <StatusBadge status={row.status} /> },
];

const actionsColumn = (actions: PaymentActions): Column<Payment> => ({
  header: 'Actions',
  cell: (row) => <PaymentButtons payment={row} {...actions} />,
});

/** Payments run on core invoices; core reports when one is paid. */
export const Payments = ({ booking }: { booking: BookingDetail }) => {
  const { t } = useTranslation('tms');
  const { can, needs } = useAccess();
  const [requesting, setRequesting] = useState(false);
  const [recording, setRecording] = useState(false);
  const [refunding, setRefunding] = useState<Payment | null>(null);
  const [buyerOfPayment, setBuyerOfPayment] = useState<Payment | null>(null);

  const manage = can('tms.payment.manage');
  const records = can('tms.payment.record');
  const refundDue = booking.status === 'cancelled' ? booking.refundDue : null;
  const due = booking.toPay;

  if (requesting) {
    return <RequestForm booking={booking} due={due} onClose={() => setRequesting(false)} />;
  }

  if (recording) {
    return <RecordPaymentForm booking={booking} due={due} onClose={() => setRecording(false)} />;
  }

  if (buyerOfPayment) {
    return (
      <BuyerForm
        paymentId={buyerOfPayment.id}
        bookingId={booking.id}
        onClose={() => setBuyerOfPayment(null)}
      />
    );
  }

  if (refunding) {
    return (
      <RefundForm booking={booking} paymentId={refunding.id} onClose={() => setRefunding(null)} />
    );
  }

  return (
    <>
      {!needs('schedules') && <Schedule booking={booking} />}
      <Section
        title={t('Payments')}
        actions={
          due > 0 && (
            <div className="flex gap-2">
              {records && (
                <Button variant="outline" onClick={() => setRecording(true)}>
                  {t('Record payment')}
                </Button>
              )}
              {manage && <Button onClick={() => setRequesting(true)}>{t('Ask to pay')}</Button>}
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
          columns={
            manage
              ? [
                  ...columnsOf(booking.currency),
                  actionsColumn({
                    onRefund: can('tms.booking.manage') ? setRefunding : undefined,
                    onBuyer: setBuyerOfPayment,
                    refundDue,
                  }),
                ]
              : columnsOf(booking.currency)
          }
          empty={t('No payments yet')}
        />
      </Section>
      <Receipts bookingId={booking.id} email={booking.customerEmail} />
    </>
  );
};
