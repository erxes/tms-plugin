import { useMemo, type ReactNode } from 'react';
import { I18nextProvider } from 'react-i18next';
import {
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  useLocation,
  useRouteLoaderData,
} from 'react-router';
import type { Route } from './+types/root';
import appCss from './app.css?url';
import { siteContext } from './context.ts';
import { wordsIn } from './i18n.ts';
import { languageAt, languageOf } from './languages.ts';
import { themeIn } from './themeCookie.ts';
import { revalidates } from './checkout/unanswered.ts';
import { PageFailed } from './layout/Frame.tsx';

export const links: Route.LinksFunction = () => [{ rel: 'stylesheet', href: appCss }];

/** The site, the response's nonce, the page's language and the visitor's theme. */
export const loader = ({ context, request, params }: Route.LoaderArgs) => {
  const { site, nonce } = context.get(siteContext);

  return {
    site,
    nonce,
    language: languageOf(site, params.lang),
    theme: themeIn(request.headers.get('cookie')),
  };
};

/** Not after a checkout step that got no answer: see `revalidates`. */
export const shouldRevalidate = revalidates;

export const Layout = ({ children }: { children: ReactNode }) => {
  const data = useRouteLoaderData<typeof loader>('root');
  const { pathname } = useLocation();
  // Without the root's answer (a page that failed to load), the address's own language.
  const language = data?.language ?? languageAt(pathname) ?? 'en';
  const i18n = useMemo(() => wordsIn(language), [language]);

  return (
    <html lang={language} data-theme={data?.theme ?? undefined}>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        {data && <meta name="theme-color" content={data.site.colours.primary} />}
        <Meta />
        <Links />
        {data && (
          // The company's colours; the version changes the address whenever they change.
          <link rel="stylesheet" href={`/brand.css?v=${data.site.version}`} />
        )}
        {data?.site.favicon && <link rel="icon" href={data.site.favicon} />}
      </head>
      <body className="flex min-h-dvh flex-col bg-surface text-ink antialiased">
        <I18nextProvider i18n={i18n}>{children}</I18nextProvider>
        <ScrollRestoration nonce={data?.nonce} />
        <Scripts nonce={data?.nonce} />
      </body>
    </html>
  );
};

export default function App() {
  return <Outlet />;
}

/**
 * The last resort: a page whose answer never came (the connection dropped while it loaded) lands
 * here with every route's data gone, so it shows only words and the ways on, which cannot fail.
 */
export const ErrorBoundary = ({ error }: Route.ErrorBoundaryProps) => <PageFailed error={error} />;
