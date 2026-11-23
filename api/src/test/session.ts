import { randomUUID } from 'node:crypto';
import { CORE_API_PREFIX } from '@erxes/core-contract';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { vi } from 'vite-plus/test';
import { config, PLUGIN } from '#/config.ts';

/**
 * Stands in for core's signing key: core's JWKS address answers with a test key, and every
 * other fetch goes through. Returns signers of the tokens core issues: a member's session
 * token for this plugin, a customer's access token for one portal, and a portal's token for one
 * of its customer keys.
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

  const session = (orgId: string, userId: string, permissions: string[]) =>
    new SignJWT({
      org: orgId,
      role: 'member',
      permissions,
      tier: 'pro',
      access: 'full',
      saas: false,
      bundles: [],
    })
      .setProtectedHeader({ alg: 'ES256', kid: 'test', typ: 'erxes-plugin-session+jwt' })
      .setIssuer('erxes-core')
      .setAudience(PLUGIN)
      .setSubject(userId)
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(privateKey);

  const customer = (orgId: string, customerId: string, portalId: string, expiresIn = '15m') =>
    new SignJWT({ org: orgId, pid: portalId })
      .setProtectedHeader({ alg: 'ES256', kid: 'test', typ: 'customer+jwt' })
      .setIssuer('erxes-core')
      .setAudience('erxes-customer')
      .setSubject(customerId)
      .setIssuedAt()
      .setExpirationTime(expiresIn)
      .sign(privateKey);

  const portal = (
    orgId: string,
    portalId: string,
    keyId: string = randomUUID(),
    expiresIn = '15m',
  ) =>
    new SignJWT({ org: orgId, kid: keyId })
      .setProtectedHeader({ alg: 'ES256', kid: 'test', typ: 'portal+jwt' })
      .setIssuer('erxes-core')
      .setAudience('erxes-portal')
      .setSubject(portalId)
      .setIssuedAt()
      .setExpirationTime(expiresIn)
      .sign(privateKey);

  return { session, customer, portal };
};
