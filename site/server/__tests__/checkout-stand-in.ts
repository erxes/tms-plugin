import { z } from 'zod';
import { type Call, header, type Routes } from './stand-ins.ts';

// TMS's booking routes as the site's checkout calls them, kept in memory: holds and bookings open
// only with their guest key, sent as X-Booking-Key by a server acting as its guest. Each call is
// kept, so a test can check what the site sent and what it never did.

const HoldBody = z.object({ departureId: z.string(), seats: z.int(), idempotencyKey: z.string() });
const QuoteBody = z.object({ passengers: z.array(z.object({ passengerType: z.string() })) });
const ConfirmBody = z.object({ idempotencyKey: z.string(), contactName: z.string() }).loose();
const PayBody = z.object({ returnUrl: z.string().optional() }).loose();

const DEPARTURE = {
  id: 'd1',
  tourId: 'g1',
  code: 'G1-0118',
  startDate: '2027-01-18',
  endDate: '2027-01-22',
  departureTime: null,
  returnTime: null,
  bookingCutoff: null,
  currency: 'MNT',
  availableSeats: 5,
  soldOut: false,
  state: 'available',
  waitlistOpen: false,
};

interface Hold {
  id: string;
  key: string;
  seats: number;
  idempotencyKey: string;
}

interface Booking {
  id: string;
  number: string;
  key: string;
  holdId: string;
  idempotencyKey: string;
}

const ok = (body: unknown) => ({ status: 200, body });
const missing = { status: 404, body: { code: 'NOT_FOUND', message: 'No such booking' } };

interface State {
  unitPrice: number;
  /** Every seat taken: the date shows full. */
  full: boolean;
  /** The company offers no payment account and no bank transfer. */
  noWays: boolean;
  /** When TMS priced the quote: now unless set. */
  quotedAt: string | null;
  /** TMS fails to give the site's settings, as a step reads them before its own checks. */
  settingsDown: boolean;
  holds: Hold[];
  bookings: Booking[];
}

const keyed = (call: Call) => header(call.headers, 'x-booking-key');

const quoteFor = (state: State, passengers: number) => ({
  pricingMode: 'per_person',
  lines: [
    {
      label: 'Adult',
      passengerType: 'adult',
      quantity: passengers,
      unitPrice: state.unitPrice,
      amount: state.unitPrice * passengers,
      ruleId: 'r1',
    },
  ],
  subtotal: state.unitPrice * passengers,
  discount: 0,
  total: state.unitPrice * passengers,
  commissionPercent: 0,
  commission: 0,
  quotedAt: state.quotedAt ?? new Date().toISOString(),
  currency: 'MNT',
  schedule: [
    {
      kind: 'balance',
      dueDate: DEPARTURE.startDate,
      amount: state.unitPrice * passengers,
      label: 'Balance',
    },
  ],
});

