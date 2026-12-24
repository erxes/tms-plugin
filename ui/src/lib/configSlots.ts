import type { TRecordDataFields } from 'erxes-ui';

export { later } from '~/later.ts';

import { notifyError, notifySuccess } from '~/lib/mutate.ts';
import { client, orpc, PLUGIN } from '~/orpc.ts';

type PropertyType = Parameters<typeof client.properties.save>[0]['type'];

export const dataFieldsOf = (type: PropertyType): TRecordDataFields => ({
  type: `${PLUGIN}.${type}`,
  values: (id) => orpc.properties.get.queryOptions({ input: { type, id } }),
  save: async (id, patch) => {
    try {
      const saved = await client.properties.save({ type, id, patch });
      notifySuccess();

      return saved;
    } catch (error) {
      notifyError(error instanceof Error ? error : new Error());
      throw error;
    }
  },
});

export const booking = () => import('@/bookings/BookingPanel.tsx');
export const departure = () => import('@/departures/DeparturePanel.tsx');
export const tour = () => import('@/tours/TourPanel.tsx');
export const price = () => import('@/tours/PricePanel.tsx');
export const tourAddon = () => import('@/tours/AddonPanel.tsx');
export const libraryAddon = () => import('@/addonLibrary/LibraryAddonPanel.tsx');
export const place = () => import('@/places/PlacePanel.tsx');
export const supplier = () => import('@/suppliers/SupplierPanel.tsx');
export const supplierService = () => import('@/suppliers/ServiceForm.tsx');
export const resource = () => import('@/resources/ResourcePanel.tsx');
export const channel = () => import('@/channels/ChannelPanel.tsx');
export const enquiry = () => import('@/enquiries/EnquiryPanel.tsx');
export const mtoJob = () => import('@/mto/JobPanel.tsx');
export const promotion = () => import('@/promotions/PromotionPanel.tsx');
export const quotation = () => import('@/quotations/QuotationPanel.tsx');
export const waitlistEntry = () => import('@/waitlist/WaitlistPanel.tsx');
export const hold = () => import('@/holds/HoldPanel.tsx');
export const payment = () => import('@/payments/PaymentPanel.tsx');
