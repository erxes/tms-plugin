import type { z } from 'zod';
import { assignmentWindow } from '../resources/assignment-window.ts';
import type { Notice } from '../shared.ts';
import { supplierReadiness } from '../suppliers/commitment-readiness.ts';
import type { ReadinessFacts, ReadinessDeparture } from './readiness-data.ts';
import { vehicleCoverage } from './vehicle-coverage.ts';

type Note = z.infer<typeof Notice>;

const note = (reason: string, params: Note['params'] = {}): Note => ({ reason, params });

// Warnings do not stop sign-off. The dashboard and sign-off share these checks.
export const evaluateReadiness = (
  departure: ReadinessDeparture,
  { checklist, assigned, commitments, blackouts }: ReadinessFacts,
  timezone: string,
  today: string,
) => {
  const vehicles = assigned.filter((row) => row.type === 'vehicle');

  const coverage = vehicles.length
    ? vehicleCoverage(vehicles, assignmentWindow(departure, timezone, {}))
    : null;

  const total = checklist.total;
  const done = checklist.done;

  const open = total - done;
  const confirmed = departure.confirmedSeats;

  const supplier = supplierReadiness(commitments, departure, today);
  const conflicts = blackouts.filter(({ advisory }) => !advisory);

  const blocking = [
    ...supplier.blocking,
    conflicts.length
      ? note('Resolve conflicting resource unavailability before departure ({{resources}}).', {
          resources: conflicts.map(({ name }) => name).join(', '),
        })
      : null,
    departure.fitPlanReviewedAt && confirmed === 0
      ? note('Confirm the FIT booking before marking this departure ready.')
      : null,
    open > 0
      ? note(
          open === 1
            ? '1 of {{total}} checklist tasks is open'
            : '{{open}} of {{total}} checklist tasks are open',
          { open, total },
        )
      : null,
    coverage && coverage.minimumSeats < confirmed
      ? note(
          'Vehicle capacity drops to {{seats}} during an assignment. Required capacity is {{confirmed}}.',
          {
            seats: coverage.minimumSeats,
            confirmed,
          },
        )
      : null,
  ].filter((item) => item !== null);

  const warnings = [
    ...supplier.warnings,
    coverage?.hasGap
      ? note('Part of the departure has no vehicle assigned. Check whether transport is needed.')
      : null,
    confirmed < departure.minParticipants
      ? note(
          confirmed === 1
            ? '1 confirmed passenger, below the minimum of {{minimum}}'
            : '{{confirmed}} confirmed passengers, below the minimum of {{minimum}}',
          { confirmed, minimum: departure.minParticipants },
        )
      : null,
    assigned.some((row) => row.type === 'guide') ? null : note('No guide assigned'),
  ].filter((item) => item !== null);

  return {
    checklist,
    assigned,
    supplier,
    conflicts,
    advisories: blackouts.filter(({ advisory }) => advisory),
    blocking,
    warnings,
    ready: blocking.length === 0,
  };
};