const holdShown = (state: State, hold: Hold) => {
  const booked = state.bookings.some((booking) => booking.holdId === hold.id);

  return {
    id: hold.id,
    departureId: DEPARTURE.id,
    channelId: 'c1',
    seats: hold.seats,
    expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
    status: booked ? 'confirmed' : 'active',
    live: !booked,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
};

const detail = (booking: Booking) => ({
  id: booking.id,
  number: booking.number,
  tourId: 'g1',
  departureId: DEPARTURE.id,
  status: 'confirmed',
  currency: 'MNT',
  totalAmount: 200_000,
  depositAmount: 0,
  paidAmount: 0,
  refundedAmount: 0,
  toPay: 200_000,
  tourName: 'Gobi dunes',
  startDate: DEPARTURE.startDate,
  customerName: 'Bat Dorj',
  passengers: [
    {
      id: 'p1',
      firstName: 'Bat',
      lastName: 'Dorj',
      passengerType: 'adult',
      documentNumber: '',
      personalHidden: true,
    },
  ],
  payments: [],
  schedule: [
    {
      id: 'due1',
      kind: 'balance',
      dueDate: DEPARTURE.startDate,
      amount: 200_000,
      label: 'Balance',
      currency: 'MNT',
      paidAmount: 0,
      status: 'due',
    },
  ],
});

const INVOICE = {
  id: 'pay1',
  amount: 200_000,
  paidAmount: 0,
  refundedAmount: 0,
  status: 'pending',
  qrImage: 'data:image/png;base64,AAAA',
  shortUrl: 'https://pay.example/i/1',
  links: [
    { name: 'Khan Bank', logo: null, link: 'khanbank://q?invoice=1' },
    { name: 'Planted', logo: null, link: 'javascript:alert(1)' },
  ],
};

const SETTINGS = {
  channelName: 'Website',
  timezone: 'Asia/Ulaanbaatar',
  today: '2026-11-29',
  contentLanguage: 'mn',
  booksOnline: true,
  infantsTakeSeats: true,
  travellerDetails: ['lastName'],
  holdMinutes: 30,
};

/** The catalogue calls the checkout makes: the date, its tour, the settings and the price. */
const catalogue = (state: State, { method, path, body }: Call) => {
  if (method === 'GET' && path === `/portal/v1/departures/${DEPARTURE.id}`) {
    return ok(
      state.full ? { ...DEPARTURE, availableSeats: 0, soldOut: true, state: 'full' } : DEPARTURE,
    );
  }

  if (method === 'GET' && path === '/portal/v1/tours/g1') {
    return ok({
      id: 'g1',
      name: 'Gobi dunes',
      durationDays: 5,
      images: [],
      minGroupSize: 1,
      maxGroupSize: null,
      pricingMode: 'per_person',
      paymentTerms: { depositKind: 'percent', deposit: 0, balanceDaysBefore: 0, installments: 0 },
      cancellationPolicy: [{ daysBefore: 30, refundPercent: 80 }],
      terms: '',
    });
  }

  if (method === 'POST' && path === '/portal/v1/quotes') {
    return ok(quoteFor(state, QuoteBody.parse(body).passengers.length));
  }

  if (method === 'GET' && path === '/portal/v1/site') {
    return state.settingsDown
      ? { status: 500, body: { code: 'INTERNAL_SERVER_ERROR' } }
      : ok(SETTINGS);
  }

  if (method === 'GET' && path === '/portal/v1/departures') {
    const fromPrice = { amount: state.unitPrice, currency: 'MNT', per: 'person' };

    return ok({
      items: [{ ...DEPARTURE, tourName: 'Gobi dunes', pricingMode: 'per_person', fromPrice }],
      nextCursor: null,
    });
  }

  if (method === 'GET' && path === '/portal/v1/payments/gateways') {
    return ok(state.noWays ? [] : [{ id: 'gw1', name: 'QPay', kind: 'test' }]);
  }

  if (method === 'GET' && path === '/portal/v1/payments/bank-transfer')
    return ok({ offered: false });

  return undefined;
};

const newHold = (state: State, call: Call) => {
  const asked = HoldBody.parse(call.body);
  const same = state.holds.find((hold) => hold.idempotencyKey === asked.idempotencyKey);
  const count = state.holds.length + 1;

  const hold = same ?? {
    id: `h${count}`,
    key: `tgk_hold_${count}`,
    seats: asked.seats,
    idempotencyKey: asked.idempotencyKey,
  };

  if (!same) state.holds.push(hold);

  return ok({ ...holdShown(state, hold), accessKey: hold.key });
};

/** A hold's routes, which open only with its key. */
const holdCalls = (state: State, call: Call, [, id, action]: string[]) => {
  const hold = state.holds.find((one) => one.id === id);

  if (!hold || hold.key !== keyed(call)) return missing;

  if (action !== 'confirm') return ok(holdShown(state, hold));

  const asked = ConfirmBody.parse(call.body);

  // As TMS: a hold that became a booking answers that booking; a key answers its first booking.
  const same = state.bookings.find(
    (one) => one.holdId === hold.id || one.idempotencyKey === asked.idempotencyKey,
  );

  const count = state.bookings.length + 1;

  const booking = same ?? {
    id: `b${count}`,
    number: `B-${count}`,
    key: hold.key,
    holdId: hold.id,
    idempotencyKey: asked.idempotencyKey,
  };

  if (!same) state.bookings.push(booking);

  return ok({ ...detail(booking), accessKey: booking.key });
};

/** A booking's routes, which open only with its key. */
const bookingCalls = (state: State, call: Call, [, id, action]: string[]) => {
  const booking = state.bookings.find((one) => one.id === id);

  if (!booking || booking.key !== keyed(call)) return missing;

  if (action === 'itinerary')
    return ok({
      itinerary: [],
      dayPictures: [],
      itineraryFallback: false,
      itineraryLanguage: null,
    });

  if (action !== 'payments') return ok(detail(booking));

  PayBody.parse(call.body);

  return ok({
    ...INVOICE,
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
  });
};

export const checkoutStandIn = () => {
  const state: State = {
    unitPrice: 100_000,
    full: false,
    noWays: false,
    quotedAt: null,
    settingsDown: false,
    holds: [],
    bookings: [],
  };

  const calls: Call[] = [];

  const routes: Routes = (call) => {
    calls.push(call);

    const parts = call.path.replace('/portal/v1/', '').split('/');

    if (call.method === 'POST' && call.path === '/portal/v1/capacity-holds')
      return newHold(state, call);

    if (parts[0] === 'capacity-holds') return holdCalls(state, call, parts);

    if (parts[0] === 'bookings') return bookingCalls(state, call, parts);

    return catalogue(state, call);
  };

  return { routes, state, calls };
};
