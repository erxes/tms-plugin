import { ORPCError } from '@orpc/client';
import { data, redirect } from 'react-router';
import { logger } from '../../server/logger.ts';
import { jarOf, keepJar } from '../checkout/jar.server.ts';
import type { SiteRequest } from '../context.ts';
import { datesOf, moneyOf } from '../format.ts';
import type { Language } from '../languages.ts';

// The signed-in traveller's bookings: what TMS lists under `/me`, grouped as they travel, and the
// guest bookings this browser keeps that they may add to their account themselves. Nothing joins
// an account because an email matches: only the traveller's own press, with the booking's key.

type Mine = Awaited<ReturnType<ReturnType<SiteRequest['guest']>['me']['bookings']['list']>>[number];

export type When = 'upcoming' | 'past' | 'cancelled';

const PAST = new Set(['completed', 'no_show']);

/** Upcoming until the trip starts (or while it runs), past after, cancelled whenever. */
const whenOf = (booking: Mine, today: string): When => {
  if (booking.status === 'cancelled') return 'cancelled';

  if (PAST.has(booking.status)) return 'past';

  return booking.startDate < today && booking.status !== 'in_progress' ? 'past' : 'upcoming';
};

/** Where its payment stands, by TMS's paid total. */
const paymentOf = (booking: Mine) => {
  if (booking.status === 'cancelled') return 'none' as const;

  if (booking.toPay <= 0) return 'paid' as const;

  return booking.paidAmount > booking.refundedAmount ? ('part' as const) : ('unpaid' as const);
};

/** Each tour's name in the page's language, when this site still sells it. */
const namesOf = async (visit: SiteRequest, ids: string[], language: Language) => {
  const names = await Promise.all(
    [...new Set(ids)].map(async (id) => {
      const tour = await visit.tms.tours.get({ id, language }).catch(() => null);

      return [id, tour?.name] as const;
    }),
  );

  return new Map(names);
};

export const myBookings = async (visit: SiteRequest, request: Request, language: Language) => {
  const [list, settings] = await Promise.all([
    visit.guest(null).me.bookings.list(),
    visit.tms.site(),
  ]);

  const names = await namesOf(
    visit,
    list.map((booking) => booking.tourId),
    language,
  );

  const money = (amount: number, currency: string) => moneyOf(amount, currency, language);
  const numbers = new Set(list.map((booking) => booking.number));

  return {
    bookings: list.map((booking) => ({
      number: booking.number,
      tourName: names.get(booking.tourId) ?? booking.tourName,
      startsOn: datesOf(booking.startDate, booking.startDate, language),
      status: booking.status,
      when: whenOf(booking, settings.today),
      payment: paymentOf(booking),
      total: money(booking.totalAmount, booking.currency),
      toPay:
        booking.toPay > 0 && booking.status !== 'cancelled'
          ? money(booking.toPay, booking.currency)
          : null,
    })),
    // Guest bookings made in this browser that aren't in the account yet.
    claimable: jarOf(request, visit.vault)
      .bookings.filter((kept) => !numbers.has(kept.number))
      .map((kept) => kept.number),
  };
};

export type ClaimAnswer = { ok: false; number: string; problem: 'gone' | 'elsewhere' | 'failed' };

/**
 * Adds a guest booking this browser keeps to the signed-in traveller's account, with its key, then
 * shows the account with it. The key stops working once claimed, and leaves the browser; a key that
 * no longer opens a booking (expired, stopped, another site's) leaves too.
 */
export const claimBooking = async (
  visit: SiteRequest,
  request: Request,
  number: string,
  language: Language,
) => {
  const jar = jarOf(request, visit.vault);
  const kept = jar.bookings.find((booking) => booking.number === number);

  const forgotten = keepJar(visit, {
    ...jar,
    bookings: jar.bookings.filter((booking) => booking.number !== number),
  });

  if (!kept) return data<ClaimAnswer>({ ok: false, number, problem: 'gone' });

  try {
    await visit.guest(kept.key).me.bookings.claim();

    return redirect(`/${language}/account?${new URLSearchParams({ added: number })}`, {
      headers: { 'Set-Cookie': forgotten },
    });
  } catch (error) {
    if (error instanceof ORPCError && error.status === 404) {
      return data<ClaimAnswer>(
        { ok: false, number, problem: 'gone' },
        { headers: { 'Set-Cookie': forgotten } },
      );
    }

    if (error instanceof ORPCError && error.status === 409) {
      return data<ClaimAnswer>({ ok: false, number, problem: 'elsewhere' });
    }

    if (error instanceof ORPCError && error.status === 401) throw error;

    logger.error({ err: error, site: visit.site.id }, 'TMS did not answer a claim');

    return data<ClaimAnswer>({ ok: false, number, problem: 'failed' });
  }
};

/** Redeem a code issued by the office while signed in to the booking's own portal. */
export const recoverBooking = async (visit: SiteRequest, language: Language, code: string) => {
  if (!/^trk_[\w-]{43}$/.test(code)) return data({ recovered: false as const }, { status: 400 });

  try {
    const booking = await visit.guest(code).me.bookings.claim();

    return redirect(`/${language}/account?${new URLSearchParams({ added: booking.number })}`);
  } catch (error) {
    if (error instanceof ORPCError && (error.status === 404 || error.status === 409)) {
      return data({ recovered: false as const }, { status: error.status });
    }

    throw error;
  }
};
