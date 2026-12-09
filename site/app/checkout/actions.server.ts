import { data, redirect } from 'react-router';
import { z } from 'zod';
import { logger } from '../../server/logger.ts';
import type { SiteRequest } from '../context.ts';
import type { Language } from '../languages.ts';
import {
  attemptKey,
  type Checkout,
  Counts,
  Draft,
  freshCheckout,
  type Jar,
  jarOf,
  keepJar,
  withBooking,
} from './jar.server.ts';
import { BookForm, type FieldProblems, Ordered, orderOf, problemsOf } from './order.server.ts';
import { type HeldNow, heldNow } from './page.server.ts';
import { seatsOf } from './forms.ts';
import { mixOf, type Problem, problemOf, type QuoteView, quoteView } from './views.server.ts';

// The checkout's steps on the server. Each answer says what TMS did; TMS holds the seats, prices
// the group and makes the booking. A retry, a second press or a reload reuses the checkout's
// idempotency keys, so TMS answers the hold and the booking it made the first time. The page sends
// `prepare` before `hold`, so the cookie has the hold's key before TMS is asked: a hold whose
// answer never reached the browser is the same hold when the visitor tries again.
// A booking whose answer never arrived opens after a reload too: see `recover`.

const Intent = z.discriminatedUnion('intent', [
  z.object({ intent: z.literal('prepare'), counts: Counts }),
  z.object({ intent: z.literal('hold'), counts: Counts }),
  z.object({ intent: z.literal('quote'), singleRooms: z.array(z.boolean()).max(60) }),
  z.object({ intent: z.literal('draft'), draft: Draft }),
  z.object({ intent: z.literal('book'), form: BookForm }),
  z.object({ intent: z.literal('release'), tourId: z.string().regex(/^[\w-]{1,80}$/) }),
  z.object({ intent: z.literal('recover') }),
]);

export type Answer =
  | { ok: true; hold: HeldNow; quote: QuoteView }
  | { ok: true; quote: QuoteView }
  | { ok: true; saved: true }
  | {
      ok: false;
      problem: Problem;
      quote?: QuoteView;
      fields?: FieldProblems;
      /** Seats left, when there were too few. */
      seats?: number;
    };

interface Step {
  visit: SiteRequest;
  request: Request;
  departureId: string;
  language: Language;
  jar: Jar;
  /** The checkout under way on this departure. */
  current: Checkout | null;
}

const refused = (
  problem: Problem,
  more: Omit<Extract<Answer, { ok: false }>, 'ok' | 'problem'> = {},
) => data<Answer>({ ok: false, problem, ...more });

const kept = (step: Step, answer: Answer, checkout: Checkout | null) =>
  data<Answer>(answer, {
    headers: { 'Set-Cookie': keepJar(step.visit, { ...step.jar, checkout }) },
  });

const quoted = async (step: Step, counts: Counts, singleRooms?: boolean[]) => {
  const [quote, settings] = await Promise.all([
    step.visit.guest(null).quotes.create({
      departureId: step.departureId,
      passengers: mixOf(counts, singleRooms),
    }),
    step.visit.tms.site(),
  ]);

  return quoteView(quote, step.language, settings.timezone);
};

/** Gives seats back that the visitor no longer wants; TMS frees them at expiry anyway. */
const letGo = async (step: Step, checkout: Checkout | null) => {
  if (!checkout?.hold) return;

  await step.visit
    .guest(checkout.hold.key)
    .holds.release({ id: checkout.hold.id })
    .catch((error: unknown) => {
      logger.warn({ err: error, site: step.visit.site.id }, 'held seats were not given back');
    });
};

const seatsLeft = async (step: Step) =>
  step.visit
    .guest(null)
    .departures.get({ id: step.departureId })
    .then((departure) => departure.availableSeats)
    .catch(() => undefined);

const sameCounts = (a: Counts, b: Counts) =>
  a.adults === b.adults && a.children === b.children && a.infants === b.infants;

