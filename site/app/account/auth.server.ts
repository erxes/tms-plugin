import { ORPCError } from '@orpc/client';
import { data, redirect } from 'react-router';
import { z } from 'zod';
import { logger } from '../../server/logger.ts';
import { sessionCookie, sessionFrom } from '../../server/session.ts';
import type { SiteRequest } from '../context.ts';
import { type SignUpField, valueFor } from './signInPage.server.ts';

// Signing a traveller in and up through core's portal sign-in (`/portal/auth/*`), from this
// site's server: core sends the code and gives the tokens; this server keeps them in the visitor's
// session cookie. No password, and no sign-in of this site's own.

/** Why core refused a step, in words the pages have for each. */
export type AuthProblem =
  | 'code'
  | 'tooMany'
  | 'unavailable'
  | 'noAccount'
  | 'pending'
  | 'field'
  | 'invalid'
  | 'failed';

const CORE_CODES: Record<string, AuthProblem> = {
  INVALID_CODE: 'code',
  TOO_MANY_CODES: 'tooMany',
  SIGN_IN_UNAVAILABLE: 'unavailable',
  NO_ACCOUNT: 'noAccount',
  CODE_PENDING: 'pending',
  INVALID_FIELD: 'field',
};

const problemOf = (error: unknown, visit: SiteRequest): AuthProblem => {
  if (error instanceof ORPCError) {
    const known = typeof error.code === 'string' ? CORE_CODES[error.code] : undefined;

    if (known) return known;

    if (error.status === 400) return 'invalid';
  }

  logger.error({ err: error, site: visit.site.id }, 'core did not answer a sign-in');

  return 'failed';
};

const Address = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('email'), value: z.email().max(254) }),
  z.object({
    kind: z.literal('phone'),
    value: z
      .string()
      .trim()
      .regex(/^\+?[\d\s-]{6,20}$/)
      .transform((phone) => phone.replaceAll(/[\s-]/g, '')),
  }),
]);

export type Address = z.infer<typeof Address>;

const Code = z
  .string()
  .trim()
  .regex(/^\d{6}$/);

/** The address a form sent, as core takes it. */
const addressIn = (form: FormData) =>
  Address.safeParse({ kind: form.get('kind'), value: form.get('value') });

/** Pages a traveller is never sent back to after signing in: the sign-in pages themselves. */
const SIGN_IN_PAGES = /^\/[a-z]{2}\/(sign-in|sign-up|sign-out)(\/|$)/;

/**
 * Where to go after signing in: the `next` page the request names, only when it resolves to this
 * site's own origin and one of its pages in the visitor's language; anything else is the account.
 * Only the path and query are kept, so no other host can ride along.
 */
export const safeReturnPath = (request: Request, language: string) => {
  const here = new URL(request.url);
  const asked = here.searchParams.get('next');
  const fallback = `/${language}/account`;

  if (!asked) return fallback;

  const target = URL.canParse(asked, here.origin) ? new URL(asked, here.origin) : null;

  if (
    !target ||
    target.origin !== here.origin ||
    !(target.pathname === `/${language}` || target.pathname.startsWith(`/${language}/`)) ||
    SIGN_IN_PAGES.test(target.pathname)
  ) {
    return fallback;
  }

  return `${target.pathname}${target.search}`;
};

/** What a step answers: a code on its way, or why not. */
export type StepAnswer =
  | {
      ok: true;
      address: Address;
      expiresInSeconds: number;
      /** On a portal where the traveller texts the code: where and what. */
      reply: { to: string; text: string; smsUri: string; instruction: string } | null;
      /** What else the form sent, to send again with a new code: a sign-up's name and fields. */
      carry?: Record<string, string>;
    }
  | { ok: false; problem: AuthProblem; address?: Address; carry?: Record<string, string> };

const sent = (
  address: Address,
  answer: Omit<Extract<StepAnswer, { ok: true }>, 'ok' | 'address'>,
) => data<StepAnswer>({ ok: true, address, ...answer });

/** Signed in: the session in its cookie, and on to the page the traveller came from. */
const signedIn = (
  visit: SiteRequest,
  answer: {
    accessToken: string;
    refreshToken: string;
    expiresIn: number;
    customer: { id: string; firstName: string | null };
  },
  request: Request,
  language: string,
) => {
  const session = sessionFrom(answer, {
    customerId: answer.customer.id,
    name: answer.customer.firstName ?? '',
  });

  return redirect(safeReturnPath(request, language), {
    headers: { 'Set-Cookie': sessionCookie(visit.secure, visit.vault, session) },
  });
};

/** Sends a sign-in code to an address that has an account; others get the same answer. */
export const sendCode = async (visit: SiteRequest, form: FormData) => {
  const address = addressIn(form);

  if (!address.success) return data<StepAnswer>({ ok: false, problem: 'invalid' });

  try {
    return sent(address.data, await visit.core.auth.sendCode(address.data));
  } catch (error) {
    return data<StepAnswer>({ ok: false, problem: problemOf(error, visit), address: address.data });
  }
};

