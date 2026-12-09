import type { TRecordContacts } from 'erxes-ui';
import { client } from '~/orpc.ts';

const contactsOf = (
  customerIds: (string | null)[],
  companyIds: (string | null)[] = [],
): TRecordContacts => ({
  customerIds: [...new Set(customerIds.filter((id): id is string => Boolean(id)))],
  companyIds: [...new Set(companyIds.filter((id): id is string => Boolean(id)))],
});

const contacts =
  (kind: string, read: (id: string) => Promise<TRecordContacts>) => (contentId: string) => ({
    queryKey: ['tms', kind, contentId, 'contacts'],
    queryFn: () => read(contentId),
  });

export const RECORD_CONTACTS = {
  booking: contacts('booking', async (id) => {
    const booking = await client.bookings.get({ id });

    return contactsOf([booking.customerId, ...booking.passengers.map((row) => row.customerId)]);
  }),
  departure: contacts('departure', async (id) => {
    const bookings = await client.bookings.list({ departureId: id, limit: 200 });

    return contactsOf(bookings.items.map((row) => row.customerId));
  }),
  enquiry: contacts('enquiry', async (id) => {
    const enquiry = await client.enquiries.get({ id });

    return contactsOf([enquiry.customerId], [enquiry.companyId]);
  }),
  supplier: contacts('supplier', async (id) =>
    contactsOf([], [(await client.suppliers.get({ id })).companyId]),
  ),
};
