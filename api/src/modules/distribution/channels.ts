import { passCoreError, type PluginMember } from '@erxes/plugin-sdk';
import { compileFilter, type FilterFields } from '@erxes/plugin-sdk/filter';
import { type AnyColumn, and, count, eq, sql } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS, core } from '#/core.ts';
import { type Tx, uniqueViolation, withOrg } from '#/db/client.ts';
import { changedFields, publishEvent, recordAudit } from '#/db/outbox.ts';
import { logger } from '#/logger.ts';
import { API_SCOPES, BOOKING_CHANNELS, channels } from '#/db/schema/catalog.ts';
import { callsCore, reads, writes } from '#/orpc.ts';
import {
  conflict,
  found,
  Id,
  listQuery,
  Name,
  Page,
  pageOf,
  PaymentTerms,
  Percent,
  searchSql,
  sortedKeyset,
  Text,
} from '../shared.ts';
import { checkNewValues, NewValues, storeNew } from '../properties/properties.ts';
import { channelColumns, loadChannel } from './allocation.ts';
import { assertPortalFree, joinPortal, PortalChoice } from './portals.ts';
import { say, sayChanged } from '#/sentences.ts';
import { channelLimit, planLimit } from '../tiers.ts';

const Channel = createSelectSchema(channels, {
  portalScopes: z.array(z.enum(API_SCOPES)),
  paymentTerms: PaymentTerms.nullable(),
}).omit({
  orgId: true,
  origins: true,
  portalShared: true,
  // Settings › Payments serves it (`settings.payments`).
  bankTransfer: true,
});

const Fields = z.object({
  name: Name,
  kind: z.enum(BOOKING_CHANNELS).optional(),
  commissionPercent: Percent.optional(),
  active: z.boolean().optional(),
  notes: Text.optional(),
  /** What the portal's server, with a portal key from core, may do through the website API. */
  portalScopes: z
    .array(z.enum(API_SCOPES))
    .max(API_SCOPES.length)
    .transform((scopes) => [...new Set(scopes)])
    .optional(),
  /** Its own payment terms, ahead of the tour's and the organisation's; null: none. */
  paymentTerms: PaymentTerms.nullable().optional(),
});

const NAME_INDEX = 'tms_channels_org_name_key';

const nameTaken = (name: string) => (error: unknown) => {
  if (uniqueViolation(error) === NAME_INDEX) {
    throw conflict('Another channel has this name', {}, { name });
  }

  throw error;
};

export const CHANNEL_FILTER = {
  'subject.name': { type: 'text', expr: channels.name },
  'subject.kind': { type: 'select', expr: channels.kind },
  'subject.active': { type: 'boolean', expr: channels.active },
  'subject.commissionPercent': { type: 'number', expr: channels.commissionPercent },
  'subject.createdBy': { type: 'member', expr: channels.createdBy },
} satisfies FilterFields;

export const CHANNEL_SORTABLE = ['name', 'kind', 'commission'] as const;

const CHANNEL_SORTS = {
  name: channels.name,
  kind: channels.kind,
  commission: channels.commissionPercent,
} satisfies Record<(typeof CHANNEL_SORTABLE)[number], AnyColumn>;

const list = reads(PERMISSIONS.view)
  .route({
    summary: 'List sales channels, searched by name, filtered and sorted, a page at a time',
  })
  .input(Page.extend(listQuery(CHANNEL_SORTABLE)))
  .output(z.object({ items: z.array(Channel), nextCursor: z.string().nullable() }))
  .handler(async ({ input, context: { tx, member } }) => {
    const page = sortedKeyset(
      channels,
      channels.id,
      CHANNEL_SORTS,
      input.sort,
      { keys: [channels.name], order: 'asc' },
      input.cursor,
    );

    const rows = await tx
      .select(channelColumns)
      .from(channels)
      .where(
        and(
          searchSql(input.search, channels.name),
          compileFilter(CHANNEL_FILTER, input.filter, { me: member.userId }),
          page.after,
        ),
      )
      .orderBy(...page.orderBy)
      .limit(input.limit + 1);

    return pageOf(rows, input.limit);
  });

/** One channel, with the id of its portal in core, or null before a member picks one. */
const get = reads(PERMISSIONS.view)
  .route({ summary: 'Get one sales channel by id, with the id of its core portal or null' })
  .input(z.object({ id: Id }))
  .output(Channel)
  .handler(async ({ input, context: { tx } }) => loadChannel(tx, input.id));

type ChannelRow = z.infer<typeof Channel>;

type ChannelFields = Partial<z.infer<typeof Fields>>;

const switchedSummary = (channel: ChannelRow, changed: string[]) => {
  if (changed.length === 1 && changed[0] === 'active') {
    return say(channel.active ? 'channelOn' : 'channelOff', { channel: channel.name });
  }

  return sayChanged(changed, channel.name);
};

const announce = (tx: Tx, member: PluginMember, channel: ChannelRow, changed?: string[]) =>
  publishEvent(tx, {
    orgId: member.orgId,
    type: changed ? 'tms.channel.updated' : 'tms.channel.created',
    entityType: 'channel',
    entityId: channel.id,
    payload: { channelId: channel.id, name: channel.name, active: channel.active, changed },
    summary: changed
      ? switchedSummary(channel, changed)
      : say('channelAdded', { channel: channel.name }),
    actorUserId: member.userId,
  });

/**
 * Puts the channel on the portal the member chose, then keeps its id with an audit entry. Core
 * runs first and outside the channel's transaction: the audit entry holds the organisation's
 * audit chain until commit, and core's own entries for the portal would wait on it.
 */