/** Signs in with the code, then goes on to `next`. */
export const signInWithCode = async (
  visit: SiteRequest,
  form: FormData,
  request: Request,
  language: string,
) => {
  const address = addressIn(form);
  const code = Code.safeParse(form.get('code'));

  if (!address.success) return data<StepAnswer>({ ok: false, problem: 'invalid' });

  if (!code.success) return data<StepAnswer>({ ok: false, problem: 'code', address: address.data });

  try {
    return signedIn(
      visit,
      await visit.core.auth.signIn({ ...address.data, code: code.data }),
      request,
      language,
    );
  } catch (error) {
    return data<StepAnswer>({ ok: false, problem: problemOf(error, visit), address: address.data });
  }
};

const Words = z.string().trim().max(100);

/** The fields of the portal's sign-up form a traveller filled in, by their keys, typed. */
const customFieldsIn = (form: FormData, fields: SignUpField[]) =>
  Object.fromEntries(
    [...form.entries()].flatMap(([name, value]) => {
      if (!name.startsWith('field.') || typeof value !== 'string' || !value.trim()) return [];

      const key = name.slice('field.'.length);

      return [
        [
          key,
          valueFor(
            fields.find((field) => field.key === key),
            value.trim(),
          ),
        ],
      ];
    }),
  );

/** The name and fields a sign-up's forms carry from step to step. */
const carryIn = (form: FormData) =>
  Object.fromEntries(
    [...form.entries()].flatMap(([name, value]) =>
      (name === 'firstName' || name === 'lastName' || name.startsWith('field.')) &&
      typeof value === 'string'
        ? [[name, value]]
        : [],
    ),
  );

/** Starts a sign-up: core checks the form and sends a code to confirm the address. */
export const signUp = async (visit: SiteRequest, form: FormData, fields: SignUpField[]) => {
  const address = addressIn(form);
  const firstName = Words.min(1).safeParse(form.get('firstName'));
  const lastName = Words.safeParse(form.get('lastName') ?? '');

  if (!address.success || !firstName.success || !lastName.success) {
    return data<StepAnswer>({ ok: false, problem: 'invalid' });
  }

  const filled = customFieldsIn(form, fields);
  const carry = carryIn(form);

  try {
    const answer = await visit.core.auth.signUp({
      ...address.data,
      firstName: firstName.data,
      ...(lastName.data && { lastName: lastName.data }),
      ...(Object.keys(filled).length > 0 && { values: filled }),
    });

    return sent(address.data, { ...answer, carry });
  } catch (error) {
    return data<StepAnswer>({
      ok: false,
      problem: problemOf(error, visit),
      address: address.data,
      carry,
    });
  }
};

/** Confirms the sign-up with its code: core makes the account and signs the traveller in. */
export const confirmSignUp = async (
  visit: SiteRequest,
  form: FormData,
  request: Request,
  language: string,
) => {
  const address = addressIn(form);
  const code = Code.safeParse(form.get('code'));

  if (!address.success) return data<StepAnswer>({ ok: false, problem: 'invalid' });

  const carry = carryIn(form);

  if (!code.success) {
    return data<StepAnswer>({ ok: false, problem: 'code', address: address.data, carry });
  }

  try {
    return signedIn(
      visit,
      await visit.core.auth.confirmSignUp({ ...address.data, code: code.data }),
      request,
      language,
    );
  } catch (error) {
    return data<StepAnswer>({
      ok: false,
      problem: problemOf(error, visit),
      address: address.data,
      carry,
    });
  }
};

/** Ends the session at core and here, then goes home. Core's answer is ok either way. */
export const signOut = async (visit: SiteRequest, language: string) => {
  if (visit.session) {
    await visit.core.auth
      .signOut({ refreshToken: visit.session.refreshToken })
      .catch((error: unknown) => {
        logger.warn({ err: error, site: visit.site.id }, 'core did not answer a sign-out');
      });
  }

  return redirect(`/${language}`, {
    headers: { 'Set-Cookie': sessionCookie(visit.secure, visit.vault, null) },
  });
};

/**
 * Null for a signed-in traveller; else the redirect to sign in that comes back to `path`. A
 * session core ended says so on the sign-in page.
 */
export const signInFirst = (visit: SiteRequest, language: string, path: string) => {
  if (visit.customer) return null;

  const query = new URLSearchParams({ next: path, ...(visit.sessionEnded && { ended: '1' }) });

  return redirect(`/${language}/sign-in?${query}`);
};

/**
 * A call core or TMS refused for the traveller's token: their session ended elsewhere (signed out
 * everywhere). The cookie goes, and they sign in again.
 */
export const endedOr = (error: unknown, visit: SiteRequest, language: string, path: string) => {
  if (error instanceof ORPCError && error.status === 401) {
    const query = new URLSearchParams({ next: path, ended: '1' });

    return redirect(`/${language}/sign-in?${query}`, {
      headers: { 'Set-Cookie': sessionCookie(visit.secure, visit.vault, null) },
    });
  }

  throw error;
};
