import { CircleCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useFetcher } from 'react-router';
import { Button } from '../ui/button.tsx';
import type { Answer } from './actions.server.ts';
import { ProblemNote } from './ProblemNote.tsx';
import { Steps } from './Steps.tsx';

/**
 * A reload after a booking whose answer never arrived: TMS says the seats became a booking. One
 * press opens it with this browser's own keys; nothing is booked again. When the browser no longer
 * has the details it booked with (`kept` false), the page says where the booking is instead.
 */
export const Recover = ({ kept }: { kept: boolean }) => {
  const { t } = useTranslation();
  const fetcher = useFetcher<Answer>();
  const busy = fetcher.state !== 'idle';
  const problem = !busy && fetcher.data?.ok === false ? fetcher.data.problem : null;

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <Steps current={5} />
      <section
        aria-labelledby="recover-heading"
        className="flex flex-col items-start gap-4 rounded-2xl border border-line bg-raised p-6"
      >
        <CircleCheck aria-hidden className="size-7 text-success" />
        <h2 id="recover-heading" className="font-display text-2xl font-semibold">
          {t('Your booking went through')}
        </h2>
        <p className="text-muted">
          {kept
            ? t(
                'The connection dropped before its confirmation reached you. Open it here: nothing is booked again.',
              )
            : t(
                'It went through, but this browser doesn’t have the details to show it. The company has your booking: contact them to see it.',
              )}
        </p>
        {problem && <ProblemNote problem={problem} />}
        {kept && (
          <Button
            type="button"
            variant="accent"
            size="lg"
            wrap
            className="w-full sm:w-auto"
            disabled={busy}
            onClick={() =>
              void fetcher.submit(
                { intent: 'recover' },
                { method: 'post', encType: 'application/json' },
              )
            }
          >
            {busy ? t('Opening your booking…') : t('Show my booking')}
          </Button>
        )}
      </section>
    </div>
  );
};
