import { Laptop } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { data, Form, redirect, useNavigation } from 'react-router';
import { endedOr, signInFirst } from '../account/auth.server.ts';
import { sessionCookie } from '../../server/session.ts';
import { siteContext } from '../context.ts';
import { momentOf } from '../format.ts';
import { languageOf } from '../languages.ts';
import { pageMeta } from '../meta.ts';
import { Badge } from '../ui/badge.tsx';
import { Button } from '../ui/button.tsx';
import type { Route } from './+types/settings';

// Where the traveller is signed in, as core lists their sessions: they sign one device out, or
// every one, this one too.

export const loader = async ({ context, params, request }: Route.LoaderArgs) => {
  const visit = context.get(siteContext);
  const language = languageOf(visit.site, params.lang);
  const path = new URL(request.url).pathname;

  const signIn = signInFirst(visit, language, path);

  if (signIn) return signIn;

  try {
    const [{ data: sessions }, { timezone }] = await Promise.all([
      visit.core.account.sessions(),
      visit.tms.site(),
    ]);

    return {
      site: visit.site,
      language,
      sessions: sessions.map((session) => ({
        id: session.id,
        device: session.userAgent ?? '',
        lastUsed: momentOf(session.lastUsedAt, language, timezone),
        current: session.current,
      })),
    };
  } catch (error) {
    return endedOr(error, visit, language, path);
  }
};

export const action = async ({ context, params, request }: Route.ActionArgs) => {
  const visit = context.get(siteContext);
  const language = languageOf(visit.site, params.lang);
  const path = new URL(request.url).pathname;
  const form = await request.formData();

  const signIn = signInFirst(visit, language, path);

  if (signIn) return signIn;

  try {
    if (form.get('intent') === 'everywhere') {
      await visit.core.account.signOutEverywhere();

      return redirect(`/${language}`, {
        headers: { 'Set-Cookie': sessionCookie(visit.secure, visit.vault, null) },
      });
    }

    const id = form.get('id');

    if (typeof id === 'string' && id) await visit.core.account.revokeSession({ id });

    return data({ ok: true });
  } catch (error) {
    return endedOr(error, visit, language, path);
  }
};

export const headers = () => ({ 'Cache-Control': 'private, no-store' });

export const meta = ({ loaderData, location }: Route.MetaArgs) =>
  pageMeta(loaderData, location.pathname, { heading: 'Account settings', noindex: true });

/** A browser's name from its user agent, roughly: enough to tell one's devices apart. */
const deviceOf = (agent: string) =>
  (/(Edg|Chrome|Firefox|Safari)\/[\d.]+/.exec(agent)?.[1] ?? '').replace('Edg', 'Edge') ||
  agent.slice(0, 40);

export default function Settings({ loaderData }: Route.ComponentProps) {
  const { t } = useTranslation();
  const busy = useNavigation().state !== 'idle';
  const { sessions, language } = loaderData;

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <h1 className="font-display text-3xl font-semibold">{t('Account settings')}</h1>
      <section aria-labelledby="sessions-heading" className="flex flex-col gap-3">
        <h2 id="sessions-heading" className="font-semibold">
          {t('Where you’re signed in')}
        </h2>
        <ul className="flex flex-col gap-2">
          {sessions.map((session) => (
            <li
              key={session.id}
              className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-raised p-4"
            >
              <Laptop aria-hidden className="size-5 shrink-0 text-muted" />
              <span className="flex min-w-0 flex-1 flex-col text-sm">
                <span className="truncate font-medium">
                  {deviceOf(session.device) || t('A device')}
                </span>
                <span className="text-muted">
                  {t('Last used {{when}}', { when: session.lastUsed })}
                </span>
              </span>
              {session.current ? (
                <Badge tone="success">{t('This device')}</Badge>
              ) : (
                <Form method="post">
                  <input type="hidden" name="id" value={session.id} />
                  <Button type="submit" variant="outline" size="sm" disabled={busy}>
                    {t('Sign out this device')}
                  </Button>
                </Form>
              )}
            </li>
          ))}
        </ul>
      </section>
      <section className="flex flex-col gap-3 rounded-2xl border border-line bg-raised p-5">
        <h2 className="font-semibold">{t('Sign out')}</h2>
        <div className="flex flex-wrap gap-3">
          <Form method="post" action={`/${language}/sign-out`}>
            <Button type="submit" variant="outline" disabled={busy}>
              {t('Sign out here')}
            </Button>
          </Form>
          <Form method="post">
            <input type="hidden" name="intent" value="everywhere" />
            <Button type="submit" variant="ghost" disabled={busy}>
              {t('Sign out everywhere')}
            </Button>
          </Form>
        </div>
      </section>
    </div>
  );
}
