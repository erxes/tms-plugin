import {
  IconDiscount,
  IconFileInvoice,
  IconList,
  IconMessageQuestion,
  IconShare,
  IconTicket,
  IconUsers,
  IconWallet,
} from '@tabler/icons-react';
import type { IUIConfig } from 'erxes-ui';
import { RECORD_CONTACTS } from '~/lib/recordContacts.ts';
import { booking, channel, dataFieldsOf, enquiry, later, promotion } from '~/lib/configSlots.ts';
import { BOOKING, CHANNEL, ENQUIRY, detailPath, PROMOTION, timelineOf } from '~/lib/records.ts';

/** The records TMS sells through: enquiries, bookings, channels and promo codes. */
export const SALES_RECORD_TYPES: NonNullable<IUIConfig['recordTypes']> = [
  {
    contentType: ENQUIRY,
    title: 'Enquiry',
    icon: IconMessageQuestion,
    detailPath: detailPath(ENQUIRY),
    Title: later(async () => (await enquiry()).EnquiryTitle),
    Actions: later(async () => (await enquiry()).EnquiryActions),
    Detail: later(async () => (await enquiry()).EnquiryDetail),
    tabs: [
      {
        value: 'quotations',
        label: 'Quotations',
        icon: IconFileInvoice,
        component: later(async () => (await enquiry()).EnquiryQuotationsTab),
      },
    ],
    New: later(async () => (await import('@/enquiries/EnquiryForm.tsx')).EnquiryNew),
    contacts: RECORD_CONTACTS.enquiry,
    activity: timelineOf(ENQUIRY),
  },
  {
    contentType: BOOKING,
    title: 'Booking',
    icon: IconTicket,
    detailPath: detailPath(BOOKING),
    Title: later(async () => (await booking()).BookingTitle),
    Actions: later(async () => (await import('@/bookings/BookingActions.tsx')).BookingActions),
    Detail: later(async () => (await booking()).BookingDetail),
    tabs: [
      {
        value: 'passengers',
        label: 'Passengers',
        icon: IconUsers,
        component: later(async () => (await booking()).BookingPassengers),
      },
      {
        value: 'payments',
        label: 'Payments',
        icon: IconWallet,
        component: later(async () => (await booking()).BookingPayments),
      },
    ],
    New: later(async () => (await import('@/bookings/NewBooking.tsx')).BookingNew),
    contacts: RECORD_CONTACTS.booking,
    activity: timelineOf(BOOKING),
    dataFields: dataFieldsOf('booking'),
  },
  {
    contentType: CHANNEL,
    title: 'Channel',
    icon: IconShare,
    detailPath: detailPath(CHANNEL),
    Title: later(async () => (await channel()).ChannelTitle),
    Actions: later(async () => (await channel()).ChannelActions),
    Detail: later(async () => (await channel()).ChannelDetail),
    tabs: [
      {
        value: 'listings',
        label: 'Listings',
        icon: IconList,
        component: later(async () => (await channel()).ChannelListingsTab),
      },
    ],
    New: later(async () => (await import('@/channels/ChannelForm.tsx')).ChannelNew),
    activity: timelineOf(CHANNEL),
    dataFields: dataFieldsOf('channel'),
  },
  {
    contentType: PROMOTION,
    title: 'Promo code',
    icon: IconDiscount,
    detailPath: detailPath(PROMOTION),
    Title: later(async () => (await promotion()).PromotionTitle),
    Actions: later(async () => (await promotion()).PromotionActions),
    Detail: later(async () => (await promotion()).PromotionDetail),
    New: later(async () => (await import('@/promotions/PromotionForm.tsx')).PromotionNew),
  },
];
