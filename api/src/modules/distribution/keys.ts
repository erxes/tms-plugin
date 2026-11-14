import { createHash, randomBytes } from 'node:crypto';
import { and, desc, eq, getTableColumns, isNull } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { recordAudit } from '#/db/outbox.ts';
import { API_SCOPES, apiKeys } from '#/db/schema/distribution.ts';
import { reads, writes } from '#/orpc.ts';
import { conflict, found, Id, Name } from '../shared.ts';
import { loadChannel } from './allocation.ts';

const MARK = 'tmsk';

const { orgId, keyHash, ...columns } = getTableColumns(apiKeys);

const ApiKey = createSelectSchema(apiKeys, { scopes: z.array(z.enum(API_SCOPES)) }).omit({
  orgId: true,
  keyHash: true,
});

export const hashKey = (key: string) => createHash('sha256').update(key).digest('hex');

export const orgOfKey = (key: string) => {
  const [mark, org, secret, ...rest] = key.split('.');

  if (mark !== MARK || !org || !secret || rest.length) return null;

  const name = Buffer.from(org, 'base64url').toString('utf8');

  return /^[\x21-\x7e]{1,200}$/.test(name) ? name : null;
};

const newKey = (org: string) => {
  const secret = randomBytes(32).toString('base64url');

  return {
    key: `${MARK}.${Buffer.from(org, 'utf8').toString('base64url')}.${secret}`,
    prefix: secret.slice(0, 6),
  };
};

const list = reads(PERMISSIONS.channelManage)
  .input(z.object({ channelId: Id }))
  .output(z.array(ApiKey))
  .handler(async ({ input, context: { tx } }) =>
    tx
      .select(columns)
      .from(apiKeys)
      .where(eq(apiKeys.channelId, input.channelId))
      .orderBy(desc(apiKeys.createdAt), desc(apiKeys.id)),
  );

const create = writes(PERMISSIONS.channelManage)
  .input(
    z.object({
      channelId: Id,
      name: Name,
      scopes: z.array(z.enum(API_SCOPES)).min(1).max(API_SCOPES.length),
      expiresAt: z.coerce.date().nullable().default(null),
    }),
  )
  .output(ApiKey.extend({ key: z.string() }))
  .handler(async ({ input, context: { tx, member } }) => {
    const channel = await loadChannel(tx, input.channelId);

    if (input.expiresAt && input.expiresAt.getTime() <= Date.now()) {
      throw conflict('A key expires in the future');
    }

    const { key, prefix } = newKey(member.orgId);

    const [saved] = await tx
      .insert(apiKeys)
      .values({
        ...input,
        scopes: [...new Set(input.scopes)],
        orgId: member.orgId,
        prefix,
        keyHash: hashKey(key),
        createdBy: member.userId,
      })
      .returning(columns);

    const row = found(saved, 'The key was not saved');

    await recordAudit(tx, {
      orgId: member.orgId,
      userId: member.userId,
      action: 'tms.api_key.created',
      targetType: 'api_key',
      targetId: row.id,
      targetLabel: `${channel.name}: ${row.name}`,
      changes: { scopes: row.scopes, expiresAt: row.expiresAt },
    });

    return { ...row, key };
  });

const revoke = writes(PERMISSIONS.channelManage)
  .input(z.object({ id: Id }))
  .output(ApiKey)
  .handler(async ({ input, context: { tx, member } }) => {
    const [revoked] = await tx
      .update(apiKeys)
      .set({ revokedAt: new Date() })
      .where(and(eq(apiKeys.id, input.id), isNull(apiKeys.revokedAt)))
      .returning(columns);

    if (revoked) {
      await recordAudit(tx, {
        orgId: member.orgId,
        userId: member.userId,
        action: 'tms.api_key.revoked',
        targetType: 'api_key',
        targetId: revoked.id,
        targetLabel: revoked.name,
      });

      return revoked;
    }

    return found(
      (await tx.select(columns).from(apiKeys).where(eq(apiKeys.id, input.id)))[0],
      'No such key',
    );
  });

export const apiKeyProcedures = { list, create, revoke };
