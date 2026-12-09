import { type Client, daysFromNow } from './helpers.ts';

/** An inbound enquiry from a new customer: two adults and a child, six weeks out. */
export const enquiryFor = (client: Client, fields: Record<string, unknown> = {}) =>
  client.enquiries.create({
    contactName: 'Saraa Bold',
    contactPhone: '+97699112233',
    market: 'inbound',
    destinations: ['Gobi', 'Khongor dunes'],
    travelFrom: daysFromNow(40),
    travelUntil: daysFromNow(43),
    adults: 2,
    children: 1,
    budget: 900_000_00,
    budgetCurrency: 'MNT',
    accommodation: 'Ger camp',
    transport: 'Private 4x4',
    guideNeeded: true,
    guideLanguages: ['en'],
    ...fields,
  });

/** An approved supplier with one service at ₮150,000.00 a night. */
export const approvedCamp = async (client: Client) => {
  const supplier = await client.suppliers.create({ name: 'Khongor Camp' });

  const service = await client.suppliers.addService({
    supplierId: supplier.id,
    name: 'Ger night, full board',
    unitCost: 150_000_00,
    currency: 'MNT',
  });

  await client.suppliers.setStatus({ id: supplier.id, status: 'approved' });

  return { supplier, service };
};

/** A draft with a four-day programme, a supplier line and a dollar line, valid for a month. */
export const pricedDraft = async (client: Client, enquiryId: string) => {
  const { supplier, service } = await approvedCamp(client);
  const draft = await client.quotations.create({ enquiryId, label: 'Gobi classic' });

  await client.quotations.update({
    id: draft.id,
    validUntil: daysFromNow(30),
    markupPercent: '20',
    days: [1, 2, 3, 4].map((dayNumber) => ({ dayNumber, title: `Day ${dayNumber}` })),
    included: ['Camps', 'Guide'],
    excluded: ['Flights'],
    customerNotes: 'Four days in the Gobi.',
  });

  const priced = await client.quotations.saveLines({
    id: draft.id,
    lines: [
      { kind: 'supplier', serviceId: service.id, quantity: '3' },
      {
        kind: 'additional',
        description: 'Park permits',
        quantity: '3',
        unitCost: 1_000,
        currency: 'USD',
        exchangeRate: '3450',
      },
    ],
  });

  return { supplier, service, draft: priced };
};
