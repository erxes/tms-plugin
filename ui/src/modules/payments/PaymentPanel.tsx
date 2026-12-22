import { RecordDetails } from '~/components/RecordDetails.tsx';
import {
  IconArrowBackUp,
  IconCalendar,
  IconCalendarEvent,
  IconCircleCheck,
  IconCoins,
  IconCreditCard,
  IconMap,
  IconReceiptRefund,
  IconTicket,
  IconUser,
} from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { type TRecordSlotProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Field, Loaded, PanelTitle, RecordLink } from '~/components/Panel.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import type { Outputs } from '~/lib/api.ts';
import { dateTime, day, money } from '~/lib/format.ts';
import { BOOKING } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { LatestRefund } from './PaymentsPage.tsx';

type Payment = Outputs['payments']['get'];

const usePayment = (id: string) => useQuery(orpc.payments.get.queryOptions({ input: { id } }));

export const PaymentTitle = ({ contentId }: TRecordSlotProps) => (
  <PanelTitle
    query={usePayment(contentId)}
    title={(payment) => `${payment.bookingNumber} · ${money(payment.amount, payment.currency)}`}
    status={(payment) => payment.status}
  />
);

/** An amount in the booking's currency, or nothing when there is none. */
const amountOf = (payment: Payment, amount: number) =>
  amount ? money(amount, payment.currency) : '';

/** One invoice: what it asked, what came in and went back, and the booking it is for. */
const PaymentBody = ({ payment }: { payment: Payment }) => {
  const { t } = useTranslation('tms');

  return (
    <RecordDetails title={t('Payment')}>
      <Field label="Booking" icon={IconTicket}>
        <RecordLink contentType={BOOKING} contentId={payment.bookingId}>
          {payment.bookingNumber}
        </RecordLink>
      </Field>
      <Field label="Traveller" icon={IconUser}>
        {payment.customerName}
      </Field>
      <Field label="Departure" icon={IconCalendarEvent}>
        {`${payment.departureCode} · ${day(payment.startDate)}`}
      </Field>
      <Field label="Tour" icon={IconMap}>
        {payment.tourName}
      </Field>
      <Field label="Status" icon={IconCircleCheck}>
        <StatusBadge status={payment.status} />
      </Field>
      <Field label="Amount" icon={IconCoins}>
        {amountOf(payment, payment.amount)}
      </Field>
      <Field label="Paid" icon={IconCreditCard}>
        {amountOf(payment, payment.paidAmount)}
      </Field>
      <Field label="Refunded" icon={IconArrowBackUp}>
        {amountOf(payment, payment.refundedAmount)}
      </Field>
      <Field label="Refund status" icon={IconReceiptRefund}>
        <LatestRefund status={payment.refundStatus} />
      </Field>
      <Field label="Created" icon={IconCalendar}>
        {dateTime(payment.createdAt)}
      </Field>
    </RecordDetails>
  );
};

export const PaymentDetail = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={usePayment(contentId)}>{(payment) => <PaymentBody payment={payment} />}</Loaded>
);
