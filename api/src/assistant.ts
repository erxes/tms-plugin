import type { PluginAssistantSkill } from '@erxes/core-contract';
import type { z } from 'zod';

type Skill = z.input<typeof PluginAssistantSkill>;

export const ASSISTANT_SKILLS = [
  {
    name: 'launch-tour',
    description: 'Set up a new tour and put its first departure on sale',
    instructions: `1. \`tms:tours.create\` with \`name\`, \`durationDays\`, \`currency\` and a \`description\`. Amounts everywhere are in the currency's minor units.
2. Itinerary: \`tms:itineraries.createDraft\` for the tour, \`tms:itineraries.saveDays\` with one entry per day (\`dayNumber\`, \`title\`), then \`tms:itineraries.publish\`.
3. \`tms:prices.create\` with at least an \`adult\` price for the tour. Child, infant and group prices are extra rules.
4. \`tms:tours.setStatus\` to \`published\`. A refusal names what is missing: a description, a published itinerary or an adult price.
5. \`tms:departures.create\` with \`tourId\`, \`startDate\` (YYYY-MM-DD) and \`capacity\` (seats), then \`tms:departures.open\` to put it on sale. Open only when the member says so.`,
  },
  {
    name: 'book-travellers',
    description: 'Find a departure with seats, book travellers on it, take payment and confirm',
    instructions: `1. \`tms:departures.list\` with \`tourId\`, \`status: 'open'\` and a \`from\`/\`to\` window (YYYY-MM-DD). Check its \`availableSeats\` before you book; ask when two departures fit.
2. Optional: \`tms:prices.quote\` with \`departureId\` and \`passengers\` shows the price before booking.
3. \`tms:bookings.create\` with \`departureId\`, one \`passengers\` entry per traveller (\`firstName\`, \`passengerType\`), and the booker as \`customerId\` or \`contactName\` plus \`contactEmail\` or \`contactPhone\`. It holds the seats for the org's hold minutes. Send an \`idempotencyKey\` so a retry books once.
4. Payment: \`tms:payments.request\` opens an invoice with payment links for what is left or an \`amount\`; \`tms:payments.record\` records a bank transfer that already arrived. Both take minor units.
5. \`tms:bookings.confirm\` turns held seats into sold ones. Settings may need the deposit paid and passenger details first: a refusal says which; fill them with \`tms:passengers.update\`.`,
  },
  {
    name: 'run-departure',
    description: 'Get a departure ready to leave: checklist, guides and vehicles, sign-off, start',
    instructions: `1. \`tms:operations.readiness\` with the departure \`id\` lists what blocks it. \`tms:tasks.addChecklist\` adds the org's readiness tasks; \`tms:tasks.update\` with \`status: 'completed'\` marks one done.
2. Guides and vehicles: \`tms:resources.list\` by \`type\`, then \`tms:assignments.assign\` with \`departureId\` and \`resourceId\`. A busy resource is refused.
3. When \`blocking\` is empty, \`tms:operations.markReady\` with \`ready: true\` signs it off.
4. \`tms:operations.manifest\` is the passenger list for the guide.
5. \`tms:departures.start\` on the day: unconfirmed bookings lose their seats. \`tms:departures.complete\` after it returns. Ask before either.`,
  },
  {
    name: 'departure-profit',
    description: 'Plan and record what a departure costs, then report revenue, cost and margin',
    instructions: `1. \`tms:costs.addPlanned\` per service with \`departureId\`, \`quantity\` and \`unitCost\` (minor units), or a \`serviceId\` from \`tms:suppliers.get\` (its \`services\`) for its price.
2. After the trip, \`tms:costs.recordActual\` with what was really paid. \`tms:costs.approve\` approves a recorded cost; approve only when the member says so.
3. \`tms:reports.profitability\` with \`from\`/\`to\` (YYYY-MM-DD departure start dates) and optional \`tourId\` gives revenue, cost and margin per departure. \`tms:reports.channelSales\` splits sales by channel.
4. Say amounts in major units of each currency; never add up different currencies.`,
  },
] satisfies Skill[];
