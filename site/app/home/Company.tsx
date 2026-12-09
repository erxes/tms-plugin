import { ArrowRight, Mail, MapPin, Phone } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { PublicSite } from '../context.ts';
import type { Language } from '../languages.ts';
import { ButtonLink } from '../ui/button.tsx';

// The home page's words from the company: who it is, how to reach it, and the way to its tours.

/** The company's own introduction, shown only when it gave one. */
export const About = ({ name, text }: { name: string; text: string }) => {
  const { t } = useTranslation();

  return (
    <section aria-labelledby="about" className="border-y border-line bg-brand-soft">
      <div className="mx-auto grid max-w-7xl gap-6 px-4 py-16 sm:px-6 md:grid-cols-12">
        <h2 id="about" className="font-display text-3xl font-semibold md:col-span-4">
          {t('About {{name}}', { name })}
        </h2>
        <p className="text-lg leading-relaxed break-words whitespace-pre-line md:col-span-8">
          {text}
        </p>
      </div>
    </section>
  );
};

/** How to reach the company, when it gave a way: the contact page has the rest. */
export const Reach = ({ site, language }: { site: PublicSite; language: Language }) => {
  const { t } = useTranslation();

  return (
    <section aria-labelledby="reach" className="mx-auto max-w-7xl px-4 pt-16 sm:px-6">
      <div className="grid gap-6 rounded-3xl border border-line bg-raised p-6 sm:p-10 md:grid-cols-12 md:items-center">
        <div className="flex flex-col gap-2 md:col-span-5">
          <h2 id="reach" className="font-display text-3xl font-semibold">
            {t('Talk to us')}
          </h2>
          <p className="text-muted">
            {t('Ask {{name}} about a tour, dates or a booking.', { name: site.name })}
          </p>
        </div>
        <ul className="flex flex-col gap-3 text-sm md:col-span-7">
          {site.phone && (
            <li className="flex items-center gap-3">
              <Phone aria-hidden className="size-5 shrink-0 text-brand-ink" />
              <a
                href={`tel:${site.phone.replaceAll(' ', '')}`}
                className="font-medium hover:underline"
              >
                {site.phone}
              </a>
            </li>
          )}
          {site.email && (
            <li className="flex items-center gap-3">
              <Mail aria-hidden className="size-5 shrink-0 text-brand-ink" />
              <a href={`mailto:${site.email}`} className="font-medium break-all hover:underline">
                {site.email}
              </a>
            </li>
          )}
          {site.address[language] && (
            <li className="flex items-start gap-3">
              <MapPin aria-hidden className="mt-0.5 size-5 shrink-0 text-brand-ink" />
              <span className="whitespace-pre-line">{site.address[language]}</span>
            </li>
          )}
        </ul>
      </div>
    </section>
  );
};

export const Closing = ({ to }: { to: string }) => {
  const { t } = useTranslation();

  return (
    <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
      <div className="flex flex-col items-start gap-6 rounded-3xl bg-brand px-8 py-12 text-brand-fg sm:flex-row sm:items-center sm:justify-between sm:px-12">
        <div className="flex flex-col gap-2">
          <h2 className="font-display text-3xl font-semibold">{t('Ready for your next trip?')}</h2>
          <p className="opacity-90">{t('Find the tour and the dates that suit you.')}</p>
        </div>
        <ButtonLink to={to} variant="photo" size="lg">
          {t('Browse tours')}
          <ArrowRight aria-hidden className="size-4" />
        </ButtonLink>
      </div>
    </section>
  );
};
