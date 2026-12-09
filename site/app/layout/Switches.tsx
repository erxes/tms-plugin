import { Monitor, Moon, Sun } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useFetcher, useLocation } from 'react-router';
import { LANGUAGE_NAMES, type Language, pathIn } from '../languages.ts';

export type Theme = 'light' | 'dark' | null;

/** The same page in each of the site's languages. */
export const LanguageSwitch = ({
  languages,
  current,
  className = '',
}: {
  languages: Language[];
  current: Language;
  className?: string;
}) => {
  const { t } = useTranslation();
  const { pathname, search } = useLocation();

  if (languages.length < 2) return null;

  return (
    <ul aria-label={t('Language')} className={`flex items-center gap-1 ${className}`}>
      {languages.map((language) => (
        <li key={language}>
          <Link
            to={`${pathIn(pathname, language)}${search}`}
            lang={language}
            hrefLang={language}
            aria-current={language === current ? 'true' : undefined}
            className={`inline-flex h-9 items-center rounded-full px-3 text-sm font-medium transition ${
              language === current ? 'bg-sunken text-ink' : 'text-muted hover:text-ink'
            }`}
          >
            {LANGUAGE_NAMES[language]}
          </Link>
        </li>
      ))}
    </ul>
  );
};

const THEMES = [
  { value: 'light', label: 'Light', Icon: Sun },
  { value: 'dark', label: 'Dark', Icon: Moon },
  { value: 'system', label: 'System', Icon: Monitor },
] as const;

/**
 * Light, dark or the device's own setting, kept in a cookie so pages render in it. A form posts
 * the choice, so it works without JavaScript; with it, the page stays where it is.
 */
export const ThemeSwitch = ({ theme, labelled = false }: { theme: Theme; labelled?: boolean }) => {
  const { t } = useTranslation();
  const fetcher = useFetcher();
  const { pathname, search } = useLocation();
  const asked = fetcher.formData?.get('theme');
  const chosen = typeof asked === 'string' ? asked : (theme ?? 'system');

  return (
    <fetcher.Form
      method="post"
      action="/theme"
      className={labelled ? 'w-full' : 'flex items-center gap-1'}
    >
      <input type="hidden" name="back" value={`${pathname}${search}`} />
      <fieldset
        className={
          labelled
            ? 'flex w-full flex-col gap-1'
            : 'flex items-center gap-1 rounded-full border border-line p-0.5'
        }
      >
        <legend className="sr-only">{t('Theme')}</legend>
        {THEMES.map(({ value, label, Icon }) => (
          <button
            key={value}
            type="submit"
            name="theme"
            value={value}
            aria-pressed={chosen === value}
            aria-label={labelled ? undefined : t(label)}
            title={t(label)}
            className={`inline-flex items-center gap-2 rounded-full text-sm transition ${labelled ? 'h-10 px-4' : 'h-8 px-2'} ${
              chosen === value ? 'bg-sunken text-ink' : 'text-muted hover:text-ink'
            }`}
          >
            <Icon aria-hidden className="size-4" />
            {labelled && t(label)}
          </button>
        ))}
      </fieldset>
    </fetcher.Form>
  );
};
