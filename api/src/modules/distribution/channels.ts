import { passCoreError } from '@erxes/plugin-sdk';
import { compileFilter, type FilterFields } from '@erxes/plugin-sdk/filter';
import { ORPCError } from '@orpc/server';
import { type AnyColumn, and, eq } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PLUGIN } from '#/config.ts';
import { PERMISSIONS, core } from '#/core.ts';
import { type Tx, uniqueViolation, withOrg } from '#/db/client.ts';
import type { PluginMember } from '@erxes/plugin-sdk';
import { changedFields, changedSummary, publishEvent, recordAudit } from '#/db/outbox.ts';
import { API_SCOPES, BOOKING_CHANNELS, channels } from '#/db/schema/catalog.ts';
import { callsCore, reads, readsCore } from '#/orpc.ts';
import {
  conflict,
  found,
  Id,
  listQuery,
  Name,
  Page,
  pageOf,
  Percent,
  refuse,
  searchSql,
  sortedKeyset,
  Text,
} from '../shared.ts';
import { channelColumns, loadChannel } from './allocation.ts';
import {
  attachPortal,
  detachPortal,
  keepSharedPortal,
  Origins,
  portalIfSaved,
  savePortal,
} from './portals.ts';

const Channel = createSelectSchema(channels, { portalScopes: z.array(z.enum(API_SCOPES)) }).omit({
  orgId: true,
});

