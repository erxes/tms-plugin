import { DrizzleQueryError, eq, sql } from 'drizzle-orm';
import { DatabaseError } from 'pg';
import { describe, expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { bookings, holds, passengers } from '#/db/schema/bookings.ts';
import { departures } from '#/db/schema/catalog.ts';
import { clientAs, newOrg, openDeparture, people } from '#/test/helpers.ts';

/** The constraint a failed write broke, or the error when it wasn't a constraint. */
const brokenRule = async (write: () => Promise<unknown>) => {
  const error: unknown = await write().then(
    () => null,
    (failure: unknown) => failure,
  );

  const cause = error instanceof DrizzleQueryError ? error.cause : error;

  return cause instanceof DatabaseError ? cause.constraint : error;
};

/** A departure of 3 seats with a confirmed booking for 3: sold out. */
const soldOut = async () => {
  const org = newOrg();
  const client = clientAs(org);
  const { departure } = await openDeparture(client, 3);

  const booking = await client.bookings.create({
    departureId: departure.id,
    passengers: people(3),
  });

  await client.bookings.confirm({ id: booking.id });

  return { org, client, departure, booking };
};

// Writes that skip the API's seat check, as a future bug or a script would: the database
// refuses them at commit.
describe('the seat rule in the database', () => {
  it('refuses a hold, a passenger or fewer seats that would oversell a departure', async () => {
    const { org, departure, booking } = await soldOut();

    const extraHold = async () =>
      withOrg(org, (tx) =>
        tx.insert(holds).values({
          orgId: org,
          departureId: departure.id,
          seats: 1,
          expiresAt: sql`now() + interval '10 minutes'`,
          createdBy: 'script',
        }),
      );

    const extraPassenger = async () =>
      withOrg(org, (tx) =>
        tx
          .insert(passengers)
          .values({ orgId: org, bookingId: booking.id, departureId: departure.id }),
      );

    const fewerSeats = async () =>
      withOrg(org, (tx) =>
        tx.update(departures).set({ capacity: 2 }).where(eq(departures.id, departure.id)),
      );

    expect(await brokenRule(extraHold)).toBe('tms_departures_seat_count');
    expect(await brokenRule(extraPassenger)).toBe('tms_departures_seat_count');
    expect(await brokenRule(fewerSeats)).toBe('tms_departures_seat_count');
  });

  it('refuses confirming a second booking past the seats, and keeps what fits', async () => {
    const { org, client, departure } = await soldOut();

    const waiting = await client.bookings.create({
      departureId: departure.id,
      passengers: people(1),
      hold: false,
    });

    const confirmAnyway = async () =>
      withOrg(org, (tx) =>
        tx.update(bookings).set({ status: 'confirmed' }).where(eq(bookings.id, waiting.id)),
      );

    expect(await brokenRule(confirmAnyway)).toBe('tms_departures_seat_count');

    // A lapsed hold keeps no seats, so a write that only lets one lapse passes.
    await withOrg(org, (tx) =>
      tx.insert(holds).values({
        orgId: org,
        departureId: departure.id,
        seats: 1,
        expiresAt: sql`now() - interval '1 minute'`,
        createdBy: 'script',
      }),
    );

    expect(await client.departures.get({ id: departure.id })).toMatchObject({
      confirmedSeats: 3,
      availableSeats: 0,
    });
  });

  it('refuses rows no booking or hold can have', async () => {
    const { org, departure, booking } = await soldOut();

    expect(
      await brokenRule(async () =>
        withOrg(org, (tx) =>
          tx.update(bookings).set({ paidAmount: -1 }).where(eq(bookings.id, booking.id)),
        ),
      ),
    ).toBe('tms_bookings_amounts_check');
    expect(
      await brokenRule(async () =>
        withOrg(org, (tx) =>
          tx.insert(holds).values({
            orgId: org,
            departureId: departure.id,
            seats: 0,
            expiresAt: sql`now()`,
            createdBy: 'script',
          }),
        ),
      ),
    ).toBe('tms_holds_seats_check');
  });
});
