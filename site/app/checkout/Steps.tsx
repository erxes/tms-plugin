import { Check } from 'lucide-react';
import { useTranslation } from 'react-i18next';

/** The six steps of booking: four on the checkout page, the last two on the booking's own. */
export const STEPS = [
  'Date and travellers',
  'Travellers',
  'Contact',
  'Review',
  'Confirmation',
  'Payment',
] as const;

/**
 * Where the visitor is: a numbered list a screen reader reads as "step 2 of 6, current". Done
 * steps show a tick. A phone shows the current step's name only; wider screens give each step a
 * column of its own with its name under its number, so a long name wraps in its column and never
 * runs into the next.
 */
export const Steps = ({ current }: { current: number }) => {
  const { t } = useTranslation();

  return (
    <nav aria-label={t('Booking steps')}>
      <ol className="flex items-center gap-1.5 sm:grid sm:grid-cols-6 sm:items-start sm:gap-0">
        {STEPS.map((name, at) => {
          const step = at + 1;
          const done = step < current;
          const now = step === current;

          return (
            <li
              key={name}
              aria-current={now ? 'step' : undefined}
              className={`flex min-w-0 items-center gap-2 sm:flex-col sm:gap-1.5 ${now ? 'flex-1' : ''}`}
            >
              <span className="flex items-center sm:w-full">
                <span
                  aria-hidden
                  className={`hidden h-px flex-1 sm:block ${step > 1 ? 'bg-line-strong' : ''}`}
                />
                <span
                  className={`flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                    now
                      ? 'bg-brand text-brand-fg'
                      : done
                        ? 'bg-brand-soft text-brand-ink'
                        : 'bg-sunken text-muted'
                  }`}
                >
                  {done ? <Check aria-hidden className="size-3.5" /> : step}
                </span>
                <span
                  aria-hidden
                  className={`hidden h-px flex-1 sm:block ${step < STEPS.length ? 'bg-line-strong' : ''}`}
                />
              </span>
              <span
                className={`min-w-0 text-sm sm:px-1 sm:text-center sm:text-xs sm:leading-snug sm:break-words ${
                  now
                    ? 'truncate font-semibold text-ink sm:whitespace-normal'
                    : 'sr-only text-muted sm:not-sr-only'
                }`}
              >
                {t(name)}
                {done && <span className="sr-only"> ({t('done')})</span>}
              </span>
            </li>
          );
        })}
      </ol>
      <p className="mt-2 text-xs text-muted sm:hidden">
        {t('Step {{step}} of {{count}}', { step: current, count: STEPS.length })}
      </p>
    </nav>
  );
};
