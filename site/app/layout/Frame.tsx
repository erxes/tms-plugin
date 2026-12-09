import { CircleAlert } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { isRouteErrorResponse, useLocation, useNavigation } from 'react-router';
import { ButtonLink } from '../ui/button.tsx';
import { Footer } from './Footer.tsx';
import { Header } from './Header.tsx';

/** What the site's header and footer show. */
export type Frame = ComponentProps<typeof Header> & ComponentProps<typeof Footer>;

/** Says the page shows a member's unpublished draft, and the way back to the live website. */
const PreviewBanner = () => {
  const { t } = useTranslation();

  return (
    <aside
      aria-label={t('Preview')}
      className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 bg-warning-soft px-4 py-2 text-center text-sm text-warning"
    >
      <p className="font-semibold">
        {t('Preview: these changes are not published. Visitors don’t see them yet.')}
      </p>
      <a href="/site-preview/end" className="font-semibold underline underline-offset-2">
        {t('End preview')}
      </a>
    </aside>
  );
};

/** The site's header, menus and footer around a page. */
export const Chrome = ({ frame, children }: { frame: Frame; children: ReactNode }) => {
  const { t } = useTranslation();
  const navigation = useNavigation();

  return (
    <>
      <a
        href="#content"
        className="sr-only z-50 rounded-full bg-raised px-4 py-2 shadow focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        {t('Skip to content')}
      </a>
      {frame.site.preview && <PreviewBanner />}
      <Header {...frame} />
      {navigation.state === 'loading' && (
        <div aria-hidden className="fixed inset-x-0 top-0 z-50 h-1 animate-pulse bg-brand" />
      )}
      <main id="content" aria-busy={navigation.state === 'loading'} className="flex-1">
        {children}
      </main>
      <Footer {...frame} />
    </>
  );
};

/** What went wrong, in words, with the ways on. What the error was stays in the server's log. */
const Failed = ({ missing, language }: { missing: boolean; language: string }) => {
  const { t } = useTranslation();
  const { pathname, search } = useLocation();

  return (
    <div className="mx-auto flex max-w-xl flex-col items-center gap-5 px-4 py-20 text-center sm:px-6">
      <span className="flex size-16 items-center justify-center rounded-full bg-sunken text-muted">
        <CircleAlert aria-hidden className="size-7" />
      </span>
      <h1 className="font-display text-3xl font-semibold">
        {missing ? t('Page not found') : t('This page could not load')}
      </h1>
      <p className="text-muted">
        {missing
          ? t('The address may be wrong, or the page may have moved.')
          : t('Something went wrong on our side. Try again in a moment.')}
      </p>
      <div className="flex flex-wrap justify-center gap-3">
        {!missing && (
          <ButtonLink to={`${pathname}${search}`} reloadDocument variant="primary">
            {t('Try again')}
          </ButtonLink>
        )}
        <ButtonLink to={`/${language}`} variant={missing ? 'primary' : 'outline'}>
          {t('Back to the home page')}
        </ButtonLink>
      </div>
    </div>
  );
};

/**
 * A page that failed to load, inside the site's header and footer when they are known, so the
 * visitor keeps the menus. Trying again loads the page afresh.
 */
export const PageFailed = ({ error, frame }: { error: unknown; frame?: Frame }) => {
  const { i18n } = useTranslation();
  const missing = isRouteErrorResponse(error) && error.status === 404;

  if (!frame) {
    return (
      <main id="content" className="flex-1">
        <Failed missing={missing} language={i18n.language} />
      </main>
    );
  }

  return (
    <Chrome frame={frame}>
      <Failed missing={missing} language={frame.language} />
    </Chrome>
  );
};
