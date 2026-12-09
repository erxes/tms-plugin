import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { type Call, header, type Routes } from './stand-ins.ts';

// Core's customer sign-in as the site calls it (`/core/v1/portal/auth/*`, `/portal/me*`), and
// TMS's `/me/bookings` for the signed-in traveller, kept in memory. Every code is 123456; refresh
// tokens rotate, and a used one, sent again, ends its session, as core does.

export const CODE = '123456';

const Address = z.object({ kind: z.string(), value: z.string() }).loose();

interface Account {
  id: string;
  address: string;
  firstName: string;
}

interface Session {
  account: Account;
  refreshToken: string;
  accessToken: string;
  ended: boolean;
}

const ok = (body: unknown, status = 200) => ({ status, body });

/** Core's refusal, as oRPC writes one, so the site's client reads its code. */
const refused = (status: number, code: string) => ({
  status,
  body: { defined: true, code, status, message: code, data: {} },
});

export const authStandIn = () => {
  const state = {
    /** Seconds core says the access token works: short, to see the site renew it. */
    expiresIn: 900,
    accounts: [] as Account[],
    sessions: [] as Session[],
    refreshes: 0,
    signOuts: [] as string[],
    /** TMS fails the traveller's bookings, as it would while it is down. */
    bookingsDown: false,
  };

  const calls: Call[] = [];

  const open = (account: Account) => {
    const session = {
      account,
      refreshToken: `rt_${randomUUID()}`,
      accessToken: `at_${randomUUID()}`,
      ended: false,
    };

    state.sessions.push(session);

    return session;
  };

  const tokensOf = (session: Session) => ({
    accessToken: session.accessToken,
    refreshToken: session.refreshToken,
    expiresIn: state.expiresIn,
  });

  const signedIn = (session: Session) =>
    ok({
      ...tokensOf(session),
      customer: { id: session.account.id, firstName: session.account.firstName },
      created: false,
    });

  /** The session whose access token the call carries, while it lasts. */
  const bearerOf = (call: Call) => {
    const token = header(call.headers, 'authorization')?.replace(/^Bearer /, '');

    return state.sessions.find((session) => session.accessToken === token && !session.ended);
  };

  const refresh = (call: Call) => {
    const { refreshToken } = z.object({ refreshToken: z.string() }).parse(call.body);
    const session = state.sessions.find((one) => one.refreshToken === refreshToken);

    state.refreshes += 1;

    if (!session || session.ended) return refused(401, 'INVALID_TOKEN');

    session.refreshToken = `rt_${randomUUID()}`;
    session.accessToken = `at_${randomUUID()}`;

    return ok(tokensOf(session));
  };

  const auth = (call: Call) => {
    const path = call.path.replace('/core/v1/portal/auth/', '');
    const asked = Address.safeParse(call.body);
    const account = state.accounts.find((one) => one.address === asked.data?.value);

    if (path === 'methods') {
      return ok({
        name: 'Gobi',
        email: true,
        phone: 'off',
        phoneMethods: [],
        googleClientId: null,
        appleServicesId: null,
        facebookAppId: null,
      });
    }

    if (path === 'fields') return ok({ data: [] });

    if (path === 'code' || path === 'sign-up')
      return ok({ expiresInSeconds: 600, reply: null }, 202);

    if (path === 'refresh') return refresh(call);

    if (path === 'sign-out') {
      const { refreshToken } = z.object({ refreshToken: z.string() }).parse(call.body);
      const session = state.sessions.find((one) => one.refreshToken === refreshToken);

      state.signOuts.push(refreshToken);

      if (session) session.ended = true;

      return ok({ ok: true });
    }

    const code = z.object({ code: z.string() }).loose().safeParse(call.body);

    if (code.data?.code !== CODE || !asked.success) return refused(400, 'INVALID_CODE');

    if (path === 'sign-up/confirm') {
      const made = account ?? { id: randomUUID(), address: asked.data.value, firstName: 'Saraa' };

      if (!account) state.accounts.push(made);

      return signedIn(open(made));
    }

    return account ? signedIn(open(account)) : refused(400, 'INVALID_CODE');
  };

  const routes: Routes = (call) => {
    if (call.path.startsWith('/core/v1/portal/auth/')) {
      calls.push(call);

      return auth(call);
    }

    if (call.path.startsWith('/portal/v1/me/bookings/B-1/receipts/')) {
      calls.push(call);

      if (!bearerOf(call)) return refused(401, 'UNAUTHORIZED');

      return call.path.endsWith('/r1')
        ? ok({ paperSize: '80mm', html: '<!doctype html><html><body>RECEIPT r1</body></html>' })
        : refused(404, 'NOT_FOUND');
    }

    if (call.path === '/core/v1/portal/me' || call.path === '/portal/v1/me/bookings') {
      calls.push(call);

      const session = bearerOf(call);

      if (!session) return refused(401, 'UNAUTHORIZED');

      if (state.bookingsDown && call.path === '/portal/v1/me/bookings')
        return { status: 500, body: { message: 'bookings table is locked' } };

      return call.path === '/core/v1/portal/me'
        ? ok({
            id: session.account.id,
            firstName: session.account.firstName,
            lastName: '',
            birthDate: null,
            primaryEmail: session.account.address,
            primaryPhone: null,
          })
        : ok([]);
    }

    return undefined;
  };

  return { routes, state, calls };
};