const setPortalOf = async (
  member: PluginMember,
  channel: Pick<ChannelRow, 'id' | 'name' | 'portalId'>,
  choice: PortalChoice,
) => {
  const portalId = await joinPortal(member.orgId, channel, choice);

  return withOrg(member.orgId, async (tx) => {
    const [saved] = await tx
      .update(channels)
      .set({ portalId })
      .where(eq(channels.id, channel.id))
      .returning(channelColumns);

    await recordAudit(tx, {
      orgId: member.orgId,
      userId: member.userId,
      action: 'tms.channel.portal_set',
      targetType: 'channel',
      targetId: channel.id,
      targetLabel: channel.name,
      changes: { before: channel.portalId, after: portalId },
    });

    return found(saved, 'No such channel');
  });
};

/**
 * Saves the channel, then puts it on the portal the member chose, if any. A channel core could
 * not put on its portal is still made, without one; the member picks it again on the channel.
 */
const create = callsCore(PERMISSIONS.channelManage)
  .route({
    summary:
      'Create a sales channel (commission in percent) and put it on an existing or new core portal, if one is picked',
  })
  .input(Fields.extend({ portal: PortalChoice.optional(), values: NewValues.default({}) }))
  .output(Channel)
  .handler(async ({ input: { portal, values: patch, ...fields }, context: { member } }) => {
    if (portal?.kind === 'existing') await assertPortalFree(member.orgId, portal.portalId);

    const values = await checkNewValues(member, 'channel', patch);

    const saved = await withOrg(member.orgId, async (tx) => {
      if (fields.active !== false) await assertChannelRoom(tx, member);

      const [channel] = await tx
        .insert(channels)
        .values({ ...fields, orgId: member.orgId, createdBy: member.userId })
        .returning(channelColumns)
        .catch(nameTaken(fields.name));

      const row = found(channel, 'The channel was not saved');

      await announce(tx, member, row);
      await storeNew(tx, member, 'channel', row.id, values);

      return row;
    });

    if (!portal) return saved;

    return setPortalOf(member, saved, portal).catch((error: unknown) => {
      logger.warn(
        { err: error, orgId: member.orgId, channelId: saved.id },
        'no portal for the new channel',
      );

      return saved;
    });
  });

/**
 * Refuses one more active sales channel past what the organisation's plan holds. Inactive ones do
 * not count, so a member can switch one off to add another; two adds at once count in turn.
 */
const assertChannelRoom = async (tx: Tx, member: PluginMember) => {
  const limit = channelLimit(member);

  if (!limit) return;

  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('tms:channel-limit'))`);

  const [row] = await tx.select({ total: count() }).from(channels).where(eq(channels.active, true));

  if ((row?.total ?? 0) >= limit.max) throw planLimit(limit);
};

const updateRow = async (tx: Tx, member: PluginMember, id: string, fields: ChannelFields) => {
  const before = await loadChannel(tx, id);

  if (fields.active && !before.active) await assertChannelRoom(tx, member);

  const [channel] = await tx
    .update(channels)
    .set(fields)
    .where(eq(channels.id, id))
    .returning(channelColumns)
    .catch(nameTaken(fields.name ?? ''));

  if (fields.active !== undefined && fields.active !== before.active) {
    await recordAudit(tx, {
      orgId: member.orgId,
      userId: member.userId,
      action: fields.active ? 'tms.channel.activated' : 'tms.channel.deactivated',
      targetType: 'channel',
      targetId: id,
      targetLabel: before.name,
    });
  }

  const saved = found(channel, 'No such channel');
  const changed = changedFields(before, fields);

  if (changed.includes('portalScopes')) {
    await recordAudit(tx, {
      orgId: member.orgId,
      userId: member.userId,
      action: 'tms.channel.portal_scopes_changed',
      targetType: 'channel',
      targetId: id,
      targetLabel: saved.name,
      changes: { before: before.portalScopes, after: saved.portalScopes },
    });
  }

  if (changed.length) await announce(tx, member, saved, changed);

  return saved;
};

/** Saves the channel. Its portal's name and web addresses are core's, set in Settings › Portals. */
const update = writes(PERMISSIONS.channelManage)
  .route({
    summary:
      "Change a sales channel's name, kind, commission percent, active switch, notes or portal scopes, and write audit",
  })
  .input(Fields.partial().extend({ id: Id }))
  .output(Channel)
  .handler(async ({ input: { id, ...fields }, context: { tx, member } }) =>
    updateRow(tx, member, id, fields),
  );

/** The organisation's portals a channel may join, each with the plugins already on it. */
const portals = callsCore(PERMISSIONS.channelManage)
  .route({
    summary: "List the organisation's core portals a channel may join, each with the plugins on it",
  })
  .input(z.object({}))
  .output(z.array(z.object({ id: z.string(), name: z.string(), plugins: z.array(z.string()) })))
  .handler(async ({ context: { member } }) => {
    const { data } = await core
      .forOrg(member.orgId)
      .portals.list({})
      .catch(passCoreError('portals'));

    return data.map((portal) => ({ id: portal.id, name: portal.name, plugins: portal.plugins }));
  });

/** Moves the channel to a portal made in Settings › Portals, or to a new one. */
const setPortal = callsCore(PERMISSIONS.channelManage)
  .route({
    summary: 'Move a sales channel to an existing core portal or set up a new one, and write audit',
  })
  .input(z.object({ id: Id, portal: PortalChoice }))
  .output(Channel)
  .handler(async ({ input, context: { member } }) => {
    const channel = await withOrg(member.orgId, (tx) => loadChannel(tx, input.id));
    const { portal } = input;

    if (portal.kind === 'existing' && portal.portalId === channel.portalId) return channel;

    return setPortalOf(member, channel, portal);
  });

export const channelProcedures = { list, get, create, update, portals, setPortal };
