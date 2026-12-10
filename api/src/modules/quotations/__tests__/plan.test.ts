import { eq } from 'drizzle-orm';
import { expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { departures } from '#/db/schema/catalog.ts';
import { costs } from '#/db/schema/operations.ts';
import { tasks } from '#/db/schema/tasks.ts';
import { ALL, auditOf, type Client, clientAs, daysFromNow, newOrg } from '#/test/helpers.ts';
import { enquiryFor, pricedDraft } from '#/test/sales.ts';

const accepted = async (client: Client) => {
  const enquiry = await enquiryFor(client);
  const { draft } = await pricedDraft(client, enquiry.id);

  await client.quotations.issue({ id: draft.id });
  const quote = await client.quotations.accept({ id: draft.id });

  return { enquiry, quote };
};

const travellers = [{}, { firstName: 'Temuulen' }, { firstName: 'Nomin' }];

it('reviews, then confirms one closed private departure with the accepted people, programme and FX costs', async () => {
  const org = newOrg();
  const client = clientAs(org);
  const { enquiry, quote } = await accepted(client);
  const startDate = daysFromNow(40);

  const preview = await client.quotations.previewDeparturePlan({
    quotationId: quote.id,
    startDate,
  });

  expect(preview).toMatchObject({
    state: 'new',
    startDate,
    endDate: daysFromNow(43),
    quotedSeats: 3,
    plannedCost: 55_350_000,
    plannedMargin: 11_070_000,
    requirements: [{ supplierName: 'Khongor Camp', approved: true }],
  });
  expect(preview.warnings).toContainEqual({
    reason: 'Arrange the transport requested for this trip',
    params: {},
  });
  expect((await client.departures.list({})).items).toEqual([]);
  expect((await client.bookings.list({})).items).toEqual([]);

  const ask = () =>
    client.quotations.convert({
      quotationId: quote.id,
      startDate,
      travellers,
      customerSlot: 0,
      reviewToken: preview.reviewToken ?? '',
    });

  const [booking, concurrent] = await Promise.all([ask(), ask()]);

  expect(concurrent.id).toBe(booking.id);
  expect((await ask()).id).toBe(booking.id);
  expect((await client.departures.list({ tourId: booking.tourId })).items).toHaveLength(1);
  expect(booking).toMatchObject({
    quotationId: quote.id,
    currency: quote.currency,
    totalAmount: quote.sellingTotal,
    customerId: enquiry.customerId,
    status: 'pending',
  });
  expect((await client.bookings.get({ id: booking.id })).passengers).toMatchObject([
    { customerId: enquiry.customerId, firstName: 'Saraa', passengerType: 'adult' },
    { customerId: null, firstName: 'Temuulen', passengerType: 'adult' },
    { customerId: null, firstName: 'Nomin', passengerType: 'child' },
  ]);
  expect(await client.quotations.get({ id: quote.id })).toEqual({
    ...quote,
    bookingId: booking.id,
  });

  const departure = await client.departures.get({ id: booking.departureId });
  const itineraryId = departure.itineraryId ?? '';

  expect(departure).toMatchObject({
    status: 'closed',
    itineraryId: booking.itineraryId,
  });
  expect(departure.fitPlanReviewedAt).toBeInstanceOf(Date);
  expect(await client.itineraries.get({ id: itineraryId })).toMatchObject({
    status: 'published',
    days: quote.days.map(({ title, dayNumber }) => ({ title, dayNumber })),
  });
  await expect(client.itineraries.saveDays({ id: itineraryId, days: [] })).rejects.toMatchObject({
    code: 'CONFLICT',
  });
  expect(await client.costs.list({ departureId: departure.id })).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        currency: 'USD',
        exchangeRate: 3450,
        plannedRateVerified: true,
        plannedTotal: 10_350_000,
        actualExchangeRate: null,
        actualTotal: null,
        status: 'planned',
      }),
    ]),
  );
  expect(
    (await client.supplierCommitments.list({ departureId: departure.id })).items,
  ).toMatchObject([
    {
      quotationId: quote.id,
      status: 'planned',
      required: true,
      quantity: 3,
      agreedAmount: null,
      supplierName: 'Khongor Camp',
      startDate: departure.startDate,
      endDate: departure.endDate,
    },
  ]);
  expect(await client.tasks.list({ departureId: departure.id })).toHaveLength(4);
  expect(await client.operations.readiness({ id: departure.id })).toMatchObject({
    ready: false,
    checklist: { total: 4, done: 0 },
  });
  await expect(client.departures.open({ id: departure.id })).rejects.toMatchObject({
    code: 'CONFLICT',
  });
  await expect(
    client.bookings.create({
      departureId: departure.id,
      customerId: enquiry.customerId,
      passengers: [{ firstName: 'Other' }],
    }),
  ).rejects.toMatchObject({ code: 'CONFLICT' });
  await client.bookings.confirm({ id: booking.id });
  expect((await client.operations.manifest({ departureId: departure.id })).passengers).toHaveLength(
    3,
  );
  expect(
    (await auditOf(org)).filter(({ action }) => action === 'tms.quotation.departure_planned'),
  ).toHaveLength(1);
});

