import { asc, eq } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { uniqueViolation } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { BOOKING_CHANNELS, channels } from '#/db/schema/catalog.ts';
import { reads, writes } from '#/orpc.ts';
import { conflict, found, Id, Name, Percent, Text } from '../shared.ts';
import { channelColumns, loadChannel } from './allocation.ts';

const Channel = createSelectSchema(channels).omit({ orgId: true });

const Fields = z.object({
  name: Name,
  kind: z.enum(BOOKING_CHANNELS).default('api'),
  commissionPercent: Percent.default(0),
  active: z.boolean().default(true),
  notes: Text.default(''),
});

const NAME_INDEX = 'tms_channels_org_name_key';

const nameTaken = (name: string) => (error: unknown) => {
  if (uniqueViolation(error) === NAME_INDEX) {
    throw conflict('Another channel has this name', { name });
  }

  throw error;
};

const list = reads(PERMISSIONS.view)
  .output(z.array(Channel))
  .handler(async ({ context: { tx } }) =>
    tx.select(channelColumns).from(channels).orderBy(asc(channels.name), asc(channels.id)),
  );

const get = reads(PERMISSIONS.view)
  .input(z.object({ id: Id }))
  .output(Channel)
  .handler(async ({ input, context: { tx } }) => loadChannel(tx, input.id));

const create = writes(PERMISSIONS.channelManage)
  .input(Fields)
  .output(Channel)
  .handler(async ({ input, context: { tx, member } }) => {
    const [channel] = await tx
      .insert(channels)
      .values({ ...input, orgId: member.orgId, createdBy: member.userId })
      .returning(channelColumns)
      .catch(nameTaken(input.name));

    return found(channel, 'The channel was not saved');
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

    return found(channel, 'No such channel');
  });

export const channelProcedures = { list, get, create, update };
