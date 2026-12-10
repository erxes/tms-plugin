import { eq, sql } from 'drizzle-orm';
import { expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { itineraries, tours } from '#/db/schema/catalog.ts';
import { supplierCommitmentHistory, supplierCommitments } from '#/db/schema/commitments.ts';
import { channelOnPortal, usePortalApi } from '#/public/__tests__/portal.ts';
import { clientAs, daysFromNow, eventsOf, newOrg } from '#/test/helpers.ts';
import { enquiryFor, pricedDraft } from '#/test/sales.ts';

const { call } = usePortalApi();

const contact = 'Synthetic FIT Contact';
const email = 'fit-contact@example.test';
const phone = '+97699112233';
const traveller = 'Synthetic Second Traveller';

const secrets =
  /Synthetic FIT Contact|fit-contact@example\.test|99112233|Synthetic Second Traveller/;

const fixture = async (supplierDay = false) => {
  const org = newOrg();
  const staff = clientAs(org);

  const enquiry = await enquiryFor(staff, {
    contactName: contact,
    contactEmail: email,
    contactPhone: phone,
  });

  const { draft, supplier } = await pricedDraft(staff, enquiry.id);

  await staff.quotations.update({
    id: draft.id,
    label: `Quote for ${contact}`,
    customerNotes: `Send to ${email}`,
    included: [`Private arrangements for ${traveller}`],
    ...(supplierDay
      ? {
          days: draft.days.map((day) =>
            day.dayNumber === 1
              ? { ...day, title: `Meet ${contact}`, supplierId: supplier.id }
              : day,
          ),
        }
      : {}),
  });
  await staff.quotations.issue({ id: draft.id });
  await staff.quotations.accept({ id: draft.id });

  const startDate = daysFromNow(5);
  const preview = await staff.quotations.previewDeparturePlan({ quotationId: draft.id, startDate });

  const input = {
    quotationId: draft.id,
    startDate,
    reviewToken: preview.reviewToken ?? '',
    customerSlot: 0,
    travellers: [{}, { firstName: traveller }, { firstName: 'Child' }],
  };

  const booking = await staff.quotations.convert(input);
  const tour = await staff.tours.get({ id: booking.tourId });
  const departure = await staff.departures.get({ id: booking.departureId });
  const viewer = clientAs(org, [PERMISSIONS.view]);

  return { org, staff, viewer, enquiry, quoteId: draft.id, booking, tour, departure, input };
};

const stored = (org: string, tourId: string) =>
  withOrg(org, async (tx) => ({
    tours: await tx.select().from(tours).where(eq(tours.id, tourId)),
    itineraries: await tx.select().from(itineraries).where(eq(itineraries.tourId, tourId)),
  }));

const withLegacyTitle = async ({ org, tour }: Awaited<ReturnType<typeof fixture>>) =>
  withOrg(org, (tx) =>
    tx
      .update(tours)
      .set({
        name: `Legacy trip · ${contact} · ${email}`,
        description: `Tailor-made for ${contact}`,
        destination: `Meet at ${phone}`,
      })
      .where(eq(tours.id, tour.id)),
  );

it('uses a neutral stored title and preserves the accepted quote, traveller identities and conversion retry', async () => {
  const { org, staff, enquiry, input, booking, tour, departure } = await fixture();
  const before = await stored(org, tour.id);
  const detailed = await staff.bookings.get({ id: booking.id });

  expect(tour.name).toMatch(/^FIT-[0-9A-F]{12}$/);
  expect(before.tours[0]?.name).toBe(tour.name);
  expect(before.tours[0]?.description).toBe('');
  expect(departure.code).toMatch(/^E\d+-\d+V\d+-\d{8}$/);
  expect(detailed).toMatchObject({
    customerId: enquiry.customerId,
    passengers: [{ firstName: 'Synthetic' }, { firstName: traveller }, { firstName: 'Child' }],
  });
  await expect(staff.enquiries.get({ id: enquiry.id })).resolves.toMatchObject({
    contactName: contact,
    customerId: enquiry.customerId,
  });
  const itineraryId = booking.itineraryId ?? '';
  const itinerary = await staff.itineraries.get({ id: itineraryId });
  expect(itinerary.status).toBe('published');
  expect(itinerary.days).toHaveLength(4);
  expect((await staff.quotations.convert(input)).id).toBe(booking.id);
  expect((await staff.departures.list({ tourId: tour.id })).items.map(({ id }) => id)).toEqual([
    departure.id,
  ]);
  expect(await staff.bookings.get({ id: booking.id })).toEqual(detailed);
  expect(await staff.itineraries.get({ id: itineraryId })).toEqual(itinerary);
  expect(await stored(org, tour.id)).toEqual(before);

  const publicActivity = (await eventsOf(org)).filter(
    ({ entity_type }) => entity_type === 'tms.tour' || entity_type === 'tms.departure',
  );

  expect(publicActivity).toHaveLength(2);
  expect(JSON.stringify(publicActivity)).not.toMatch(secrets);
});

it('projects legacy FIT records safely in dashboard, tour detail, departure search, calendars and reporting', async () => {
  const fit = await fixture();
  const { org, staff, viewer, tour, departure, booking } = fit;
  await withLegacyTitle(fit);
  const before = await stored(org, tour.id);
  const guide = await staff.resources.create({ type: 'guide', name: 'Synthetic guide' });
  await staff.assignments.assign({ departureId: departure.id, resourceId: guide.id });

  const range = { from: departure.startDate, to: departure.endDate, tourId: tour.id };
  const dashboard = await viewer.operations.dashboard(range);
  expect(dashboard.items).toMatchObject([{ id: departure.id, tourName: tour.name }]);
  const departures = await viewer.departures.list({ ...range, search: tour.name });
  expect(departures.items).toMatchObject([{ id: departure.id, tourName: tour.name }]);

  const filter = JSON.stringify({
    match: 'all',
    rules: [{ path: 'subject.tourName', op: 'contains', value: contact }],
  });

  expect((await viewer.departures.list({ ...range, search: contact })).items).toEqual([]);
  expect((await viewer.departures.list({ ...range, filter })).items).toEqual([]);
  expect((await viewer.tours.list({ kind: 'private', search: contact })).items).toEqual([]);

  const toursPage = await viewer.tours.list({
    kind: 'private',
    search: tour.name,
    sort: { by: 'name', direction: 'asc' },
  });

  expect(toursPage.items).toMatchObject([
    { id: tour.id, name: tour.name, description: '', included: [] },
  ]);
  const tourDetail = await viewer.tours.get({ id: tour.id });
  expect(tourDetail).toMatchObject({
    id: tour.id,
    name: tour.name,
    description: '',
    destination: '',
  });
  const detail = await viewer.departures.get({ id: departure.id });
  const calendar = await viewer.departures.calendar({ date: departure.startDate });
  const week = await viewer.assignments.week({ date: departure.startDate, search: guide.name });
  expect(calendar.days).toContainEqual({ startDate: departure.startDate, count: 1 });
  expect(week.assignments).toMatchObject([
    { departureId: departure.id, departureCode: departure.code },
  ]);
  const suppliers = await viewer.supplierCommitments.list({ departureId: departure.id });
  expect(suppliers.items).toMatchObject([{ agreedAmount: null, agreedCurrency: null }]);
  const reports = await clientAs(org, [PERMISSIONS.costView]).reports.profitability(range);
  expect(reports).toMatchObject([{ departureId: departure.id, tourName: tour.name }]);

  const surfaces = {
    dashboard,
    departures,
    tourDetail,
    toursPage,
    detail,
    calendar,
    week,
    suppliers,
    reports,
  };

  expect(JSON.stringify(surfaces)).not.toMatch(secrets);
  expect(await stored(org, tour.id)).toEqual(before);
  expect((await staff.bookings.get({ id: booking.id })).itineraryId).toBe(booking.itineraryId);
});

it('denies private content, booking and enquiry reads to tour-only members without loosening tenant or portal boundaries', async () => {
  const { org, staff, viewer, enquiry, quoteId, booking, tour, departure } = await fixture();
  const itineraryId = booking.itineraryId ?? '';

  const attempted = [
    () => viewer.bookings.get({ id: booking.id }),
    () => viewer.enquiries.get({ id: enquiry.id }),
    () => viewer.quotations.get({ id: quoteId }),
    () => viewer.operations.manifest({ departureId: departure.id }),
    () => viewer.itineraries.list({ tourId: tour.id }),
    () => viewer.itineraries.get({ id: itineraryId }),
    () => viewer.tourContent.listTranslations({ tourId: tour.id }),
    () => viewer.translations.list({ tourId: tour.id, language: 'en' }),
    () => viewer.dayMedia.list({ itineraryId }),
    () => viewer.tours.preview({ id: tour.id, language: 'en' }),
    () => viewer.reports.profitability({ from: departure.startDate, to: departure.endDate }),
  ];

  for (const read of attempted) {
    const error: unknown = await read().catch((reason: unknown) => reason);

    expect(error).toMatchObject({ code: 'FORBIDDEN' });
    expect(JSON.stringify(error)).not.toMatch(secrets);
  }

  const other = clientAs(newOrg(), [PERMISSIONS.view]);
  await expect(other.tours.get({ id: tour.id })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  expect((await other.operations.dashboard({ tourId: tour.id })).items).toEqual([]);
  const { key, channel } = await channelOnPortal(org, staff, 'FIT privacy portal');

  await expect(
    staff.listings.save({ channelId: channel.id, tourId: tour.id }),
  ).rejects.toMatchObject({
    code: 'CONFLICT',
  });
  expect(await call(key, 'GET', `/tours/${tour.id}`)).toMatchObject({ status: 404 });
  expect(await call(key, 'GET', `/departures/${departure.id}`)).toMatchObject({ status: 404 });
});

it('hides quote-derived supplier day titles in legacy commitment and history reads', async () => {
  const { org, staff, viewer, departure } = await fixture(true);
  const { items } = await staff.supplierCommitments.list({ departureId: departure.id });
  const day = items.find(({ serviceId, quantity }) => serviceId === null && quantity === null);

  if (!day) throw new Error('No supplier requirement was created for the quoted day');

  expect(day.title).not.toContain(contact);
  await withOrg(org, async (tx) => {
    await tx
      .update(supplierCommitments)
      .set({ title: contact })
      .where(eq(supplierCommitments.id, day.id));
    await tx
      .update(supplierCommitmentHistory)
      .set({
        terms: sql`${supplierCommitmentHistory.terms} || ${JSON.stringify({ title: contact })}::jsonb`,
      })
      .where(eq(supplierCommitmentHistory.commitmentId, day.id));
  });
  const list = await viewer.supplierCommitments.list({ departureId: departure.id });
  const history = await viewer.supplierCommitments.history({ id: day.id });
  expect(JSON.stringify({ list, history })).not.toMatch(secrets);
  const allowed = await staff.supplierCommitments.history({ id: day.id });
  expect(allowed.items[0]?.terms.title).toBe(contact);
});
