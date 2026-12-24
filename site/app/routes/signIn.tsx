import { useTranslation } from 'react-i18next';
import { Form, Link, redirect, useNavigation } from 'react-router';
import { safeReturnPath, sendCode, signInWithCode } from '../account/auth.server.ts';
import {
  AddressFields,
  AuthProblemNote,
  CodeStep,
  codeIntro,
  useSentCode,
} from '../account/AuthForms.tsx';
import { AuthShell } from '../account/AuthShell.tsx';
import { methodsOf } from '../account/signInPage.server.ts';
import { siteContext } from '../context.ts';
import { languageOf } from '../languages.ts';
import { pageMeta } from '../meta.ts';
import { Button } from '../ui/button.tsx';
import { ErrorState } from '../ui/states.tsx';
import type { Route } from './+types/signIn';

export const loader = async ({ context, params, request }: Route.LoaderArgs) => {
  const visit = context.get(siteContext);
  const language = languageOf(visit.site, params.lang);
  const query = new URL(request.url).searchParams;
  const next = safeReturnPath(request, language);

  if (visit.customer) return redirect(safeReturnPath(request, language));

  return {
    site: visit.site,
    language,
    next,
    ended: query.has('ended') || visit.sessionEnded,
    methods: await methodsOf(visit),
  };
};

export const action = async ({ context, params, request }: Route.ActionArgs) => {
  const visit = context.get(siteContext);
  const language = languageOf(visit.site, params.lang);
  const form = await request.formData();

  return form.get('intent') === 'sign-in'
    ? signInWithCode(visit, form, request, language)
    : sendCode(visit, form);
};

export const headers = () => ({ 'Cache-Control': 'private, no-store' });

export const meta = ({ loaderData, location }: Route.MetaArgs) =>
  pageMeta(loaderData, location.pathname, { heading: 'Sign in', noindex: true });

export default function SignIn({ loaderData, actionData }: Route.ComponentProps) {
  const { t } = useTranslation();
  const busy = useNavigation().state !== 'idle';
  const { language, next, ended, methods } = loaderData;
  const sent = useSentCode(actionData);
  const problem = actionData?.ok === false ? actionData.problem : null;
  const signUp = `/${language}/sign-up?${new URLSearchParams({ next })}`;

  return (
    <AuthShell title={t('Sign in')} text={t(codeIntro(methods))}>
      {ended && !sent && (
        <output className="block rounded-xl bg-warning-soft p-3 text-sm">
          {t('Your session ended. Sign in again to carry on.')}
        </output>
      )}
      {problem && <AuthProblemNote problem={problem} methods={methods} />}
      {!methods ? (
        <ErrorState
          title={t('Signing in isn’t available right now')}
          text={t('Try again in a moment.')}
        />
      ) : sent ? (
        <CodeStep
          sent={sent}
          purpose="sign-in"
          intent="sign-in"
          resend="code"
          submitLabel={t('Sign in')}
        />
      ) : (
        <Form method="post" className="flex flex-col gap-4">
          <input type="hidden" name="intent" value="code" />
          <AddressFields
            methods={methods}
            address={actionData?.ok === false ? actionData.address : undefined}
          />
          <Button type="submit" variant="primary" size="lg" disabled={busy}>
            {busy ? t('Sending…') : t('Send me a code')}
          </Button>
        </Form>
      )}
      <p className="text-sm text-muted">
        {t('New here?')}{' '}
        <Link to={signUp} className="font-medium text-brand-ink underline underline-offset-4">
          {t('Create an account')}
        </Link>
      </p>
    </AuthShell>
  );
}
