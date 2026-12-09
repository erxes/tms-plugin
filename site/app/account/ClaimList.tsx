import { CircleCheck, CirclePlus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Form, useNavigation } from 'react-router';
import { Button } from '../ui/button.tsx';
import type { ClaimAnswer } from './bookings.server.ts';

const PROBLEMS = {
  gone: 'This booking can’t be added any more: its access has ended, or it was made on another site. Contact the company with its reference.',
  elsewhere: 'This booking is already in another account.',
  failed: 'It couldn’t be added just now. Nothing changed: try again in a moment.',
} as const;

/** One guest booking of this browser, and the press that adds it to the account. */
const Claimable = ({ number, refused }: { number: string; refused: ClaimAnswer | null }) => {
  const { t } = useTranslation();
  const navigation = useNavigation();
  const busy = navigation.state !== 'idle' && navigation.formData?.get('number') === number;

  return (
    <li className="flex flex-col gap-2 rounded-2xl border border-dashed border-line-strong p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="font-mono font-semibold">{number}</span>
        <Form method="post">
          <input type="hidden" name="intent" value="claim" />
          <input type="hidden" name="number" value={number} />
          <Button type="submit" variant="outline" size="sm" disabled={navigation.state !== 'idle'}>
            <CirclePlus aria-hidden className="size-4" />
            {busy ? t('Adding…') : t('Add to my account')}
          </Button>
        </Form>
      </div>
      {refused && (
        <p role="alert" className="text-sm text-danger">
          {t(PROBLEMS[refused.problem])}
        </p>
      )}
    </li>
  );
};

/**
 * Guest bookings made in this browser that aren't in the account. Each joins it only when the
 * traveller adds it here: an email that matches never adds one.
 */
export const ClaimList = ({
  numbers,
  refused,
}: {
  numbers: string[];
  refused: ClaimAnswer | null;
}) => {
  const { t } = useTranslation();

  const shown =
    refused && !numbers.includes(refused.number) ? [...numbers, refused.number] : numbers;

  if (!shown.length) return null;

  return (
    <section aria-labelledby="claim-heading" className="flex flex-col gap-3">
      <h2 id="claim-heading" className="font-display text-lg font-semibold">
        {t('Bookings made in this browser')}
      </h2>
      <p className="text-sm text-muted">
        {t(
          'You booked these without signing in. Add one to see it here on any device; its browser link then stops.',
        )}
      </p>
      <ul className="flex flex-col gap-2">
        {shown.map((number) => (
          <Claimable
            key={number}
            number={number}
            refused={refused?.number === number ? refused : null}
          />
        ))}
      </ul>
    </section>
  );
};

/** Says which booking was just added: it now shows in the account's list. */
export const ClaimedNote = ({ number }: { number: string | null }) => {
  const { t } = useTranslation();

  if (!number) return null;

  return (
    <output className="flex items-center gap-2 rounded-2xl bg-success-soft p-4 text-sm font-medium">
      <CircleCheck aria-hidden className="size-4 shrink-0 text-success" />
      {t('Added to your account: {{number}}', { number })}
    </output>
  );
};
