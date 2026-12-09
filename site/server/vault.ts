import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';

// Seals what a visitor's browser keeps for this server and must not read or change: their checkout
// and the guest keys to their bookings ride in a cookie, sealed with AES-256-GCM under a key made
// for one site (HKDF), so another site's cookie, or a changed one, opens as nothing.

const IV_BYTES = 12;
const TAG_BYTES = 16;

export interface Vault {
  /** The value as text a cookie can carry. */
  seal: (value: unknown) => string;
  /** The value sealed here for this site, or null for anything else. */
  open: (text: string) => unknown;
}

export const vaultFor = (secret: string, siteId: string): Vault => {
  const key = Buffer.from(hkdfSync('sha256', secret, 'tms-site-checkout', `site:${siteId}`, 32));

  return {
    seal: (value) => {
      const iv = randomBytes(IV_BYTES);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      const body = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);

      return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
    },
    open: (text) => {
      const sealed = Buffer.from(text, 'base64url');

      if (sealed.length <= IV_BYTES + TAG_BYTES) return null;

      try {
        const decipher = createDecipheriv('aes-256-gcm', key, sealed.subarray(0, IV_BYTES));

        decipher.setAuthTag(sealed.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));

        const body = Buffer.concat([
          decipher.update(sealed.subarray(IV_BYTES + TAG_BYTES)),
          decipher.final(),
        ]);

        const value: unknown = JSON.parse(body.toString('utf8'));

        return value;
      } catch {
        // Not sealed here, for this site, or changed since: a forged or stale cookie is no error,
        // the visitor simply has no checkout.
        return null;
      }
    },
  };
};
