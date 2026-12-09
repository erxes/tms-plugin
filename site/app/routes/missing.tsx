import { useTranslation } from 'react-i18next';
import { data } from 'react-router';
import { ButtonLink } from '../ui/button.tsx';
import { siteContext } from '../context.ts';
import { wordsIn } from '../i18n.ts';
import { languageOf } from '../languages.ts';
import type { Route } from './+types/missing';

/** An address no page has: 404, in the site's words and, under a language, inside its layout. */
export const loader = ({ context, params }: Route.LoaderArgs) => {
  const { site } = context.get(siteContext);

  return data({ site, language: languageOf(site, params.lang) }, { status: 404 });
};

export const meta = ({ loaderData }: Route.MetaArgs) =>
  loaderData
    ? [{ title: `${wordsIn(loaderData.language).t('Page not found')} · ${loaderData.site.name}` }]
    : [];

export default function Missing({ loaderData: { language } }: Route.ComponentProps) {
  const { t } = useTranslation();

  return (
    <div className="mx-auto flex max-w-xl flex-col items-start gap-4 px-4 py-24 sm:px-6">
      <h1 className="font-display text-3xl font-semibold">{t('Page not found')}</h1>
      <p className="text-muted">{t('The address may be wrong, or the page may have moved.')}</p>
      <ButtonLink to={`/${language}`} variant="primary">
        {t('Back to the home page')}
      </ButtonLink>
    </div>
  );
}
