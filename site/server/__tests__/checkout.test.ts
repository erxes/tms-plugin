import { describe, expect, it } from 'vite-plus/test';
import { checkoutStandIn } from './checkout-stand-in.ts';
import { GOBI_HOST, SECRETS, STEPPE_HOST, sitesUnderTest } from './harness.ts';
import { type Answer, header, visit } from './stand-ins.ts';

// The checkout as a visitor's browser drives it: each step posts to the page, which calls TMS as
// the visitor's guest. The guest keys TMS hands out ride in a sealed, httpOnly cookie; the page,
// its data and the address never carry one.

const tms = checkoutStandIn();
const { at } = sitesUnderTest(tms.routes);

const KEYS = /tgk_[\w]+/;

const travellers = (count: number) =>
  Array.from({ length: count }, (_, place) => ({
    firstName: `Traveller ${place + 1}`,
    lastName: 'Dorj',
    singleRoom: false,
  }));

const bookForm = (acceptedTotal: number) => ({
  intent: 'book',
  form: {
    travellers: travellers(2),
    contact: { name: 'Bat Dorj', email: 'bat@example.mn', phone: '+97699001122' },
    travelling: false,
    notes: '',
    acceptedTotal,
  },
});

/** The checkout cookie a response set, as the browser sends it back. */
const cookieOf = (answer: Answer) => {
  const set = answer.headers['set-cookie']?.find((line) => line.startsWith('tms_checkout='));

  return set?.split(';')[0] ?? '';
};

const step = (cookie: string, body: unknown, host = GOBI_HOST, path = '/en/book/d1.data') =>
  visit(at.direct, host, path, cookie ? { cookie } : {}, body);

const held = async () => {
  const answer = await step('', { intent: 'hold', counts: { adults: 2, children: 0, infants: 0 } });

  return { answer, cookie: cookieOf(answer) };
};

const confirms = () => tms.calls.filter((call) => call.path.endsWith('/confirm'));
const holdsMade = () => tms.calls.filter((call) => call.path === '/portal/v1/capacity-holds');

describe('the checkout’s seats and keys', () => {
  it('holds the seats as the visitor’s guest and keeps the key only in a sealed, httpOnly cookie', async () => {
    const { answer, cookie } = await held();
    const set = answer.headers['set-cookie']?.join('\n') ?? '';
    const hold = tms.calls.findLast((call) => call.path === '/portal/v1/capacity-holds');

    expect(answer.status).toBe(200);
    expect(set).toMatch(/HttpOnly/);
    expect(set).toMatch(/SameSite=Lax/);
    expect(cookie).not.toMatch(KEYS);
    expect(answer.text).not.toMatch(KEYS);
    expect(header(hold?.headers ?? {}, 'x-act-as')).toBe('guest');

    const page = await visit(at.direct, GOBI_HOST, '/en/book/d1', { cookie });
    const read = tms.calls.findLast((call) => call.path.startsWith('/portal/v1/capacity-holds/'));

    expect(page.status).toBe(200);
    expect(page.headers['cache-control']).toBe('private, no-store');
    expect(page.text).toContain('2 seats held for you');
    expect(page.text).not.toMatch(KEYS);
    expect(header(read?.headers ?? {}, 'x-booking-key')).toMatch(/^tgk_hold_/);

    for (const secret of SECRETS) expect(page.text + answer.text).not.toContain(secret);
  });

  it('keeps a date its own held seats filled open to the visitor, and full to everyone else', async () => {
    const { cookie } = await held();

    tms.state.full = true;

    const own = await visit(at.direct, GOBI_HOST, '/en/book/d1', { cookie });
    const other = await visit(at.direct, GOBI_HOST, '/en/book/d1');

    tms.state.full = false;

    expect(own.text).toContain('2 seats held for you');
    expect(other.text).toContain('This date is fully booked');
  });

  it('keeps the held seats when the names typed would outgrow the cookie', async () => {
    const counts = { adults: 40, children: 0, infants: 0 };
    const first = await step('', { intent: 'hold', counts });
    const long = 'N'.repeat(100);

    const saved = await step(cookieOf(first), {
      intent: 'draft',
      draft: {
        travellers: Array.from({ length: 40 }, () => ({
          firstName: long,
          lastName: long,
          singleRoom: false,
        })),
        contact: { name: long, email: 'bat@example.mn', phone: '+97699001122' },
        travelling: false,
      },
    });

    const cookie = cookieOf(saved);
    const page = await visit(at.direct, GOBI_HOST, '/en/book/d1', { cookie });

    expect(cookie.length).toBeLessThan(4000);
    expect(page.text).toContain('40 seats held for you');
  });

  it('opens nothing with a changed cookie, or with another company’s', async () => {
    const { cookie } = await held();
    const [name = '', value = ''] = cookie.split('=');
    const changed = `${name}=${value.slice(0, -4)}AAAA`;

    const tampered = await visit(at.direct, GOBI_HOST, '/en/book/d1', { cookie: changed });
    const elsewhere = await visit(at.direct, STEPPE_HOST, '/en/account', { cookie });

    expect(tampered.text).not.toContain('seats held for you');
    expect(elsewhere.text).not.toContain('Bookings in this browser');
  });
});

