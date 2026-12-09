import type { SiteRequest } from '../context.ts';
import { logger } from '../../server/logger.ts';

// What the sign-in and sign-up pages read from core before a traveller types anything.

/** The ways the portal lets travellers in now, as core says: what it turned on and can reach. */
export interface SignInMethods {
  email: boolean;
  phone: boolean;
}

/**
 * How the portal lets travellers sign in: by email when core can email codes, by phone when it
 * texts them or takes them texted back. Null when core doesn't answer or no way is on.
 */
export const methodsOf = async (visit: SiteRequest): Promise<SignInMethods | null> => {
  try {
    const methods = await visit.core.auth.methods();
    const ways = { email: methods.email, phone: methods.phone !== 'off' };

    return ways.email || ways.phone ? ways : null;
  } catch (error) {
    logger.error({ err: error, site: visit.site.id }, 'core did not answer how travellers sign in');

    return null;
  }
};

export type SignUpField = Awaited<
  ReturnType<SiteRequest['core']['auth']['fields']>
>['data'][number];

/** The portal's own sign-up fields; none when core doesn't answer. */
export const fieldsOf = async (visit: SiteRequest) =>
  visit.core.auth
    .fields()
    .then(({ data }) => data)
    .catch((error: unknown) => {
      logger.error({ err: error, site: visit.site.id }, 'core did not answer the sign-up fields');

      return [];
    });

/** A field's value as core takes it: a number, a yes, a list, or the words typed. */
export const valueFor = (field: SignUpField | undefined, value: string) => {
  if (field?.type === 'number') return Number(value);

  if (field?.type === 'boolean') return value === 'true';

  if (field?.type === 'multiSelect') return [value];

  return value;
};
