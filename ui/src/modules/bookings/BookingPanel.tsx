import { RecordDetails } from '~/components/RecordDetails.tsx';
import { BookingEdit, bookingEditable, BookingDetails } from './BookingDetails.tsx';
import { FormGroup } from '~/components/Forms.tsx';
import {
  IconBuildingStore,
  IconCalendarEvent,
  IconCalendarPlus,
  IconCash,
  IconCircleCheck,
  IconClock,
  IconCoins,
  IconPercentage,
  IconReceipt,
  IconReceiptRefund,
  IconTicket,
  IconUser,
} from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { type TRecordSlotProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { ContactName } from '~/components/ContactName.tsx';
import { Field, Loaded, MemberRow, PanelTitle, RecordLink, TabBody } from '~/components/Panel.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import type { BookingDetail as Booking } from '~/lib/api.ts';
import { useAccess } from '~/lib/access.tsx';
import { dateTime, day, label, money } from '~/lib/format.ts';
import { usePanelForm } from '~/lib/panelForm.ts';
import { BOOKING, DEPARTURE } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { BookingForm, isAction } from './BookingActions.tsx';
import { BookingAddons } from './BookingAddons.tsx';
import { BookingGuestAccess } from './BookingGuestAccess.tsx';
import { CancellationRequest } from './CancellationRequest.tsx';
import { Passengers } from './Passengers.tsx';
import { Payments } from './Payments.tsx';

const useBooking = (id: string) => useQuery(orpc.bookings.get.queryOptions({ input: { id } }));

export const BookingTitle = ({ contentId }: TRecordSlotProps) => (
  <PanelTitle
    query={useBooking(contentId)}
    title={(booking) => booking.number}
    status={(booking) => booking.status}
  />
);

const Summary = ({ booking }: { booking: Booking }) => {
  return (
    <>
      <Field label="Status" icon={IconCircleCheck}>
        <StatusBadge status={booking.status} />
        {booking.cancelReason}
      </Field>
      {booking.holdExpiresAt && (
        <Field label="Held until" icon={IconClock}>
          {dateTime(booking.holdExpiresAt)}
        </Field>
      )}
      <Field label="Customer" icon={IconUser}>
        <ContactName kind="customer" id={booking.customerId} name={booking.customerName} />
      </Field>
      <Field label="Departure" icon={IconCalendarEvent}>
        <RecordLink contentType={DEPARTURE} contentId={booking.departureId}>
          {`${booking.tourName} · ${booking.departureCode} · ${day(booking.startDate)}`}
        </RecordLink>
      </Field>
      <Field label="Channel" icon={IconBuildingStore}>
        {[label(booking.channel), booking.channelName, booking.agentName]
          .filter(Boolean)
          .join(' · ')}
      </Field>
      <Field label="Booked" icon={IconCalendarPlus}>
        {dateTime(booking.createdAt)}
      </Field>
      <MemberRow label="Created by" memberId={booking.createdBy} />
    </>
  );
};

const Money = ({ booking }: { booking: Booking }) => {
  const { t } = useTranslation('tms');
  const amount = (value: number) => money(value, booking.currency);
  const { price } = booking;

  return (
    <FormGroup title={t('Money')}>
      {price.lines.map((line) => (
        <Field
          key={`${line.addonId ?? line.ruleId}-${line.passengerType}-${line.label}`}
          label={
            line.labelKey === 'agreed_price'
              ? t('Agreed price · {{reference}}', { reference: line.reference ?? '' })
              : line.label || label(line.passengerType)
          }
          icon={IconReceipt}
        >
          {`${line.quantity} × ${amount(line.unitPrice)} = ${amount(line.amount)}`}
        </Field>
      ))}
      {price.discount > 0 && (
        <Field label="Discount" icon={IconPercentage}>
          {amount(price.discount)}
        </Field>
      )}
      {price.promotion && (
        <Field label="Promo code" icon={IconTicket}>
          {`${price.promotion.code} · −${amount(price.promotion.amount)}`}
        </Field>
      )}
      {price.commission > 0 && (
        <Field label="Commission" icon={IconPercentage}>
          {`${amount(price.commission)} (${price.commissionPercent}%)`}
        </Field>
      )}
      <Field label="Total" icon={IconCoins}>
        {amount(booking.totalAmount)}
      </Field>
      <Field label="Paid" icon={IconCash}>
        {amount(booking.paidAmount)}
      </Field>
      {booking.refundedAmount > 0 && (
        <Field label="Refunded" icon={IconReceiptRefund}>
          {amount(booking.refundedAmount)}
        </Field>
      )}
      {booking.refundPercent !== null && (
        <Field label="Refund share" icon={IconReceiptRefund}>
          {t('{{percent}}% of what was paid', { percent: booking.refundPercent })}
        </Field>
      )}
      {booking.refundDue > 0 ? (
        <Field label="Refund due" icon={IconReceiptRefund}>
          {amount(booking.refundDue)}
        </Field>
      ) : (
        <Field label="To pay" icon={IconCash}>
          {amount(booking.toPay)}
        </Field>
      )}
    </FormGroup>
  );
};

const BookingBody = ({ booking }: { booking: Booking }) => {
  const { t } = useTranslation('tms');
  const { form, close } = usePanelForm(BOOKING, booking.id);
  const { can } = useAccess();

  if (isAction(form)) return <BookingForm booking={booking} action={form} onDone={close} />;

  return (
    <RecordDetails
      key={booking.id}
      title={t('Booking')}
      permission="tms.booking.manage"
      available={bookingEditable(booking)}
      renderEdit={(done) => <BookingEdit booking={booking} done={done} />}
    >
      <CancellationRequest booking={booking} />
      <Summary booking={booking} />
      {booking.channelId && can('tms.booking.manage') && <BookingGuestAccess id={booking.id} />}
      <Money booking={booking} />
      <BookingDetails key={booking.updatedAt.toString()} booking={booking} />
    </RecordDetails>
  );
};

export const BookingDetail = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useBooking(contentId)}>{(booking) => <BookingBody booking={booking} />}</Loaded>
);

export const BookingPassengers = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useBooking(contentId)}>
    {(booking) => (
      <TabBody>
        <Passengers booking={booking} />
        <BookingAddons booking={booking} />
      </TabBody>
    )}
  </Loaded>
);

export const BookingPayments = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useBooking(contentId)}>
    {(booking) => (
      <TabBody>
        <Payments booking={booking} />
      </TabBody>
    )}
  </Loaded>
);
