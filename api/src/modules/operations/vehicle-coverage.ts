import type { AssignmentWindow } from '../resources/assignment-window.ts';

interface VehicleWindow extends AssignmentWindow {
  capacity: number | null;
}

/** Count seats between changes, so vehicles that hand off at the same instant never overlap. */
export const vehicleCoverage = (vehicles: VehicleWindow[], departure: AssignmentWindow) => {
  const from = departure.startsAt.getTime();
  const to = departure.endsAt.getTime();

  const changes = vehicles.flatMap(({ startsAt, endsAt, capacity }) => [
    { at: startsAt.getTime(), vehicles: 1, seats: capacity ?? 0 },
    { at: endsAt.getTime(), vehicles: -1, seats: -(capacity ?? 0) },
  ]);

  let previous = from;
  let assigned = 0;
  let seats = 0;
  let minimumSeats = Number.POSITIVE_INFINITY;
  let hasGap = false;

  for (const change of changes.toSorted((left, right) => left.at - right.at)) {
    if (change.at > previous) {
      if (assigned > 0) minimumSeats = Math.min(minimumSeats, seats);
      else if (previous < to && change.at > from) hasGap = true;
    }

    assigned += change.vehicles;
    seats += change.seats;
    previous = change.at;
  }

  return { minimumSeats, hasGap: hasGap || previous < to };
};
