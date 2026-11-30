import { type PluginMember, passCoreError } from '@erxes/plugin-sdk';
import { and, eq, inArray, sql, type Table } from 'drizzle-orm';
import { z } from 'zod';
import { core, type Permission, PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { bookings } from '#/db/schema/bookings.ts';
import { channels, departures, tours } from '#/db/schema/catalog.ts';
import { resources, suppliers } from '#/db/schema/operations.ts';
import {
  properties,
  PROPERTY_TYPES,
  type PropertyType,
  type PropertyValue,
} from '#/db/schema/properties.ts';
import { allowed, signedIn } from '#/orpc.ts';
import { conflict, Id, refuse } from '../shared.ts';

const RECORDS = {
  booking: { table: bookings, view: PERMISSIONS.bookingView, manage: PERMISSIONS.bookingManage },
  departure: { table: departures, view: PERMISSIONS.view, manage: PERMISSIONS.departureManage },
  tour: { table: tours, view: PERMISSIONS.view, manage: PERMISSIONS.tourManage },
  supplier: { table: suppliers, view: PERMISSIONS.view, manage: PERMISSIONS.supplierManage },
  resource: { table: resources, view: PERMISSIONS.view, manage: PERMISSIONS.resourceManage },
  channel: { table: channels, view: PERMISSIONS.view, manage: PERMISSIONS.channelManage },
} satisfies Record<PropertyType, { table: Table; view: Permission; manage: Permission }>;

const Value = z.json();
const Values = z.record(z.string(), Value);
const Patch = z.record(z.string().min(1).max(100), Value.nullable());

const Ref = z.object({ type: z.enum(PROPERTY_TYPES), id: Id });

const recordOf = async (tx: Tx, type: PropertyType, id: string) => {
  const { table } = RECORDS[type];
  const { rows } = await tx.execute(sql`select 1 from ${table} where ${table.id} = ${id}`);

  if (!rows.length) throw refuse('NOT_FOUND', 'No such {{type}}', { type });
};

const valuesOf = async (tx: Tx, type: PropertyType, id: string) => {
  await recordOf(tx, type, id);

  const [row] = await tx
    .select({ values: properties.values })
    .from(properties)
    .where(and(eq(properties.recordType, type), eq(properties.recordId, id)));

  return row?.values ?? {};
};

const checked = passCoreError('dataValues');

const checkPatch = (
  member: PluginMember,
  type: PropertyType,
  current: Record<string, PropertyValue>,
  patch: Record<string, PropertyValue | null>,
  create?: boolean,
) =>
  core
    .forOrg(member.orgId)
    .dataValues.check({
      recordType: `tms.${type}`,
      current,
      patch,
      userId: member.userId,
      appliesTo: {},
      ...(create && { create }),
    })
    .catch(checked);

const store = async (
  tx: Tx,
  member: PluginMember,
  type: PropertyType,
  id: string,
  current: Record<string, PropertyValue>,
  next: Record<string, PropertyValue>,
) => {
  const saved = await tx
    .insert(properties)
    .values({ orgId: member.orgId, recordType: type, recordId: id, values: next })
    .onConflictDoUpdate({
      target: [properties.orgId, properties.recordType, properties.recordId],
      set: { values: next, updatedAt: new Date() },
      setWhere: sql`${properties.values} = ${JSON.stringify(current)}::jsonb`,
    })
    .returning({ values: properties.values });

  if (!saved.length) throw conflict('These fields changed meanwhile. Open the record again.');

  await recordAudit(tx, {
    orgId: member.orgId,
    userId: member.userId,
    action: `tms.${type}.properties_changed`,
    targetType: `tms.${type}`,
    targetId: id,
    changes: { fields: Object.keys(next) },
  });
};

const kinds = Object.values(RECORDS);

const get = signedIn([...new Set(kinds.map((kind) => kind.view))], false)
  .route({
    summary:
      'Get the custom field values of one booking, departure, tour, supplier, resource or channel',
  })
  .input(Ref)
  .output(Values)
  .handler(async ({ input, context: { member } }) => {
    allowed(member, RECORDS[input.type].view, false);

    return withOrg(member.orgId, (tx) => valuesOf(tx, input.type, input.id));
  });

const save = signedIn([...new Set(kinds.map((kind) => kind.manage))], true)
  .route({
    summary:
      "Patch a record's custom field values, checked by core's Data Extensions, refused if changed meanwhile, and write audit",
  })
  .input(Ref.extend({ patch: Patch }))
  .output(Values)
  .handler(async ({ input: { type, id, patch }, context: { member } }) => {
    allowed(member, RECORDS[type].manage, true);

    const current = await withOrg(member.orgId, (tx) => valuesOf(tx, type, id));
    const { values } = await checkPatch(member, type, current, patch);

    await withOrg(member.orgId, (tx) => store(tx, member, type, id, current, values));

    return values;
  });

export const propertyProcedures = { get, save };

/** The patch a create takes for its record type's fields. */
export const NewValues = Patch;

/**
 * The values a new record's fields take, checked as on a save and as a create (defaults fill,
 * a required field left empty is refused). `storeNew` writes them once the record's row exists.
 */
export const checkNewValues = async (
  member: PluginMember,
  type: PropertyType,
  patch: Record<string, PropertyValue | null>,
) => (await checkPatch(member, type, {}, patch, true)).values;

export const storeNew = async (
  tx: Tx,
  member: PluginMember,
  type: PropertyType,
  id: string,
  values: Record<string, PropertyValue>,
) => {
  if (Object.keys(values).length) await store(tx, member, type, id, {}, values);
};

export const dropProperties = (tx: Tx, type: PropertyType, ids: string[]) =>
  ids.length
    ? tx
        .delete(properties)
        .where(and(eq(properties.recordType, type), inArray(properties.recordId, ids)))
    : undefined;
