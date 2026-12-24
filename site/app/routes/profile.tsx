import { ORPCError } from '@orpc/client';
import { useTranslation } from 'react-i18next';
import { data, Form, useNavigation } from 'react-router';
import { z } from 'zod';
import { endedOr, signInFirst } from '../account/auth.server.ts';
import { siteContext } from '../context.ts';
import { isBirthDate } from '../inputs.ts';
import { languageOf } from '../languages.ts';
import { pageMeta } from '../meta.ts';
import { Button } from '../ui/button.tsx';
import { Field, Input } from '../ui/form.tsx';
import type { Route } from './+types/profile';

// The traveller's profile as core keeps it: their name and birth date, which they change here,
// and the addresses they sign in with.

export const loader = async ({ context, params, request }: Route.LoaderArgs) => {
  const visit = context.get(siteContext);
  const language = languageOf(visit.site, params.lang);
  const path = new URL(request.url).pathname;

  const signIn = signInFirst(visit, language, path);

  if (signIn) return signIn;

  try {
    const me = await visit.core.account.me();

    return {
      site: visit.site,
      language,
      profile: {
        firstName: me.firstName ?? '',
        lastName: me.lastName ?? '',
        birthDate: me.birthDate ?? '',
        email: me.primaryEmail,
        phone: me.primaryPhone,
      },
    };
  } catch (error) {
    return endedOr(error, visit, language, path);
  }
};

const Changes = z.object({
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().max(100),
  birthDate: z.union([z.iso.date().refine(isBirthDate), z.literal('')]),
});

export const action = async ({ context, params, request }: Route.ActionArgs) => {
  const visit = context.get(siteContext);
  const language = languageOf(visit.site, params.lang);
  const path = new URL(request.url).pathname;

  const signIn = signInFirst(visit, language, path);

  if (signIn) return signIn;

  const asked = Changes.safeParse(Object.fromEntries(await request.formData()));

  if (!asked.success) return data({ saved: false, problem: 'invalid' as const });

  try {
    await visit.core.account.update({
      firstName: asked.data.firstName,
      lastName: asked.data.lastName,
      birthDate: asked.data.birthDate || null,
    });

    return data({ saved: true, problem: null });
  } catch (error) {
    if (error instanceof ORPCError && error.status === 400) {
      return data({ saved: false, problem: 'invalid' as const });
    }

    return endedOr(error, visit, language, path);
  }
};

export const headers = () => ({ 'Cache-Control': 'private, no-store' });

export const meta = ({ loaderData, location }: Route.MetaArgs) =>
  pageMeta(loaderData, location.pathname, { heading: 'Profile', noindex: true });

export default function Profile({ loaderData, actionData }: Route.ComponentProps) {
  const { t } = useTranslation();
  const busy = useNavigation().state !== 'idle';
  const { profile } = loaderData;

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <h1 className="font-display text-3xl font-semibold">{t('Profile')}</h1>
      <Form
        method="post"
        className="flex flex-col gap-4 rounded-2xl border border-line bg-raised p-5"
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('First name')}>
            {(ids) => (
              <Input
                {...ids}
                name="firstName"
                required
                autoComplete="given-name"
                defaultValue={profile.firstName}
              />
            )}
          </Field>
          <Field label={t('Last name')} optional={t('optional')}>
            {(ids) => (
              <Input
                {...ids}
                name="lastName"
                autoComplete="family-name"
                defaultValue={profile.lastName}
              />
            )}
          </Field>
          <Field label={t('Date of birth')} optional={t('optional')}>
            {(ids) => (
              <Input
                {...ids}
                name="birthDate"
                type="date"
                autoComplete="bday"
                defaultValue={profile.birthDate}
              />
            )}
          </Field>
        </div>
        {actionData?.saved && (
          <output className="text-sm font-medium text-success">{t('Saved')}</output>
        )}
        {actionData?.problem && (
          <p role="alert" className="text-sm text-danger">
            {t('Some details aren’t right. Check them and try again.')}
          </p>
        )}
        <Button type="submit" variant="primary" disabled={busy} className="self-start">
          {busy ? t('Saving…') : t('Save')}
        </Button>
      </Form>
      <section
        aria-labelledby="addresses-heading"
        className="flex flex-col gap-2 rounded-2xl border border-line bg-raised p-5 text-sm"
      >
        <h2 id="addresses-heading" className="font-semibold">
          {t('You sign in with')}
        </h2>
        <dl className="flex flex-col gap-2">
          <div className="flex justify-between gap-4">
            <dt className="text-muted">{t('Email')}</dt>
            <dd className="truncate">{profile.email ?? '—'}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-muted">{t('Phone')}</dt>
            <dd>{profile.phone ?? '—'}</dd>
          </div>
        </dl>
      </section>
    </div>
  );
}
