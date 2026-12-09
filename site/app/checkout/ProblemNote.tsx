import { CircleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { Problem } from './views.server.ts';

const WORDS: Record<Problem | 'nothingDue', { title: string; text: string }> = {
  seats: {
    title: 'Not enough seats left',
    text: 'Others booked meanwhile. Choose fewer travellers or another date.',
  },
  holdExpired: {
    title: 'Your seats are no longer held',
    text: 'The time to book ran out, so the seats went back on sale. Hold them again to go on.',
  },
  priceChanged: {
    title: 'The price has changed',
    text: 'Check the new total below and accept it to book.',
  },
  priceOnRequest: {
    title: 'This tour is priced on request',
    text: 'Contact the company for a price for your group.',
  },
  noPrice: {
    title: 'This group can’t be priced online',
    text: 'The company has no online price for these travellers. Try others, or contact the company.',
  },
  gone: {
    title: 'This date is no longer on sale',
    text: 'Choose another date on the tour’s page.',
  },
  invalid: {
    title: 'Some details are missing',
    text: 'Check the fields marked below.',
  },
  failed: {
    title: 'Something went wrong on our side',
    text: 'Nothing was booked twice. Try again in a moment.',
  },
  offline: {
    title: 'We couldn’t reach the booking system',
    text: 'Check your connection and try again. What you entered is kept, and trying again never holds or books twice.',
  },
  retryMismatch: {
    title: 'The details differ from the original booking',
    text: 'Check My bookings or ask the company to verify the existing booking before trying again.',
  },
  unrecovered: {
    title: 'Your booking can’t open here',
    text: 'It went through, but this browser doesn’t have the details to show it. The company has your booking: contact them to see it.',
  },
  nothingDue: {
    title: 'Nothing is left to pay',
    text: 'This part of the booking is already paid or being paid.',
  },
};

/** Why the step stopped, said as an alert, with what the visitor can do next. */
export const ProblemNote = ({
  problem,
  seats,
  children,
}: {
  problem: Problem | 'nothingDue';
  /** Seats left, when there were too few. */
  seats?: number;
  children?: ReactNode;
}) => {
  const { t } = useTranslation();
  const words = WORDS[problem];

  return (
    <div
      role="alert"
      className="flex scroll-mt-24 flex-col gap-3 rounded-2xl border border-danger/40 bg-danger-soft p-4 text-sm"
    >
      <p className="flex items-start gap-3">
        <CircleAlert aria-hidden className="mt-0.5 size-5 shrink-0 text-danger" />
        <span>
          <span className="block font-semibold text-ink">{t(words.title)}</span>
          {t(words.text)}
          {problem === 'seats' && seats !== undefined && (
            <span className="block font-medium text-ink">
              {t('{{count}} seats left', { count: seats })}
            </span>
          )}
        </span>
      </p>
      {children}
    </div>
  );
};
