import { and, eq } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { uniqueViolation } from '#/db/client.ts';
import type { PluginMember } from '@erxes/plugin-sdk';
import type { Tx } from '#/db/client.ts';
import { changedFields, changedSummary, publishEvent, recordAudit } from '#/db/outbox.ts';
import { BOOKING_CHANNELS, channels } from '#/db/schema/catalog.ts';
import { reads, writes } from '#/orpc.ts';
import { filterSql, type ListFields, ListQuery, searchSql } from '../listFilter.ts';
import { conflict, found, Id, keyset, Name, Page, pageOf, Percent, Text } from '../shared.ts';
import { channelColumns, loadChannel } from './allocation.ts';

const Channel = createSelectSchema(channels).omit({ orgId: true });

const Fields = z.object({
  name: Name,
  kind: z.enum(BOOKING_CHANNELS).optional(),
  commissionPercent: Percent.optional(),
  active: z.boolean().optional(),
  notes: Text.optional(),
});

const NAME_INDEX = 'tms_channels_org_name_key';

const nameTaken = (name: string) => (error: unknown) => {
  if (uniqueViolation(error) === NAME_INDEX) {
    throw conflict('Another channel has this name', { name });
  }

  throw error;
};

export const CHANNEL_FILTER = {
  'subject.name': { type: 'text', on: channels.name },
  'subject.kind': { type: 'select', on: channels.kind },
  'subject.active': { type: 'boolean', on: channels.active },
  'subject.commissionPercent': { type: 'number', on: channels.commissionPercent },
  'subject.createdBy': { type: 'member', on: channels.createdBy },
} satisfies ListFields;

const list = reads(PERMISSIONS.view)
  .input(Page.extend(ListQuery))
  .output(z.object({ items: z.array(Channel), nextCursor: z.string().nullable() }))
  .handler(async ({ input, context: { tx, member } }) => {
    const page = keyset(channels, channels.id, [channels.name], 'asc', input.cursor);

    const rows = await tx
      .select(channelColumns)
      .from(channels)
      .where(
        and(
          searchSql(input.search, channels.name),
          filterSql('Channels', CHANNEL_FILTER, input.filter, member),
          page.after,
        ),
      )
      .orderBy(...page.orderBy)
      .limit(input.limit + 1);

    return pageOf(rows, input.limit);
  });

const get = reads(PERMISSIONS.view)
  .input(z.object({ id: Id }))
  .output(Channel)
  .handler(async ({ input, context: { tx } }) => loadChannel(tx, input.id));

type ChannelRow = z.infer<typeof Channel>;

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

const create = writes(PERMISSIONS.channelManage)
  .input(Fields)
  .output(Channel)
  .handler(async ({ input, context: { tx, member } }) => {
    const [channel] = await tx
      .insert(channels)
      .values({ ...input, orgId: member.orgId, createdBy: member.userId })
      .returning(channelColumns)
      .catch(nameTaken(input.name));

    const saved = found(channel, 'The channel was not saved');

    await announce(tx, member, saved);

    return saved;
  });

const update = writes(PERMISSIONS.channelManage)
  .input(Fields.partial().extend({ id: Id }))
  .output(Channel)
  .handler(async ({ input: { id, ...fields }, context: { tx, member } }) => {
    const before = await loadChannel(tx, id);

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

    if (changed.length) await announce(tx, member, saved, changed);

    return saved;
  });

export const channelProcedures = { list, get, create, update };