const Fields = z.object({
  name: Name,
  kind: z.enum(BOOKING_CHANNELS).optional(),
  commissionPercent: Percent.optional(),
  active: z.boolean().optional(),
  notes: Text.optional(),
  origins: Origins.optional(),
  /** What the portal's server, with a portal key from core, may do through the website API. */
  portalScopes: z
    .array(z.enum(API_SCOPES))
    .max(API_SCOPES.length)
    .transform((scopes) => [...new Set(scopes)])
    .optional(),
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

/** One channel; a channel without a portal yet gets its portal in core here. */
const get = readsCore(PERMISSIONS.view)
  .input(z.object({ id: Id }))
  .output(Channel)
  .handler(async ({ input, context: { member } }) => {
    const channel = await withOrg(member.orgId, (tx) => loadChannel(tx, input.id));

    return { ...channel, portalId: await portalIfSaved(member.orgId, channel) };
  });

type ChannelRow = z.infer<typeof Channel>;

type ChannelFields = Partial<z.infer<typeof Fields>>;

const switchedSummary = (channel: ChannelRow, changed: string[]) => {
  if (changed.length === 1 && changed[0] === 'active') {
    return `${channel.active ? 'Switched on' : 'Switched off'} ${channel.name}`;
  }

  return changedSummary(changed, channel.name);
};

const announce = (tx: Tx, member: PluginMember, channel: ChannelRow, changed?: string[]) =>
  publishEvent(tx, {
    orgId: member.orgId,
    type: changed ? 'tms.channel.updated' : 'tms.channel.created',
    entityType: 'channel',
    entityId: channel.id,
    payload: { channelId: channel.id, name: channel.name, active: channel.active, changed },
    summary: changed ? switchedSummary(channel, changed) : `Added sales channel ${channel.name}`,
    actorUserId: member.userId,
  });

/** Saves the channel, then its portal in core; `get` saves the portal if core was down. */
const create = callsCore(PERMISSIONS.channelManage)
  .input(Fields)
  .output(Channel)
  .handler(async ({ input, context: { member } }) => {
    const saved = await withOrg(member.orgId, async (tx) => {
      const [channel] = await tx
        .insert(channels)
        .values({ ...input, orgId: member.orgId, createdBy: member.userId })
        .returning(channelColumns)
        .catch(nameTaken(input.name));

      const row = found(channel, 'The channel was not saved');

      await announce(tx, member, row);

      return row;
    });

    return { ...saved, portalId: await portalIfSaved(member.orgId, saved) };
  });

const updateRow = async (tx: Tx, member: PluginMember, id: string, fields: ChannelFields) => {
  const before = await loadChannel(tx, id);

  if (before.portalShared && fields.origins !== undefined)
    throw refuse(
      'BAD_REQUEST',
      'Its web addresses are the shared portal’s — change them in Settings › Portals',
    );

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

/** Saves the channel, then its name and web addresses in core, which sign-in checks. */
const update = callsCore(PERMISSIONS.channelManage)
  .input(Fields.partial().extend({ id: Id }))
  .output(Channel)
  .handler(async ({ input: { id, ...fields }, context: { member } }) => {
    const saved = await withOrg(member.orgId, (tx) => updateRow(tx, member, id, fields));

    // A shared channel's portal name and web addresses are the portal's, set in Settings › Portals.
    if (saved.portalShared) return saved;

    if (saved.portalId && fields.name === undefined && fields.origins === undefined) return saved;

    return { ...saved, portalId: await savePortal(member.orgId, saved) };
  });

/** A portal of the organisation in core, with its plugins; 404 when core has no such portal. */
const sharedPortal = (orgId: string, portalId: string) =>
  core
    .forOrg(orgId)
    .portals.get({ id: portalId })
    .catch((error: unknown) => {
      if (error instanceof ORPCError && error.code === 'NOT_FOUND')
        throw refuse('NOT_FOUND', 'No such portal');

      return passCoreError('portals')(error);
    });

/** The portals a channel may join, each with the plugins already on it. */
const portals = callsCore(PERMISSIONS.channelManage)
  .input(z.object({ id: Id }))
  .output(z.array(z.object({ id: z.string(), name: z.string(), plugins: z.array(z.string()) })))
  .handler(async ({ input, context: { member } }) => {
    await withOrg(member.orgId, (tx) => loadChannel(tx, input.id));

    const { data } = await core.forOrg(member.orgId).portals.list({});

    return data.map((portal) => ({ id: portal.id, name: portal.name, plugins: portal.plugins }));
  });

/**
 * Puts the channel on a portal made in Settings › Portals: travellers then sign in once for
 * every plugin on it. The channel's own portal stays in core, no record's.
 */
const attach = callsCore(PERMISSIONS.channelManage)
  .input(z.object({ id: Id, portalId: Id }))
  .output(Channel)
  .handler(async ({ input, context: { member } }) => {
    const channel = await withOrg(member.orgId, (tx) => loadChannel(tx, input.id));

    const portal = await sharedPortal(member.orgId, input.portalId);

    if (portal.plugins.includes(PLUGIN))
      throw refuse(
        'BAD_REQUEST',
        'That portal already has a sales channel on it — a portal takes one',
      );

    // Core's attach runs inside the channel's transaction, so a refusal from core changes nothing
    // here, and before the channel's audit entry: that entry holds the organisation's audit
    // chain until commit, and core's own entry for the attach would wait on it.
    return withOrg(member.orgId, async (tx) => {
      await keepSharedPortal(tx, channel.id, input.portalId, portal.origins);
      await attachPortal(member.orgId, channel.id, input.portalId);
      await recordAudit(tx, {
        orgId: member.orgId,
        userId: member.userId,
        action: 'tms.channel.portal_attached',
        targetType: 'channel',
        targetId: channel.id,
        targetLabel: channel.name,
        changes: { portalId: input.portalId },
      });

      return loadChannel(tx, channel.id);
    });
  });

/**
 * Takes the channel off the portal it shares and makes it one of its own again, so its web
 * addresses are its to edit. The shared portal and its accounts stay the organisation's.
 */
const detach = callsCore(PERMISSIONS.channelManage)
  .input(z.object({ id: Id }))
  .output(Channel)
  .handler(async ({ input, context: { member } }) => {
    const channel = await withOrg(member.orgId, (tx) => loadChannel(tx, input.id));

    if (!channel.portalShared) throw refuse('BAD_REQUEST', 'This channel is on its own portal');

    await detachPortal(member.orgId, channel.id).catch((error: unknown) => {
      if (error instanceof ORPCError && error.code === 'UNKNOWN_PORTAL') return;

      throw error;
    });

    // The channel's own portal starts at the shared portal's web addresses as they are now.
    const origins = channel.portalId
      ? await core
          .forOrg(member.orgId)
          .portals.get({ id: channel.portalId })
          .then((portal) => portal.origins)
          .catch(() => channel.origins)
      : channel.origins;

    const portalId = await savePortal(member.orgId, { ...channel, origins });

    return withOrg(member.orgId, async (tx) => {
      await tx.update(channels).set({ origins }).where(eq(channels.id, channel.id));
      await recordAudit(tx, {
        orgId: member.orgId,
        userId: member.userId,
        action: 'tms.channel.portal_detached',
        targetType: 'channel',
        targetId: channel.id,
        targetLabel: channel.name,
        changes: { portalId },
      });

      return loadChannel(tx, channel.id);
    });
  });

export const channelProcedures = { list, get, create, update, portals, attach, detach };
