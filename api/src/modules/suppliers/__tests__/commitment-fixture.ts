import { randomUUID } from 'node:crypto';
import { type Client, clientAs, daysFromNow, newOrg, openDeparture } from '#/test/helpers.ts';

const supplierService = async (client: Client) => {
  const supplier = await client.suppliers.create({ name: 'Khongor Camp' });

  const service = await client.suppliers.addService({
    supplierId: supplier.id,
    name: 'Ger stay',
    category: 'accommodation',
    unit: 'per_night',
    unitCost: 1250,
    currency: 'USD',
    capacity: 5,
  });

  return { supplier, service };
};

export const fixture = async (org = newOrg()) => {
  const client = clientAs(org);
  const { tour, departure } = await openDeparture(client);
  const { supplier, service } = await supplierService(client);

  await client.suppliers.setStatus({ id: supplier.id, status: 'approved' });

  const input = {
    id: randomUUID(),
    departureId: departure.id,
    supplierId: supplier.id,
    serviceId: service.id,
    title: 'Two nights for the group',
    category: service.category,
    unit: service.unit,
    startDate: departure.startDate,
    endDate: departure.endDate,
    quantity: 4,
    required: true,
    confirmBy: daysFromNow(-2),
    cancelBy: daysFromNow(7),
  };

  return { org, client, tour, departure, supplier, service, input };
};

type Update = Parameters<Client['supplierCommitments']['update']>[0];

export const changeFor = (
  row: Pick<Update, 'id'> & { version: number },
  change: Update['change'],
): Update => ({ id: row.id, expectedVersion: row.version, requestId: randomUUID(), change });
