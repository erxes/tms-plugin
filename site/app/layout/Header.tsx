import { Menu, UserRound } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, NavLink, useLocation } from 'react-router';
import type { PublicSite } from '../context.ts';
import type { Language } from '../languages.ts';
import { Dialog } from '../ui/dialog.tsx';
import { navOf } from './nav.ts';
import { LanguageSwitch, type Theme, ThemeSwitch } from './Switches.tsx';

/** The company's logo, or its name set in the display face. */
const Wordmark = ({ site, language }: { site: PublicSite; language: Language }) => (
  <Link to={`/${language}`} className="flex min-w-0 items-center gap-2.5">
    {site.logo ? (
      <img
        src={site.logo}
        alt={site.name}
        className="h-10 w-auto max-w-44 rounded-md bg-logo-plate object-contain p-0.5"
      />
    ) : (
      <span className="truncate font-display text-xl font-semibold text-ink">{site.name}</span>
    )}
  </Link>
);

const linkClass = ({ isActive }: { isActive: boolean }) =>
  `rounded-full px-3.5 py-2 text-sm font-medium transition ${
    isActive ? 'bg-brand-soft text-brand-ink' : 'text-ink hover:bg-sunken'
  }`;

type Traveller = { name: string } | null;

/**
 * Where the account link goes: the account when signed in, else sign-in coming back to this page.
 */
const useAccountLink = (language: Language, traveller: Traveller) => {
  const { t } = useTranslation();
  const { pathname, search } = useLocation();

  if (traveller) {
    return { to: `/${language}/account`, label: traveller.name || t('My account') };
  }

  const back = /\/(sign-in|sign-up)$/.test(pathname)
    ? `/${language}/account`
    : `${pathname}${search}`;

  return { to: `/${language}/sign-in?${new URLSearchParams({ next: back })}`, label: t('Sign in') };
};

/** The menu on a phone or tablet: the pages, the languages and the theme, in a drawer. */
const MobileMenu = ({
  site,
  language,
  places,
  traveller,
  theme,
  open,
  onClose,
}: {
  site: PublicSite;
  language: Language;
  places: boolean;
  traveller: Traveller;
  theme: Theme;
  open: boolean;
  onClose: () => void;
}) => {
  const account = useAccountLink(language, traveller);
  const { t } = useTranslation();
  const nav = navOf(site, language, places);

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('Menu')}
      closeLabel={t('Close the menu')}
      side="right"
    >
      <div className="flex flex-col gap-6 p-5">
        <nav aria-label={t('Main')}>
          <ul className="flex flex-col gap-1">
            {nav.map((item) => (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  end={item.end}
                  onClick={() => onClose()}
                  className={({ isActive }) =>
                    `flex rounded-xl px-4 py-3 text-base font-medium ${
                      isActive ? 'bg-brand-soft text-brand-ink' : 'hover:bg-sunken'
                    }`
                  }
                >
                  {t(item.label)}
                </NavLink>
              </li>
            ))}
            <li>
              <NavLink
                to={account.to}
                onClick={() => onClose()}
                className="flex items-center gap-2 rounded-xl px-4 py-3 text-base font-medium hover:bg-sunken"
              >
                <UserRound aria-hidden className="size-4" />
                {account.label}
              </NavLink>
            </li>
          </ul>
        </nav>
        <div className="flex flex-col gap-3 border-t border-line pt-5">
          <p className="text-sm font-medium text-muted">{t('Language')}</p>
          <LanguageSwitch languages={site.languages} current={language} />
          <p className="text-sm font-medium text-muted">{t('Theme')}</p>
          <ThemeSwitch theme={theme} labelled />
        </div>
      </div>
    </Dialog>
  );
};

export const Header = ({
  site,
  language,
  places,
  theme,
  traveller,
}: {
  site: PublicSite;
  language: Language;
  /** The site's tours go somewhere, so Destinations has something to show. */
  places: boolean;
  theme: Theme;
  traveller: Traveller;
}) => {
  const { t } = useTranslation();
  const account = useAccountLink(language, traveller);
  const [open, setOpen] = useState(false);
  const nav = navOf(site, language, places);

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-surface/90 backdrop-blur supports-backdrop-filter:bg-surface/80">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-4 px-4 sm:px-6">
        <Wordmark site={site} language={language} />
        <nav aria-label={t('Main')} className="ml-6 hidden lg:block">
          <ul className="flex items-center gap-1">
            {nav.map((item) => (
              <li key={item.to}>
                <NavLink to={item.to} end={item.end} className={linkClass}>
                  {t(item.label)}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className="ml-auto hidden items-center gap-2 lg:flex">
          <LanguageSwitch languages={site.languages} current={language} />
          <ThemeSwitch theme={theme} />
          <Link
            to={account.to}
            className="inline-flex h-10 max-w-48 items-center gap-2 rounded-full border border-line-strong px-4 text-sm font-medium hover:bg-sunken"
          >
            <UserRound aria-hidden className="size-4 shrink-0" />
            <span className="truncate">{account.label}</span>
          </Link>
        </div>
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-haspopup="dialog"
          aria-expanded={open}
          className="ml-auto inline-flex size-11 items-center justify-center rounded-full border border-line-strong lg:hidden"
        >
          <Menu aria-hidden className="size-5" />
          <span className="sr-only">{t('Menu')}</span>
        </button>
      </div>
      <MobileMenu
        site={site}
        language={language}
        places={places}
        traveller={traveller}
        theme={theme}
        open={open}
        onClose={() => setOpen(false)}
      />
    </header>
  );
};
