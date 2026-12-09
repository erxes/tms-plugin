import { describe, expect, it } from 'vite-plus/test';
import { checkoutStandIn } from './checkout-stand-in.ts';
import { GOBI_HOST, STEPPE_HOST, sitesUnderTest } from './harness.ts';
import { type Answer, visit } from './stand-ins.ts';

// A booking TMS made whose answer never reached the browser, then a reload. The page finds the
// hold booked and opens that booking with the browser's own sealed keys; it never books again,
// and a cookie that isn't this site's, or was changed, recovers nothing.

const tms = checkoutStandIn();
const { at } = sitesUnderTest(tms.routes);

const KEYS = /tgk_[\w]+/;
const counts = { adults: 2, children: 0, infants: 0 };

const draft = {
  travellers: [1, 2].map((place) => ({
    firstName: `Traveller ${place}`,
    lastName: 'Dorj',
    singleRoom: false,
  })),
  contact: { name: 'Bat Dorj', email: 'bat@example.mn', phone: '+97699001122' },
  travelling: false,
};

const cookieOf = (answer: Answer) =>
  answer.headers['set-cookie']?.find((line) => line.startsWith('tms_checkout='))?.split(';')[0] ??
  '';

const step = (cookie: string, body: unknown, host = GOBI_HOST) =>
  visit(at.direct, host, '/en/book/d1.data', cookie ? { cookie } : {}, body);

const page = (cookie: string) => visit(at.direct, GOBI_HOST, '/en/book/d1', { cookie });

const confirms = () => tms.calls.filter((call) => call.path.endsWith('/confirm')).length;

/** Seats held and the details typed, then a booking whose answer never came: the cookie left. */
const lostBooking = async (typed = true) => {
  const held = cookieOf(await step('', { intent: 'hold', counts }));
  const cookie = typed ? cookieOf(await step(held, { intent: 'draft', draft })) : held;

  await step(cookie, { intent: 'book', form: { ...draft, notes: '', acceptedTotal: 200_000 } });

  return cookie;
};

describe('a reload after a booking whose answer was lost', () => {
  it('opens the booking made, from the browser’s own keys, and books nothing again', async () => {
    const cookie = await lostBooking();
    const made = tms.state.bookings.length;
    const before = confirms();

    expect((await page(cookie)).text).toContain('Your booking went through');

    const recovered = await step(cookie, { intent: 'recover' });
    const number = /\/en\/bookings\/(B-\d+)/.exec(recovered.text)?.[1];

    const opened = await visit(at.direct, GOBI_HOST, `/en/bookings/${number}`, {
      cookie: cookieOf(recovered),
    });

    expect(recovered.status).toBe(202);
    expect(number).toBeDefined();
    expect(tms.state.bookings).toHaveLength(made);
    expect(confirms()).toBe(before + 1);
    expect(opened.status).toBe(200);
    expect(opened.text).toContain('Your booking is made');
    expect(opened.text).not.toMatch(KEYS);
  });

  it('never asks TMS to confirm seats that were not booked', async () => {
    const held = cookieOf(await step('', { intent: 'hold', counts }));
    const cookie = cookieOf(await step(held, { intent: 'draft', draft }));
    const before = confirms();

    const answer = await step(cookie, { intent: 'recover' });

    expect(answer.text).toContain('holdExpired');
    expect(confirms()).toBe(before);
    expect((await page(cookie)).text).not.toContain('Your booking went through');
  });

  it('says where the booking is when the browser kept no details to ask with', async () => {
    const cookie = await lostBooking(false);
    const before = confirms();

    const shown = await page(cookie);
    const answer = await step(cookie, { intent: 'recover' });

    expect(shown.text).toContain('Your booking went through');
    expect(shown.text).toContain('The company has your booking');
    expect(answer.text).toContain('unrecovered');
    expect(confirms()).toBe(before);
  });

  it('recovers nothing with a changed cookie, or on another company’s site', async () => {
    const cookie = await lostBooking();
    const before = confirms();
    const changed = `${cookie.slice(0, -6)}AAAAAA`;

    const forged = await step(changed, { intent: 'recover' });
    const elsewhere = await step(cookie, { intent: 'recover' }, STEPPE_HOST);

    expect((await page(changed)).text).not.toContain('Your booking went through');
    expect(forged.text).toContain('holdExpired');
    expect(elsewhere.text).not.toContain('/bookings/');
    expect(confirms()).toBe(before);
  });
});
