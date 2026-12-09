import { CalendarCheck, LogOut, Settings, UserRound } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Form, Link, Outlet, useLocation } from 'react-router';
import { siteContext } from '../context.ts';
import { languageOf } from '../languages.ts';
import { Button } from '../ui/button.tsx';
import type { Route } from './+types/accountLayout';

/** The account's frame: its pages for a signed-in traveller; signed out, the page alone. */
export const loader = ({ context, params }: Route.LoaderArgs) => {
  const visit = context.get(siteContext);

  return {
    language: languageOf(visit.site, params.lang),
    name: visit.customer?.name ?? null,
    signedIn: visit.customer !== null,
  };
};

export const headers = () => ({ 'Cache-Control': 'private, no-store' });

const LINKS = [
  { to: '', label: 'My bookings', icon: CalendarCheck },
  { to: '/profile', label: 'Profile', icon: UserRound },
  { to: '/settings', label: 'Account settings', icon: Settings },
] as const;

/** A booking's or a waitlist place's own page belongs under My bookings in the menu. */
const UNDER_BOOKINGS = /^\/[^/]+\/account\/(bookings|waitlist)\//;

/**
 * The account's frame. On a phone: the greeting and Sign out on one line, the account's pages in a
 * row that scrolls sideways. From a laptop up: the same in a column beside the page.
 */
export default function AccountLayout({ loaderData }: Route.ComponentProps) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const { language, name, signedIn } = loaderData;

  if (!signedIn) return <Outlet />;

  const inBookings = UNDER_BOOKINGS.test(pathname);

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-6 sm:px-6 lg:flex-row lg:gap-10 lg:py-8">
      <aside className="flex flex-col gap-3 lg:w-60 lg:shrink-0 lg:gap-4">
        <div className="flex items-center justify-between gap-3 lg:flex-col lg:items-start">
          <p className="min-w-0 max-w-full truncate font-display text-lg font-semibold lg:text-xl">
            {name ? t('Hello, {{name}}', { name }) : t('Your account')}
          </p>
          <Form method="post" action={`/${language}/sign-out`} className="shrink-0 lg:order-last">
            <Button type="submit" variant="ghost" size="sm">
              <LogOut aria-hidden className="size-4" />
              {t('Sign out')}
            </Button>
          </Form>
        </div>
        <nav
          aria-label={t('Account')}
          className="-mx-4 overflow-x-auto px-4 py-1 sm:-mx-6 sm:px-6 lg:mx-0 lg:overflow-visible lg:px-0 lg:py-0"
        >
          <ul className="flex gap-1 lg:flex-col">
            {LINKS.map(({ to, label, icon: Icon }) => {
              const href = `/${language}/account${to}`;

              // The page itself, or a booking's own page under My bookings.
              const current =
                pathname === href ? 'page' : to === '' && inBookings ? 'true' : undefined;

              return (
                <li key={label} className="shrink-0">
                  <Link
                    to={href}
                    aria-current={current}
                    className={`flex items-center gap-2 rounded-full px-4 py-2 text-sm whitespace-nowrap hover:bg-sunken ${
                      current ? 'bg-brand-soft font-semibold text-brand-ink' : 'text-muted'
                    }`}
                  >
                    <Icon aria-hidden className="size-4" />
                    {t(label)}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      </aside>
      <div className="min-w-0 flex-1">
        <Outlet />
      </div>
    </div>
  );
}
