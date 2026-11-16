import { IconTicket } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { ContactName } from '../components/ContactName.tsx';
import { type Column, DataList } from '../components/DataList.tsx';
import { ErrorText, Page, Section, Stat } from '../components/Page.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import type { BookingDetail } from '../lib/api.ts';
import { dateTime, day, label, money } from '../lib/format.ts';
import { orpc } from '../orpc.ts';
import { BookingActions } from './BookingActions.tsx';
import { Passengers } from './Passengers.tsx';
import { Payments } from './Payments.tsx';

type Line = BookingDetail['price']['lines'][number];

const lineColumns = (currency: string): Column<Line>[] => [
  { header: 'Price', cell: (row) => row.label || label(row.passengerType) },
  { header: 'Quantity', cell: (row) => row.quantity },
  { header: 'Unit price', cell: (row) => money(row.unitPrice, currency) },
  { header: 'Amount', cell: (row) => money(row.amount, currency) },
];

const Figures = ({ booking }: { booking: BookingDetail }) => {
  const { t } = useTranslation('tms');
  const amount = (value: number) => money(value, booking.currency);

  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      <Stat
        label={t('Status')}
        value={<StatusBadge status={booking.status} />}
        hint={
          booking.holdExpiresAt
            ? t('Seats held until {{at}}', { at: dateTime(booking.holdExpiresAt) })
            : booking.cancelReason
        }
      />
      <Stat
        label={t('Total')}
        value={amount(booking.totalAmount)}
        hint={
          booking.depositAmount
            ? t('Deposit {{amount}}', { amount: amount(booking.depositAmount) })
            : undefined
        }
      />
      <Stat
        label={t('Paid')}
        value={amount(booking.paidAmount)}
        hint={
          booking.refundedAmount
            ? t('Refunded {{amount}}', { amount: amount(booking.refundedAmount) })
            : undefined
        }
      />
      {booking.refundDue > 0 ? (
        <Stat label={t('Refund due')} value={amount(booking.refundDue)} />
      ) : (
        <Stat label={t('To pay')} value={amount(booking.toPay)} />
      )}
    </div>
  );
};

const Contact = ({ booking }: { booking: BookingDetail }) => {
  const { t } = useTranslation('tms');

  return (
    <dl className="grid gap-x-6 gap-y-2 text-sm md:grid-cols-4">
      <dt className="text-muted-foreground">{t('Departure')}</dt>
      <dd className="md:col-span-3">
        <Link to={`/tms/departures/${booking.departureId}`} className="font-medium hover:underline">
          {`${booking.tourName} · ${booking.departureCode} · ${day(booking.startDate)}`}
        </Link>
      </dd>
      <dt className="text-muted-foreground">{t('Customer')}</dt>
      <dd className="flex flex-wrap items-center gap-2 md:col-span-3">
        <ContactName kind="customer" id={booking.customerId} name={booking.customerName} />
        {[booking.customerPhone, booking.customerEmail].filter(Boolean).join(' · ')}
      </dd>
      <dt className="text-muted-foreground">{t('Channel')}</dt>
      <dd className="md:col-span-3">
        {[label(booking.channel), booking.channelName, booking.agentName, booking.externalReference]
          .filter(Boolean)
          .join(' · ')}
      </dd>
      {booking.notes && <dt className="text-muted-foreground">{t('Notes')}</dt>}
      {booking.notes && <dd className="whitespace-pre-wrap md:col-span-3">{booking.notes}</dd>}
    </dl>
  );
};

const PriceLines = ({ booking }: { booking: BookingDetail }) => {
  const { t } = useTranslation('tms');
  const { price, currency } = booking;

  return (
    <Section title={t('Price')}>
      <DataList
        rows={price.lines}
        rowKey={(row) => `${row.ruleId}-${row.passengerType}-${row.label}`}
        columns={lineColumns(currency)}
        empty={t('No price lines')}
      />
      <p className="text-sm text-muted-foreground">
        {t(
          'Subtotal {{subtotal}}, discount {{discount}}, commission {{commission}} ({{percent}}%)',
          {
            subtotal: money(price.subtotal, currency),
            discount: money(price.discount, currency),
            commission: money(price.commission, currency),
            percent: price.commissionPercent,
          },
        )}
      </p>
    </Section>
  );
};

/** One booking: who travels, what it costs, what is paid and what happens next. */
export const BookingPage = () => {
  const { t } = useTranslation('tms');
  const { id = '' } = useParams();
  const booking = useQuery(orpc.bookings.get.queryOptions({ input: { id } }));
  const data = booking.data;

  return (
    <Page
      icon={IconTicket}
      crumbs={[{ label: t('Bookings'), to: '/tms/bookings' }, { label: data?.number ?? '…' }]}
      actions={data && <BookingActions booking={data} />}
    >
      <div className="flex flex-col gap-6 p-4">
        <ErrorText error={booking.error} />
        {data && (
          <>
            <Figures booking={data} />
            <Contact booking={data} />
            <Passengers booking={data} />
            <PriceLines booking={data} />
            <Payments booking={data} />
          </>
        )}
      </div>
    </Page>
  );
};