describe('a step whose answer is lost', () => {
  const counts = { adults: 2, children: 0, infants: 0 };

  it('holds the same seats when tried again, never a second set', async () => {
    const prepared = await step('', { intent: 'prepare', counts });
    const cookie = cookieOf(prepared);
    const before = { holds: tms.state.holds.length, calls: holdsMade().length };

    // The hold's answer, and the cookie it sets, never reach the browser; it tries again with
    // the cookie it had, as the page does: prepare, then hold.
    await step(cookie, { intent: 'hold', counts });

    const again = await step(cookie, { intent: 'prepare', counts });
    const retry = await step(cookieOf(again) || cookie, { intent: 'hold', counts });
    const sent = holdsMade().slice(before.calls);

    expect(prepared.status).toBe(200);
    expect(cookie).not.toBe('');
    expect(retry.status).toBe(200);
    expect(sent).toHaveLength(2);
    expect(new Set(sent.map((call) => JSON.stringify(call.body))).size).toBe(1);
    expect(tms.state.holds).toHaveLength(before.holds + 1);
  });

  it('gives a changed group a new hold, and the old seats back', async () => {
    const first = await step('', { intent: 'prepare', counts });
    const holding = await step(cookieOf(first), { intent: 'hold', counts });
    const releases = () => tms.calls.filter((call) => call.path.endsWith('/release')).length;
    const before = releases();
    const more = { adults: 3, children: 0, infants: 0 };
    const changed = await step(cookieOf(holding), { intent: 'prepare', counts: more });
    await step(cookieOf(changed), { intent: 'hold', counts: more });

    expect(releases()).toBe(before + 1);
    expect(tms.state.holds.at(-1)?.seats).toBe(3);
  });

  it('says a TMS failure in the page, with no error page, and keeps the checkout', async () => {
    tms.state.settingsDown = true;

    // The other server: its catalogue has kept no settings yet, so TMS is asked and fails.
    const answer = await visit(
      at.proxied,
      GOBI_HOST,
      '/en/book/d1.data',
      {},
      {
        intent: 'hold',
        counts,
      },
    );

    tms.state.settingsDown = false;

    expect(answer.status).toBe(200);
    expect(answer.text).toContain('failed');
    expect(answer.headers['set-cookie']).toBeUndefined();
  });
});

describe('the price before the seats are held', () => {
  it('shows the date’s published starting price, never as the group’s total', async () => {
    const page = await visit(at.direct, GOBI_HOST, '/en/book/d1');
    const mongolian = await visit(at.direct, GOBI_HOST, '/mn/book/d1');

    expect(page.text).toContain('₮1,000');
    expect(page.text).toContain('Not the final total.');
    expect(page.text).toContain('per person');
    expect(mongolian.text).toContain('Эцсийн үнэ биш.');
  });
});

