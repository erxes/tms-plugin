import { CalendarX } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { PublicSite } from '../context.ts';
import type { Language } from '../languages.ts';
import { hasContact } from '../layout/nav.ts';
import { ButtonLink } from '../ui/button.tsx';
import type { Closed } from './page.server.ts';
import { CompanyContact } from '../layout/CompanyContact.tsx';

const WORDS: Record<Closed | 'missing', { title: string; text: string }> = {
  offline: {
    title: 'This company takes bookings directly',
    text: 'Online booking isn’t open on this site. Contact the company to book this date.',
  },
  request: {
    title: 'This tour is priced on request',
    text: 'The price depends on your group and dates. Contact the company for a quote.',
  },
  full: {
    title: 'This date is fully booked',
    text: 'Every seat is taken. Choose another date on the tour’s page.',
  },
  closed: {
    title: 'Sales for this date have closed',
    text: 'It can no longer be booked online. Choose another date on the tour’s page.',
  },
  missing: {
    title: 'This date is not on sale',
    text: 'It may have passed, or the address may be wrong.',
  },
};

/** Why this date books nowhere online, and where the visitor can go instead. */
export const ClosedCheckout = ({
  why,
  site,
  language,
  tourId,
}: {
  why: Closed | 'missing';
  site: PublicSite;
  language: Language;
  tourId: string | null;
}) => {
  const { t } = useTranslation();
  const words = WORDS[why];
  const contact = (why === 'offline' || why === 'request') && hasContact(site);

  return (
    <div className="mx-auto flex max-w-xl flex-col items-center gap-5 py-16 text-center">
      <span className="flex size-16 items-center justify-center rounded-full bg-sunken text-muted">
        <CalendarX aria-hidden className="size-7" />
      </span>
      <h1 className="font-display text-3xl font-semibold">{t(words.title)}</h1>
      <p className="text-muted">{t(words.text)}</p>
      {(why === 'offline' || why === 'request') && !contact && <CompanyContact />}
      <div className="flex flex-wrap justify-center gap-3">
        {tourId && (
          <ButtonLink to={`/${language}/tours/${tourId}`} variant="primary">
            {t('Back to the tour')}
          </ButtonLink>
        )}
        {contact ? (
          <ButtonLink to={`/${language}/contact`} variant="outline">
            {t('Contact')}
          </ButtonLink>
        ) : (
          <ButtonLink to={`/${language}/tours`} variant="outline">
            {t('See our tours')}
          </ButtonLink>
        )}
      </div>
    </div>
  );
};