it('rejects a mismatched or ineligible review and respects permissions and tenant boundaries', async () => {
  const org = newOrg();
  const client = clientAs(org);
  const enquiry = await enquiryFor(client);
  const { draft } = await pricedDraft(client, enquiry.id);
  const target = { quotationId: draft.id };

  await expect(client.quotations.previewDeparturePlan(target)).rejects.toMatchObject({
    code: 'CONFLICT',
  });
  await client.quotations.issue({ id: draft.id });
  await client.quotations.accept({ id: draft.id });

  const preview = await client.quotations.previewDeparturePlan(target);

  const fields = {
    ...target,
    startDate: daysFromNow(41),
    travellers,
    reviewToken: preview.reviewToken ?? '',
  };

  await expect(client.quotations.convert(fields)).rejects.toMatchObject({ code: 'CONFLICT' });

  await client.enquiries.update({ id: enquiry.id, destinations: ['Other route to review'] });
  await expect(
    client.quotations.convert({ ...fields, startDate: daysFromNow(40) }),
  ).rejects.toMatchObject({ code: 'CONFLICT' });

  const view = clientAs(org, [PERMISSIONS.enquiryView, PERMISSIONS.view, PERMISSIONS.bookingView]);

  expect(await view.quotations.previewDeparturePlan(target)).toMatchObject({
    plannedCost: null,
    plannedMargin: null,
    requirements: [{ description: '' }],
  });
  await expect(view.quotations.convert(fields)).rejects.toMatchObject({ code: 'FORBIDDEN' });

  const sales = clientAs(
    org,
    ALL.filter((action) => action !== PERMISSIONS.departureManage),
  );

  await expect(sales.quotations.convert(fields)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  await expect(clientAs(newOrg()).quotations.previewDeparturePlan(target)).rejects.toMatchObject({
    code: 'NOT_FOUND',
  });
  await expect(clientAs(newOrg()).quotations.convert(fields)).rejects.toMatchObject({
    code: 'NOT_FOUND',
  });
  expect((await client.bookings.list({})).items).toEqual([]);
});

it('adopts a pre-upgrade private departure once and preserves the original confirmed booking and payments', async () => {
  const org = newOrg();
  const client = clientAs(org);
  const { quote } = await accepted(client);
  const startDate = daysFromNow(40);
  const booking = await client.quotations.convert({ quotationId: quote.id, startDate, travellers });
  const departureId = booking.departureId;

  await client.bookings.confirm({ id: booking.id });
  await client.payments.record({ bookingId: booking.id, amount: 500 });

  // Fixture as stored by the pre-upgrade conversion, which opened sales and omitted the handoff.
  await withOrg(org, async (tx) => {
    await tx
      .update(departures)
      .set({ status: 'open', fitPlanReviewedAt: null })
      .where(eq(departures.id, departureId));
    await tx.delete(costs).where(eq(costs.departureId, departureId));
    await tx.delete(tasks).where(eq(tasks.departureId, departureId));
  });

  const original = await client.bookings.get({ id: booking.id });
  const preview = await client.quotations.previewDeparturePlan({ quotationId: quote.id });
  const request = { quotationId: quote.id, departureId, startDate, endDate: daysFromNow(43) };
  const confirm = () => client.quotations.confirmExistingDeparturePlan(request);

  expect(preview).toMatchObject({
    state: 'existing',
    bookingId: booking.id,
    departureId,
    bookedTravellers: 3,
  });
  await expect(
    client.quotations.confirmExistingDeparturePlan({ ...request, endDate: daysFromNow(44) }),
  ).rejects.toMatchObject({ code: 'CONFLICT' });
  await expect(
    clientAs(newOrg()).quotations.confirmExistingDeparturePlan(request),
  ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  expect((await Promise.all([confirm(), confirm()])).map(({ id }) => id)).toEqual([
    booking.id,
    booking.id,
  ]);
  expect(await client.bookings.get({ id: booking.id })).toEqual(original);
  expect(await client.costs.list({ departureId })).toHaveLength(2);
  expect(await client.tasks.list({ departureId })).toHaveLength(4);
  expect(await client.departures.get({ id: departureId })).toMatchObject({
    status: 'closed',
  });
});
