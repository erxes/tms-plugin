import { Mail, MapPin, Phone } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { data } from 'react-router';
import { siteContext } from '../context.ts';
import { languageOf } from '../languages.ts';
import { hasContact } from '../layout/nav.ts';
import { pageMeta } from '../meta.ts';
import { Breadcrumbs } from '../ui/breadcrumbs.tsx';
import type { Route } from './+types/contact';

/** The company's contact, as the site list gives it; a site with none has no contact page. */
export const loader = ({ context, params }: Route.LoaderArgs) => {
  const { site } = context.get(siteContext);
  const language = languageOf(site, params.lang);

  return data({ site, language }, { status: hasContact(site) ? 200 : 404 });
};

export const meta = ({ loaderData, location }: Route.MetaArgs) =>
  pageMeta(loaderData, location.pathname, { heading: 'Contact' });

const Way = ({
  icon,
  label,
  children,
}: {
  icon: ReactNode;
  label: string;
  children: ReactNode;
}) => (
  <li className="flex items-start gap-4 rounded-2xl border border-line bg-raised p-6">
    <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand-ink">
      {icon}
    </span>
    <div className="flex min-w-0 flex-col gap-1">
      <span className="text-sm text-muted">{label}</span>
      <span className="font-medium break-words">{children}</span>
    </div>
  </li>
);

export default function Contact({ loaderData: { site, language } }: Route.ComponentProps) {
  const { t } = useTranslation();

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
      <Breadcrumbs
        label={t('You are here')}
        trail={[{ label: t('Home'), to: `/${language}` }, { label: t('Contact') }]}
      />
      <div className="mt-4 mb-8 flex flex-col gap-2">
        <h1 className="font-display text-4xl font-semibold">{t('Contact')}</h1>
        <p className="text-muted">
          {t('Ask {{name}} about a tour, dates or a booking.', { name: site.name })}
        </p>
      </div>
      {hasContact(site) ? (
        <ul className="grid gap-4 sm:grid-cols-2">
          {site.phone && (
            <Way icon={<Phone aria-hidden className="size-5" />} label={t('Phone')}>
              <a href={`tel:${site.phone.replaceAll(' ', '')}`} className="hover:underline">
                {site.phone}
              </a>
            </Way>
          )}
          {site.email && (
            <Way icon={<Mail aria-hidden className="size-5" />} label={t('Email')}>
              <a href={`mailto:${site.email}`} className="hover:underline">
                {site.email}
              </a>
            </Way>
          )}
          {site.address[language] && (
            <Way icon={<MapPin aria-hidden className="size-5" />} label={t('Address')}>
              {site.address[language]}
            </Way>
          )}
        </ul>
      ) : (
        <p className="text-muted">{t('This company has not published its contact details.')}</p>
      )}
    </div>
  );
}