/**
 * Before a hold: the checkout this group's hold will be made under, kept in the cookie with its
 * idempotency key. The same travellers keep the checkout they have. Others get a new checkout and
 * key, and the seats held for the group before go back, as a new hold always gave them back.
 */
const prepare = async (step: Step, counts: Counts) => {
  if (step.current && sameCounts(step.current.counts, counts))
    return data<Answer>({ ok: true, saved: true });

  const now = await heldNow(step.visit, step.current);

  if (!now?.booked) await letGo(step, step.current);

  return kept(
    step,
    { ok: true, saved: true },
    { ...freshCheckout(step.departureId, counts), draft: step.current?.draft ?? null },
  );
};

/** Step 1: price the group, then hold its seats; the same travellers keep the seats held. */
const hold = async (step: Step, counts: Counts) => {
  const settings = await step.visit.tms.site();
  const seats = seatsOf(counts, settings.infantsTakeSeats);

  if (seats < 1 || counts.adults < 1) return refused('invalid');

  let quote: QuoteView;

  try {
    quote = await quoted(step, counts);
  } catch (error) {
    return refused(problemOf(error, 'quote', step.visit.site.id));
  }

  const same = step.current && sameCounts(step.current.counts, counts) ? step.current : null;
  const now = await heldNow(step.visit, same);

  if (same && now?.live && now.seats === seats)
    return kept(step, { ok: true, hold: now, quote }, same);

  if (!now?.booked) await letGo(step, step.current);

  const checkout = same ?? {
    ...freshCheckout(step.departureId, counts),
    draft: step.current?.draft ?? null,
  };

  try {
    const made = await step.visit.guest(null).holds.create({
      departureId: step.departureId,
      seats,
      idempotencyKey: checkout.holdAttempt,
    });

    if (!made.accessKey) throw new Error('TMS gave the guest no key to the hold');

    const next: Checkout = {
      ...checkout,
      hold: { id: made.id, key: made.accessKey, seats: made.seats, expiresAt: made.expiresAt },
      // An expired hold is held again under a new key, never answered with the old one.
      holdAttempt: attemptKey(),
    };

    const held = { seats: made.seats, expiresAt: made.expiresAt, live: made.live, booked: false };

    return kept(step, { ok: true, hold: held, quote }, next);
  } catch (error) {
    const problem = problemOf(error, 'hold', step.visit.site.id);

    return problem === 'seats'
      ? kept(
          step,
          { ok: false, problem, seats: await seatsLeft(step) },
          { ...checkout, hold: null },
        )
      : refused(problem);
  }
};

const requote = async (step: Step, singleRooms: boolean[]) => {
  if (!step.current) return refused('holdExpired');

  try {
    return data<Answer>({ ok: true, quote: await quoted(step, step.current.counts, singleRooms) });
  } catch (error) {
    return refused(problemOf(error, 'quote', step.visit.site.id));
  }
};

const saveDraft = (step: Step, draft: Draft) =>
  step.current
    ? kept(step, { ok: true, saved: true }, { ...step.current, draft })
    : refused('holdExpired');

/**
 * TMS confirms the hold as the booking, or answers the booking the hold became, and the browser
 * keeps that booking. A retry after a lost answer gets the same booking back.
 */
const opened = async (
  step: Step,
  held: NonNullable<Checkout['hold']>,
  order: ReturnType<typeof orderOf>,
) => {
  try {
    const booking = await step.visit.guest(held.key).holds.confirm({ id: held.id, ...order });

    const number = encodeURIComponent(booking.number);

    // Signed in, the booking is the traveller's own: TMS gives no guest key, and their account
    // shows it. A guest's key opens it in this browser.
    if (!booking.accessKey) {
      return redirect(`/${step.language}/account/bookings/${number}`, {
        headers: {
          'Set-Cookie': keepJar(step.visit, { ...step.jar, checkout: null }),
        },
      });
    }

    const jar = withBooking(step.jar, {
      id: booking.id,
      key: booking.accessKey,
      number: booking.number,
    });

    return redirect(`/${step.language}/bookings/${number}`, {
      headers: { 'Set-Cookie': keepJar(step.visit, jar) },
    });
  } catch (error) {
    return refused(problemOf(error, 'book', step.visit.site.id));
  }
};

