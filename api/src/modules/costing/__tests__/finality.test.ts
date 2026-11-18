import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { costs } from '#/db/schema/operations.ts';
import {
  ALL,
  type Client,
  clientAs,
  eventsOf,
  newOrg,
  openDeparture,
  racing,
} from '#/test/helpers.ts';

/** A running departure with one approved supplier's ger night, and a line planned from it. */
const costed = async (client: Client) => {
  const { departure } = await openDeparture(client, 10);
  const supplier = await client.suppliers.create({ name: 'Gobi Camp' });

  const service = await client.suppliers.addService({
    supplierId: supplier.id,
    name: 'Ger night',
    unitCost: 100_000,
    currency: 'MNT',
  });

  await client.suppliers.setStatus({ id: supplier.id, status: 'approved' });

  const line = await client.costs.addPlanned({
    departureId: departure.id,
    serviceId: service.id,
    quantity: 2,
  });

  await client.operations.markReady({ id: departure.id });
  await client.departures.start({ id: departure.id });

  return { departure, service, line };
};

describe('cost lines', () => {
  it('keeps an approved line final when an edit races the approval', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { line } = await costed(client);

    await client.costs.recordActual({ id: line.id, actualQuantity: 2, actualUnitCost: 110_000 });

    const approving = (tx: Tx) =>
      tx
        .update(costs)
        .set({ status: 'approved', approvedAt: new Date() })
        .where(eq(costs.id, line.id));

    await expect(
      racing(org, approving, () => client.costs.updatePlanned({ id: line.id, plannedQuantity: 9 })),
    ).rejects.toMatchObject({ code: 'CONFLICT', message: 'An approved cost is final' });

    const [kept] = await client.costs.list({ departureId: line.departureId });

    expect(kept).toMatchObject({ status: 'approved', plannedQuantity: 2 });
  });

  it("costs a line at a supplier's hidden rate only for a member who may see rates", async () => {
    const org = newOrg();
    const { departure, service } = await costed(clientAs(org));

    const planner = clientAs(
      org,
      ALL.filter((action) => action !== PERMISSIONS.supplierContract),
    );

    await expect(
      planner.costs.addPlanned({ departureId: departure.id, serviceId: service.id, quantity: 1 }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    const typed = await planner.costs.addPlanned({
      departureId: departure.id,
      serviceId: service.id,
      quantity: 1,
      unitCost: 95_000,
    });

    expect(typed).toMatchObject({ serviceId: service.id, plannedUnitCost: 95_000 });
  });

  it("leaves amounts off the departure's timeline, which members without cost access read", async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { line } = await costed(client);

    await client.costs.recordActual({ id: line.id, actualQuantity: 2, actualUnitCost: 110_000 });

    const recorded = (await eventsOf(org)).find(
      (event) => event.type === 'tms.cost.actual_recorded',
    );

    expect(recorded?.payload).toEqual({
      costId: line.id,
      departureId: line.departureId,
      category: 'other',
    });
  });
});
