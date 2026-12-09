import { Mail, MapPin, Phone } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { PublicSite, Social } from '../context.ts';
import type { Language } from '../languages.ts';
import { hasContact, navOf } from './nav.ts';

const SOCIALS: readonly Social[] = ['facebook', 'instagram', 'youtube', 'tiktok', 'x'];

const SOCIAL_NAMES: Record<Social, string> = {
  facebook: 'Facebook',
  instagram: 'Instagram',
  youtube: 'YouTube',
  tiktok: 'TikTok',
  x: 'X',
};

const Reach = ({ site, language }: { site: PublicSite; language: Language }) => {
  const { t } = useTranslation();

  return (
    <address className="flex flex-col gap-2 text-sm not-italic md:col-span-4">
      <p className="mb-1 font-semibold">{t('Contact')}</p>
      {site.phone && (
        <a
          href={`tel:${site.phone.replaceAll(' ', '')}`}
          className="flex items-center gap-2 text-muted hover:text-ink"
        >
          <Phone aria-hidden className="size-4" />
          {site.phone}
        </a>
      )}
      {site.email && (
        <a
          href={`mailto:${site.email}`}
          className="flex items-center gap-2 break-all text-muted hover:text-ink"
        >
          <Mail aria-hidden className="size-4 shrink-0" />
          {site.email}
        </a>
      )}
      {site.address[language] && (
        <p className="flex items-start gap-2 whitespace-pre-line text-muted">
          <MapPin aria-hidden className="mt-0.5 size-4 shrink-0" />
          {site.address[language]}
        </p>
      )}
    </address>
  );
};

/** The company's social pages and legal pages, as given, and the copyright line. */
const Bottom = ({ site, year }: { site: PublicSite; year: number }) => {
  const { t } = useTranslation();

  const links = [
    ...SOCIALS.flatMap((key) => {
      const url = site.social[key];

      return url ? [{ label: SOCIAL_NAMES[key], url }] : [];
    }),
    ...(site.legal.terms ? [{ label: t('Terms'), url: site.legal.terms }] : []),
    ...(site.legal.booking ? [{ label: t('Booking policy'), url: site.legal.booking }] : []),
    ...(site.legal.privacy ? [{ label: t('Privacy'), url: site.legal.privacy }] : []),
  ];

  return (
    <div className="border-t border-line">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-5 text-sm text-muted sm:px-6">
        <p>
          © {year} {site.name}
        </p>
        {links.length > 0 && (
          <ul className="flex flex-wrap gap-x-5 gap-y-2">
            {links.map((link) => (
              <li key={link.label}>
                <a href={link.url} rel="noopener" className="hover:text-ink hover:underline">
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};

/** What the company told the site about itself: nothing here is filled in by the site. */
export const Footer = ({
  site,
  language,
  places,
  year,
}: {
  site: PublicSite;
  language: Language;
  places: boolean;
  year: number;
}) => {
  const { t } = useTranslation();

  return (
    <footer className="mt-auto border-t border-line bg-sunken">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-12">
        <div className="flex flex-col gap-3 md:col-span-5">
          <p className="font-display text-xl font-semibold">{site.name}</p>
          {site.footer[language] && (
            <p className="max-w-md text-sm whitespace-pre-line text-muted">
              {site.footer[language]}
            </p>
          )}
        </div>
        <nav aria-label={t('Footer')} className="md:col-span-3">
          <p className="mb-3 text-sm font-semibold">{t('Explore')}</p>
          <ul className="flex flex-col gap-2 text-sm">
            {navOf(site, language, places).map((item) => (
              <li key={item.to}>
                <Link to={item.to} className="text-muted hover:text-ink hover:underline">
                  {t(item.label)}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        {hasContact(site) && <Reach site={site} language={language} />}
      </div>
      <Bottom site={site} year={year} />
    </footer>
  );
};
