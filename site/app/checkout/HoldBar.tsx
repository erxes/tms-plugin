import { TimerReset } from 'lucide-react';
import { type ReactNode, useEffect, useEffectEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useHydrated } from '../ui/hydrated.ts';

/** Minutes and seconds left, from the visitor's clock set right by the server's. */
const leftOf = (expiresAt: string, skew: number, now: number) =>
  Math.max(0, Math.floor((Date.parse(expiresAt) - (now + skew)) / 1000));

const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

/**
 * How long the seats stay held. It only informs: TMS's expiry decides, and booking checks it
 * again. The time shows once the page runs in the browser, so the server's page and the
 * browser's agree.
 */
export const HoldBar = ({
  seats,
  expiresAt,
  skew,
  expired,
  onExpired,
  children,
}: {
  seats: number;
  expiresAt: string;
  /** The server's clock minus the browser's, in milliseconds. */
  skew: number;
  expired: boolean;
  onExpired: () => void;
  children?: ReactNode;
}) => {
  const { t } = useTranslation();
  const hydrated = useHydrated();
  const [now, setNow] = useState(() => Date.now());
  const left = leftOf(expiresAt, skew, now);

  const expire = useEffectEvent(onExpired);

  useEffect(() => {
    if (expired) return;

    const timer = setInterval(() => {
      const at = Date.now();

      setNow(at);

      if (leftOf(expiresAt, skew, at) === 0) expire();
    }, 1000);

    return () => clearInterval(timer);
  }, [expiresAt, skew, expired]);

  if (expired) {
    return (
      <div
        role="alert"
        className="flex flex-col gap-3 rounded-2xl border border-warning bg-warning-soft p-4 text-sm sm:flex-row sm:items-center"
      >
        <TimerReset aria-hidden className="size-5 shrink-0 text-warning" />
        <p className="flex-1">
          <span className="block font-semibold text-ink">{t('Your seats are no longer held')}</span>
          {t('The time to book ran out, so the seats went back on sale. Hold them again to go on.')}
        </p>
        {children}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl bg-success-soft p-4 text-sm">
      <TimerReset aria-hidden className="size-5 shrink-0 text-success" />
      <p className="flex-1">
        <span className="font-semibold text-ink">
          {t('{{count}} seats held for you', { count: seats })}
        </span>{' '}
        {hydrated && (
          <span role="timer" aria-live="off" className="text-muted">
            {t('for {{time}} more', { time: clock(left) })}
          </span>
        )}
      </p>
    </div>
  );
};
