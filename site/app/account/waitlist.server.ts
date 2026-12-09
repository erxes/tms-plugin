import { ORPCError } from '@orpc/client';
import { randomBytes } from 'node:crypto';
import { data, redirect } from 'react-router';
import { logger } from '../../server/logger.ts';
import type { SiteRequest } from '../context.ts';
import { datesOf, momentOf } from '../format.ts';
import type { Language } from '../languages.ts';
import { endedOr } from './auth.server.ts';

// The page a waitlist offer's message links to. TMS answers only the signed-in traveller's own
// entry on this website's channel; another's is not found, as no entry at all is. Taking the offer
// confirms the seats TMS holds for it, by TMS's own hold rules: the page counts nothing.

type Me = ReturnType<SiteRequest['guest']>['me'];

type Entry = Awaited<ReturnType<Me['waitlist']['get']>>;

/** Where the entry stands for the traveller, by TMS's status and the offer's expiry. */
export type OfferState = 'offered' | 'waiting' | 'expired' | 'booked' | 'closed';

const stateOf = (entry: Entry, now: number): OfferState => {
  if (entry.status === 'offered') {
    const until = entry.offerExpiresAt ? Date.parse(entry.offerExpiresAt) : 0;

    return until > now ? 'offered' : 'expired';
  }

  if (entry.status === 'waiting') return 'waiting';

  if (entry.status === 'converted') return 'booked';

  if (entry.status === 'expired') return 'expired';

  return 'closed';
};

/** The entry, or null when it isn't the traveller's on this website. */
const entryOf = async (me: Me, id: string) => {
  try {
    return await me.waitlist.get({ id });
  } catch (error) {
    if (error instanceof ORPCError && (error.status === 404 || error.status === 400)) return null;

    throw error;
  }
};

/** The trip the entry waits for, when this website still shows it. */
const tripOf = async (visit: SiteRequest, departureId: string, language: Language) => {
  try {
    const departure = await visit.guest(null).departures.get({ id: departureId });
    const tour = await visit.tms.tours.get({ id: departure.tourId, language }).catch(() => null);

    return {
      name: tour?.name ?? departure.code,
      dates: datesOf(departure.startDate, departure.endDate, language),
    };
  } catch (error) {
    logger.warn(
      { err: error, site: visit.site.id },
      'the waitlist entry’s departure could not be read',
    );

    return null;
  }
};

/** The booking an accepted offer became, by its number, when it is in the account. */
const bookedNumber = async (me: Me, bookingId: string | null) => {
  if (!bookingId) return null;

  const mine = await me.bookings.list();

  return mine.find((booking) => booking.id === bookingId)?.number ?? null;
};

const nameOf = async (me: Me) => {
  const profile = await me.me().catch(() => null);

  return { firstName: profile?.firstName ?? '', lastName: profile?.lastName ?? '' };
};

export const myOffer = async (visit: SiteRequest, id: string, language: Language) => {
  const me = visit.guest(null).me;
  const entry = await entryOf(me, id);

  if (!entry) return null;

  const state = stateOf(entry, Date.now());

  const [trip, settings, number, name] = await Promise.all([
    tripOf(visit, entry.departureId, language),
    visit.tms.site(),
    state === 'booked' ? bookedNumber(me, entry.bookingId) : null,
    state === 'offered' ? nameOf(me) : null,
  ]);

  const until = entry.offerExpiresAt;

  return {
    id: entry.id,
    state,
    seats: entry.seats,
    /** 1, 2, …: one form part per seat offered. */
    seatNumbers: Array.from({ length: entry.seats }, (_, index) => index + 1),
    position: entry.position,
    trip,
    until: state === 'offered' && until ? momentOf(until, language, settings.timezone) : null,
    bookingNumber: number,
    traveller: name,
    // One per page shown: a second press, or a retry after a lost answer, books once.
    attempt: randomBytes(18).toString('base64url'),
  };
};

const text = (form: FormData, name: string) => {
  const value = form.get(name);

  return typeof value === 'string' ? value.trim().slice(0, 100) : '';
};

/** The passengers the form names, one per seat offered: the traveller first. */
const passengersOf = (form: FormData, seats: number) =>
  Array.from({ length: seats }, (_, index) => ({
    firstName: text(form, `firstName-${index + 1}`),
    lastName: text(form, `lastName-${index + 1}`),
  }));

type OfferProblem = 'missing' | 'gone' | 'refused';

const problemOf = (problem: OfferProblem, status = 200) => data({ problem }, { status });

/** Books the offer on its held seats, then opens the booking; TMS refuses what it can't book. */
export const takeOffer = async (
  visit: SiteRequest,
  request: Request,
  id: string,
  language: Language,
) => {
  const path = new URL(request.url).pathname;
  const form = await request.formData();
  const me = visit.guest(null).me;

  try {
    const entry = await entryOf(me, id);

    if (!entry?.holdId || stateOf(entry, Date.now()) !== 'offered') {
      return problemOf('gone');
    }

    const passengers = passengersOf(form, entry.seats);

    if (passengers.some((passenger) => !passenger.firstName)) {
      return problemOf('missing', 400);
    }

    const attempt = text(form, 'attempt');

    const booking = await visit.guest(null).holds.confirm({
      id: entry.holdId,
      passengers,
      ...(attempt.length >= 22 && { idempotencyKey: attempt }),
    });

    return redirect(`/${language}/account/bookings/${encodeURIComponent(booking.number)}`);
  } catch (error) {
    if (error instanceof ORPCError && [404, 409, 410].includes(error.status)) {
      return problemOf('gone');
    }

    if (error instanceof ORPCError && error.status === 400) {
      return problemOf('refused', 400);
    }

    return endedOr(error, visit, language, path);
  }
};
