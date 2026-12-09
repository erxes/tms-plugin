import { CalendarX, ChevronRight, Users } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Badge, type Tone } from '../ui/badge.tsx';
import type { BookingParts } from './bookingParts.server.ts';

const REQUEST: Record<string, { tone: Tone; label: string; text: string }> = {
  pending: {
    tone: 'warning',
    label: 'Cancellation requested',
    text: 'The company is reviewing your request. Your booking stays as it is until they decide.',
  },
  approved: {
    tone: 'danger',
    label: 'Cancelled at your request',
    text: 'The company cancelled the booking. Any refund follows its cancellation policy.',
  },
  rejected: {
    tone: 'neutral',
    label: 'Cancellation declined',
    text: 'The company kept the booking. You can ask again, or contact them.',
  },
};

/** What the traveller may do with the booking: keep who travels up to date, or ask to cancel. */
export const BookingRequests = ({
  cancellation,
  base,
  editable,
}: {
  cancellation: BookingParts['cancellation'];
  base: string;
  /** The booking may still change: not cancelled, not under way or over. */
  editable: boolean;
}) => {
  const { t } = useTranslation();
  const request = cancellation.request && REQUEST[cancellation.request.status];

  return (
    <section aria-labelledby="manage-heading" className="flex flex-col gap-3">
      <h2 id="manage-heading" className="font-display text-xl font-semibold">
        {t('Manage this booking')}
      </h2>
      {request && cancellation.request && (
        <div className="flex flex-col gap-2 rounded-2xl border border-line bg-raised p-4 text-sm">
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={request.tone}>{t(request.label)}</Badge>
            <span className="text-muted">{cancellation.request.asked}</span>
          </span>
          <p>{t(request.text)}</p>
          {cancellation.request.note && (
            <p className="text-muted">
              {t('The company’s note: {{note}}', { note: cancellation.request.note })}
            </p>
          )}
        </div>
      )}
      <ul className="flex flex-col gap-2">
        {editable && (
          <li>
            <Link
              to={`${base}/travellers`}
              className="flex items-center gap-3 rounded-2xl border border-line bg-raised p-4 hover:bg-sunken"
            >
              <Users aria-hidden className="size-5 shrink-0 text-brand-ink" />
              <span className="flex-1 font-medium">{t('Traveller details')}</span>
              <ChevronRight aria-hidden className="size-4 text-muted" />
            </Link>
          </li>
        )}
        {cancellation.requestable && cancellation.request?.status !== 'pending' && (
          <li>
            <Link
              to={`${base}/cancel`}
              className="flex items-center gap-3 rounded-2xl border border-line bg-raised p-4 hover:bg-sunken"
            >
              <CalendarX aria-hidden className="size-5 shrink-0 text-danger" />
              <span className="flex-1 font-medium">{t('Request cancellation')}</span>
              <ChevronRight aria-hidden className="size-4 text-muted" />
            </Link>
          </li>
        )}
      </ul>
    </section>
  );
};
