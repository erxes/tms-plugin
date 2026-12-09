import { Mail, Phone } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useRouteLoaderData } from 'react-router';
import type { loader as rootLoader } from '../root.tsx';
import { hasContact } from './nav.ts';

/**
 * How to reach the company, under a line that sends the visitor to it: its phone and email as the
 * website gives them, and its contact page. Without any, the page says the website lists none, so
 * it never points at details that aren't there or promises a way to reach the company.
 */
export const CompanyContact = () => {
  const { t } = useTranslation();
  const root = useRouteLoaderData<typeof rootLoader>('root');

  if (!root) return null;

  const { site, language } = root;

  if (!hasContact(site)) {
    return (
      <p className="text-sm text-muted">
        {t('This website doesn’t list the company’s contact details.')}
      </p>
    );
  }

  return (
    <ul className="flex flex-col gap-1 text-sm" aria-label={t('Contact')}>
      {site.phone && (
        <li>
          <a
            href={`tel:${site.phone.replaceAll(' ', '')}`}
            className="inline-flex items-center gap-2 font-medium text-brand-ink underline-offset-4 hover:underline"
          >
            <Phone aria-hidden className="size-4" />
            {site.phone}
          </a>
        </li>
      )}
      {site.email && (
        <li>
          <a
            href={`mailto:${site.email}`}
            className="inline-flex items-center gap-2 font-medium break-all text-brand-ink underline-offset-4 hover:underline"
          >
            <Mail aria-hidden className="size-4 shrink-0" />
            {site.email}
          </a>
        </li>
      )}
      <li>
        <Link
          to={`/${language}/contact`}
          className="font-medium text-brand-ink underline underline-offset-4"
        >
          {t('All contact details')}
        </Link>
      </li>
    </ul>
  );
};