/**
 * A reload after a booking whose answer never arrived. TMS, asked with this browser's hold key,
 * says the hold became a booking; asked to confirm it again with the same booking key and the
 * details the visitor booked with, it answers that booking, which then opens here. TMS is asked
 * only when it says the hold is booked, so recovering never books. Without those details (the
 * cookie had no room for them) nothing is asked, and the page says where the booking is.
 */
const recover = async (step: Step) => {
  const checkout = step.current;

  if (!checkout?.hold) return refused('holdExpired');

  const now = await heldNow(step.visit, checkout);

  if (!now?.booked) return refused('holdExpired');

  const details = Ordered.safeParse(checkout.draft);

  if (!details.success) return refused('unrecovered');

  return opened(
    step,
    checkout.hold,
    orderOf(details.data, checkout.counts, checkout.bookingAttempt),
  );
};

/**
 * The last step: the seats must still be held and the price the one the visitor accepted; then
 * TMS confirms the hold as the booking. A retry after a lost answer gets the same booking back.
 */
const book = async (step: Step, form: BookForm) => {
  const checkout = step.current;

  if (!checkout?.hold) return refused('holdExpired');

  const { counts } = checkout;
  const wanted = counts.adults + counts.children + counts.infants;
  const settings = await step.visit.tms.site();
  const fields = problemsOf(form, settings.travellerDetails);

  if (form.travellers.length !== wanted) return refused('invalid');

  if (Object.keys(fields).length) return refused('invalid', { fields });

  const now = await heldNow(step.visit, checkout);

  if (!now?.live && !now?.booked)
    return kept(step, { ok: false, problem: 'holdExpired' }, { ...checkout, hold: null });

  if (!now.booked) {
    try {
      const quote = await quoted(
        step,
        counts,
        form.travellers.map((traveller) => traveller.singleRoom),
      );

      if (quote.total !== form.acceptedTotal) return refused('priceChanged', { quote });
    } catch (error) {
      return refused(problemOf(error, 'quote', step.visit.site.id));
    }
  }

  return opened(step, checkout.hold, orderOf(form, counts, checkout.bookingAttempt));
};

const release = async (step: Step, tourId: string) => {
  await letGo(step, step.current);

  return redirect(`/${step.language}/tours/${tourId}`, {
    headers: {
      'Set-Cookie': keepJar(step.visit, { ...step.jar, checkout: null }),
    },
  });
};

/** The checkout's action: one step, by its intent. */
export const checkoutAction = async (
  visit: SiteRequest,
  request: Request,
  departureId: string,
  language: Language,
) => {
  const asked = Intent.safeParse(await request.json().catch(() => null));

  if (!asked.success) return refused('invalid');

  const jar = jarOf(request, visit.vault);
  const current = jar.checkout?.departureId === departureId ? jar.checkout : null;
  const step: Step = { visit, request, departureId, language, jar, current };
  const intent = asked.data;

  try {
    switch (intent.intent) {
      case 'prepare':
        return await prepare(step, intent.counts);
      case 'hold':
        return await hold(step, intent.counts);
      case 'quote':
        return await requote(step, intent.singleRooms);
      case 'draft':
        return saveDraft(step, intent.draft);
      case 'book':
        return await book(step, intent.form);
      case 'release':
        return await release(step, intent.tourId);
      case 'recover':
        return await recover(step);
    }
  } catch (error) {
    // TMS failed outside a step's own checks (its settings, say): the step says so in the page,
    // which keeps what was typed, and a retry reuses the same keys.
    logger.error({ err: error, site: visit.site.id, step: intent.intent }, 'the checkout failed');

    return refused('failed');
  }
};
