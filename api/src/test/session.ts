import { randomUUID } from 'node:crypto';
import { CORE_API_PREFIX } from '@erxes/core-contract';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { vi } from 'vite-plus/test';
import { config, PLUGIN } from '#/config.ts';
import type { MemberPlan } from './helpers.ts';

/**
 * Stands in for core's signing key: core's JWKS address answers with a test key, and every
 * other fetch goes through. Returns signers of the tokens core issues: a member's session
 * token for this plugin, a customer's access token for one portal, and a portal's token for one
 * of its keys (secret or publishable).
 */
export const fakeCoreTokens = async () => {
  const { privateKey, publicKey } = await generateKeyPair('ES256');
  const key = { ...(await exportJWK(publicKey)), kid: 'test', alg: 'ES256', use: 'sig' };
  const jwks = `${config.coreUrl.replace(/\/+$/, '')}${CORE_API_PREFIX}/.well-known/jwks.json`;
  const passThrough = globalThis.fetch;

  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = input instanceof Request ? input.url : input.toString();

    return url === jwks ? Response.json({ keys: [key] }) : passThrough(input, init);
  });

  /**
   * Self-hosted unless `plan` says erxes.io and its tier. Core signs Starter as `free` with
   * `starter: true`, so plugins on an older SDK read it as Free.
   */
  const session = (
    orgId: string,
    userId: string,
    permissions: string[],
    { tier, saas }: MemberPlan = { tier: 'pro', saas: false },
  ) =>
    new SignJWT({
      org: orgId,
      role: 'member',
      permissions,
      saas,
      ...(tier === 'starter' ? { tier: 'free', starter: true } : { tier }),
      access: 'full',
      bundles: [],
    })
      .setProtectedHeader({ alg: 'ES256', kid: 'test', typ: 'erxes-plugin-session+jwt' })
      .setIssuer('erxes-core')
      .setAudience(PLUGIN)
      .setSubject(userId)
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(privateKey);

  /** With `agentId`, one core minted for its agent talking to the customer. */
  const customer = (
    orgId: string,
    customerId: string,
    portalId: string,
    expiresIn = '15m',
    agentId?: string,
  ) =>
    new SignJWT({ org: orgId, pid: portalId, ...(agentId && { sid: `agent:${agentId}` }) })
      .setProtectedHeader({ alg: 'ES256', kid: 'test', typ: 'customer+jwt' })
      .setIssuer('erxes-core')
      .setAudience('erxes-customer')
      .setSubject(customerId)
      .setIssuedAt()
      .setExpirationTime(expiresIn)
      .sign(privateKey);

  /**
   * A secret key's token (its server's) unless `kind` says publishable, traded by a browser at
   * `origin` or by an app without one.
   */
  const portal = (
    orgId: string,
    portalId: string,
    keyId: string = randomUUID(),
    expiresIn = '15m',
    { kind = 'secret', origin }: { kind?: 'secret' | 'publishable'; origin?: string } = {},
  ) =>
    new SignJWT({ org: orgId, kid: keyId, knd: kind, ...(origin && { ori: origin }) })
      .setProtectedHeader({ alg: 'ES256', kid: 'test', typ: 'portal+jwt' })
      .setIssuer('erxes-core')
      .setAudience('erxes-portal')
      .setSubject(portalId)
      .setIssuedAt()
      .setExpirationTime(expiresIn)
      .sign(privateKey);

  return { session, customer, portal };
};
