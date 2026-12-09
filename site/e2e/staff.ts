import { coreClient, pluginClient } from '../../e2e/fixtures.ts';
import { OWNER } from '../../e2e/owner.ts';
import { CORE, type SeededCompany, signedIn, STEPPE_OWNER, TMS } from './stack.ts';

// The company's office, for the checkout tests: it opens a date of its own for each test, so no
// test takes seats another counts, and it sees what the website booked.

const signIn = async (company: SeededCompany) => {
  const context = company.id === 'gobi' ? await signedIn(OWNER) : await signedIn(STEPPE_OWNER);

  return {
    context,
    core: coreClient(context, CORE),
    tms: await pluginClient(context, CORE, TMS),
  };
};

/** Each worker's office sessions: core allows a few sign-ins a minute from one address. */
const sessions = new Map<string, ReturnType<typeof signIn>>();

/** The company's owner, signed in to core and TMS once in this worker. */
export const office = (company: SeededCompany) => {
  const known = sessions.get(company.id) ?? signIn(company);

  sessions.set(company.id, known);

  return known;
};

const dayIn = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

/**
 * A new date on sale for the tour, months after the seeded ones so the tour's next date and the
 * dates other tests count stay as they were.
 */
export const openDate = async (
  staff: Awaited<ReturnType<typeof office>>,
  tourId: string,
  capacity: number,
  daysAhead = 200 + Math.floor(Math.random() * 300),
) => {
  const made = await staff.tms.departures.create({
    tourId,
    startDate: dayIn(daysAhead),
    capacity,
  });

  await staff.tms.departures.open({ id: made.id });

  return made;
};

/** The bookings made on the date, as the office sees them. */
export const bookingsOn = async (staff: Awaited<ReturnType<typeof office>>, departureId: string) =>
  (await staff.tms.bookings.list({ departureId, limit: 50 })).items;
