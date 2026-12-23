import { useTranslation } from 'react-i18next';
import { Form, Link, redirect, useNavigation } from 'react-router';
import { confirmSignUp, safeReturnPath, signUp } from '../account/auth.server.ts';
import { AddressFields, AuthProblemNote, CodeStep, useSentCode } from '../account/AuthForms.tsx';
import { AuthShell } from '../account/AuthShell.tsx';
import { SignUpFields } from '../account/SignUpFields.tsx';
import { fieldsOf, methodsOf } from '../account/signInPage.server.ts';
import { siteContext } from '../context.ts';
import { languageOf } from '../languages.ts';
import { pageMeta } from '../meta.ts';
import { Button } from '../ui/button.tsx';
import { Field, Input } from '../ui/form.tsx';
import { ErrorState } from '../ui/states.tsx';
import type { Route } from './+types/signUp';

export const loader = async ({ context, params, request }: Route.LoaderArgs) => {
  const visit = context.get(siteContext);
  const language = languageOf(visit.site, params.lang);
  const next = safeReturnPath(request, language);

  if (visit.customer) return redirect(safeReturnPath(request, language));

  const [methods, fields] = await Promise.all([methodsOf(visit), fieldsOf(visit)]);

  return { site: visit.site, language, next, methods, fields };
};

export const action = async ({ context, params, request }: Route.ActionArgs) => {
  const visit = context.get(siteContext);
  const language = languageOf(visit.site, params.lang);
  const form = await request.formData();

  return form.get('intent') === 'confirm'
    ? confirmSignUp(visit, form, request, language)
    : signUp(visit, form, await fieldsOf(visit));
};

export const headers = () => ({ 'Cache-Control': 'private, no-store' });

export const meta = ({ loaderData, location }: Route.MetaArgs) =>
  pageMeta(loaderData, location.pathname, { heading: 'Create an account', noindex: true });

export default function SignUp({ loaderData, actionData }: Route.ComponentProps) {
  const { t } = useTranslation();
  const busy = useNavigation().state !== 'idle';
  const { language, next, methods, fields } = loaderData;
  const sent = useSentCode(actionData);
  const problem = actionData?.ok === false ? actionData.problem : null;
  const typed = actionData?.carry ?? {};

  return (
    <AuthShell
      title={t('Create an account')}
      text={t(
        'See your bookings and pay for them in one place. We send a code to confirm it’s you.',
      )}
    >
      {problem && <AuthProblemNote problem={problem} methods={methods} />}
      {!methods ? (
        <ErrorState
          title={t('Signing up isn’t available right now')}
          text={t('Try again in a moment.')}
        />
      ) : sent ? (
        <CodeStep
          sent={sent}
          purpose="sign-up"
          intent="confirm"
          resend="sign-up"
          submitLabel={t('Create my account')}
          carry={sent.carry}
        />
      ) : (
        <Form method="post" className="flex flex-col gap-4">
          <input type="hidden" name="intent" value="sign-up" />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('First name')}>
              {(ids) => (
                <Input
                  {...ids}
                  name="firstName"
                  required
                  autoComplete="given-name"
                  defaultValue={typed.firstName}
                />
              )}
            </Field>
            <Field label={t('Last name')} optional={t('optional')}>
              {(ids) => (
                <Input
                  {...ids}
                  name="lastName"
                  autoComplete="family-name"
                  defaultValue={typed.lastName}
                />
              )}
            </Field>
          </div>
          <AddressFields
            methods={methods}
            address={actionData?.ok === false ? actionData.address : undefined}
          />
          <SignUpFields fields={fields} typed={typed} />
          <Button type="submit" variant="primary" size="lg" disabled={busy}>
            {busy ? t('Sending…') : t('Send me a code')}
          </Button>
        </Form>
      )}
      <p className="text-sm text-muted">
        {t('Already have an account?')}{' '}
        <Link
          to={`/${language}/sign-in?${new URLSearchParams({ next })}`}
          className="font-medium text-brand-ink underline underline-offset-4"
        >
          {t('Sign in')}
        </Link>
      </p>
    </AuthShell>
  );
}