describe('booking once', () => {
  it('books the held seats and answers a retry with the same booking, never a second', async () => {
    const { cookie } = await held();
    const before = confirms().length;

    const first = await step(cookie, bookForm(200_000));
    const retry = await step(cookie, bookForm(200_000));
    const sent = confirms().slice(before);

    expect(first.status).toBe(202);
    expect(first.text).toContain('/en/bookings/B-');
    expect(retry.text).toContain('/en/bookings/B-');
    expect(sent).toHaveLength(2);
    expect(
      new Set(sent.map((call) => JSON.stringify(call.body).match(/"idempotencyKey":"[^"]+"/)?.[0]))
        .size,
    ).toBe(1);
    expect(
      tms.state.bookings.filter((booking) => booking.holdId === tms.state.holds.at(-1)?.id),
    ).toHaveLength(1);
  });

  it('books nothing with a phone that is no number or a birth date still to come', async () => {
    const { cookie } = await held();
    const before = confirms().length;
    const booking = bookForm(200_000);

    const answer = await step(cookie, {
      ...booking,
      form: {
        ...booking.form,
        travellers: travellers(2).map((traveller) => ({ ...traveller, birthDate: '2999-01-01' })),
        contact: { ...booking.form.contact, phone: 'abc' },
      },
    });

    expect(answer.text).toContain('contact.phone');
    expect(answer.text).toContain('travellers.1.birthDate');
    expect(confirms()).toHaveLength(before);
  });

  it('books nothing at a price the visitor didn’t accept, and shows the new one', async () => {
    const { cookie } = await held();
    const before = confirms().length;

    tms.state.unitPrice = 120_000;

    const answer = await step(cookie, bookForm(200_000));

    tms.state.unitPrice = 100_000;

    expect(answer.text).toContain('priceChanged');
    expect(answer.text).toContain('240');
    expect(confirms()).toHaveLength(before);
  });
});

describe('the price’s time', () => {
  it('shows when TMS priced the trip in the company’s time zone, and names the zone', async () => {
    const { cookie } = await held();
    const quote = { intent: 'quote', singleRooms: [] };

    tms.state.quotedAt = '2026-11-29T22:29:00.000Z';

    const english = await step(cookie, quote);
    const mongolian = await step(cookie, quote, GOBI_HOST, '/mn/book/d1.data');

    tms.state.quotedAt = null;

    expect(english.text).toContain('06:29 GMT+8');
    expect(mongolian.text).toContain('06:29 (GMT+8)');
  });
});

describe('the booking page', () => {
  it('opens only in the browser that booked, and pays back to this site', async () => {
    const { cookie } = await held();
    const made = await step(cookie, bookForm(200_000));
    const kept = cookieOf(made);
    const number = /\/en\/bookings\/(B-\d+)/.exec(made.text)?.[1] ?? '';

    const page = await visit(at.direct, GOBI_HOST, `/en/bookings/${number}`, { cookie: kept });
    const stranger = await visit(at.direct, GOBI_HOST, `/en/bookings/${number}`);

    expect(page.status).toBe(200);
    expect(page.text).toContain(number);
    expect(page.text).not.toMatch(KEYS);
    expect(stranger.status).toBe(404);
    expect(stranger.text).toContain('ask the travel company’s office to verify you');
    expect(stranger.text).toContain('href="/en/account"');

    tms.state.noWays = true;

    const unpayable = await visit(at.direct, GOBI_HOST, `/en/bookings/${number}`, { cookie: kept });

    tms.state.noWays = false;

    expect(unpayable.text).toContain('Paying online isn’t available');
    expect(unpayable.text).toContain('Pay the company directly and quote your reference.');
    expect(unpayable.text).toContain('href="mailto:hello@gobi.example"');
    expect(unpayable.text).not.toContain('Pay with');

    // A company that gave no contact details: the page says the website lists none, and
    // promises no way to reach the company.
    const nowhere = await visit(at.direct, STEPPE_HOST, `/en/bookings/${number}`);

    expect(nowhere.status).toBe(404);
    expect(nowhere.text).toContain('This website lists no contact details.');
    expect(nowhere.text).toContain('Sign in to the account the office verified');
    expect(nowhere.text).toContain('href="/en/account"');
    expect(nowhere.text).not.toContain('href="mailto:');

    const paid = await step(
      kept,
      { intent: 'pay', part: 'balance', gatewayId: 'gw1' },
      GOBI_HOST,
      `/en/bookings/${number}.data`,
    );

    const pay = tms.calls.findLast((call) => call.path.endsWith('/payments'));

    expect(JSON.stringify(pay?.body)).toContain(
      `http://${GOBI_HOST}/en/bookings/${number}?returned=1`,
    );
    expect(paid.text).toContain('khanbank://');
    expect(paid.text).not.toContain('javascript:');
    expect(paid.text).not.toMatch(KEYS);
  });
});
