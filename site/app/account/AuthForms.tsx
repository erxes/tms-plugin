import { Mail, MessageSquareText, Smartphone } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Form, useNavigation } from 'react-router';
import { Button } from '../ui/button.tsx';
import { Field, Input } from '../ui/form.tsx';
import type { Address, AuthProblem, StepAnswer } from './auth.server.ts';
import type { SignInMethods } from './signInPage.server.ts';

const PROBLEMS: Record<AuthProblem, string> = {
  code: 'That code isn’t right, or it has expired. Check it, or ask for a new one.',
  tooMany: 'Too many codes for this address. Wait a little, then ask again.',
  unavailable: 'Codes can’t be sent this way right now. Try your email address.',
  noAccount: 'There is no account for this phone yet. Create one first.',
  pending: 'We haven’t received your text yet. Send it, then try again.',
  field: 'Some details aren’t right. Check them and try again.',
  invalid:
    'Check the address: write an email like name@example.com, or a phone with its country code.',
  failed: 'Something went wrong on our side. Try again in a moment.',
};

/** The notes that name a way in, for a portal that offers only one: never point at the other. */
const ONE_WAY: Partial<Record<AuthProblem, Record<'email' | 'phone', string>>> = {
  unavailable: {
    email: 'Codes can’t be emailed right now. Try again in a moment.',
    phone: 'Codes can’t be sent to phones right now. Try again in a moment.',
  },
  invalid: {
    email: 'Check the address: write an email like name@example.com.',
    phone: 'Check the number: write it with its country code, like +976 9911 2233.',
  },
};

/** What a code refused leaves on the page: the code step, to type it again or text it. */
const TRY_AGAIN = new Set<AuthProblem>(['code', 'pending', 'failed']);

type Sent = Extract<StepAnswer, { ok: true }>;

/**
 * The code on its way, while there is one to type: a wrong code keeps the step and what was
 * entered, and only another problem goes back to the address.
 */
export const useSentCode = (answer: StepAnswer | undefined) => {
  const [last, setLast] = useState<Sent | null>(null);

  if (answer?.ok && answer !== last) setLast(answer);

  if (!answer) return null;

  if (answer.ok) return answer;

  return TRY_AGAIN.has(answer.problem) ? last : null;
};

/** The only way in, or null when the portal offers both. */
const onlyWay = (methods: SignInMethods) => {
  if (methods.email && methods.phone) return null;

  return methods.email ? 'email' : 'phone';
};

export const AuthProblemNote = ({
  problem,
  methods,
}: {
  problem: AuthProblem;
  methods: SignInMethods | null;
}) => {
  const { t } = useTranslation();
  const only = methods && onlyWay(methods);
  const text = (only && ONE_WAY[problem]?.[only]) ?? PROBLEMS[problem];

  return (
    <p role="alert" className="rounded-xl bg-danger-soft p-3 text-sm text-danger">
      {t(text)}
    </p>
  );
};

/** How the page says a code reaches the traveller, for the ways the portal offers. */
export const codeIntro = (methods: SignInMethods | null) => {
  if (!methods || (methods.email && methods.phone)) {
    return 'We send a code to your email or phone: no password needed.';
  }

  return methods.email
    ? 'We send a code to your email: no password needed.'
    : 'We send a code to your phone: no password needed.';
};

/** Email, phone or a choice of the two, as the portal lets travellers sign in. */
export const AddressFields = ({
  methods,
  address,
}: {
  methods: SignInMethods;
  address?: Address;
}) => {
  const { t } = useTranslation();
  const only = onlyWay(methods);
  const [chosen, setChosen] = useState<'email' | 'phone'>(address?.kind ?? 'email');
  const kind = only ?? chosen;

  return (
    <div className="flex flex-col gap-3">
      {only ? (
        <input type="hidden" name="kind" value={only} />
      ) : (
        <fieldset className="flex gap-2">
          <legend className="sr-only">{t('Sign in with')}</legend>
          {(
            [
              ['email', t('Email'), Mail],
              ['phone', t('Phone'), Smartphone],
            ] as const
          ).map(([value, label, Icon]) => (
            <label
              key={value}
              className="flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-full border border-line-strong px-4 py-2 text-sm has-checked:border-brand-ink has-checked:bg-brand-soft has-checked:text-brand-ink has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand"
            >
              <input
                type="radio"
                name="kind"
                value={value}
                checked={kind === value}
                onChange={() => setChosen(value)}
                className="sr-only"
              />
              <Icon aria-hidden className="size-4" />
              {label}
            </label>
          ))}
        </fieldset>
      )}
      <Field label={kind === 'email' ? t('Email') : t('Phone')}>
        {(ids) => (
          <Input
            {...ids}
            key={kind}
            name="value"
            required
            type={kind === 'email' ? 'email' : 'tel'}
            autoComplete={kind === 'email' ? 'email' : 'tel'}
            placeholder={kind === 'email' ? 'name@example.com' : '+976 9911 2233'}
            defaultValue={address?.kind === kind ? address.value : ''}
          />
        )}
      </Field>
    </div>
  );
};

/**
 * Where the code went, or (on a portal where travellers text it) what to text and where. A sign-up
 * always gets a code; a sign-in only when the address has an account, which the page never tells.
 */
const SentNote = ({ sent, purpose }: { sent: Sent; purpose: 'sign-in' | 'sign-up' }) => {
  const { t } = useTranslation();
  const minutes = Math.max(1, Math.round(sent.expiresInSeconds / 60));
  const values = { address: sent.address.value, minutes };

  return sent.reply ? (
    <div className="flex flex-col gap-2 rounded-xl bg-sunken p-4 text-sm">
      <p className="flex items-center gap-2 font-semibold">
        <MessageSquareText aria-hidden className="size-4" />
        {sent.reply.instruction}
      </p>
      <a
        href={sent.reply.smsUri}
        className="font-medium text-brand-ink underline underline-offset-4"
      >
        {t('Open messages to send {{text}} to {{to}}', {
          text: sent.reply.text,
          to: sent.reply.to,
        })}
      </a>
    </div>
  ) : (
    <output className="block text-sm text-muted">
      {purpose === 'sign-up'
        ? t('We sent a 6-digit code to {{address}}. It works for {{minutes}} minutes.', values)
        : t(
            'If {{address}} belongs to an account here, we sent it a 6-digit code. It works for {{minutes}} minutes. No code? Check the address, or create an account.',
            values,
          )}
    </output>
  );
};

/**
 * The code step: the code core sent, typed in, or (on a portal where travellers text it) what to
 * text and where. The address rides along hidden; "Send a new code" asks again for it.
 */
export const CodeStep = ({
  sent,
  purpose,
  intent,
  resend,
  submitLabel,
  carry = {},
}: {
  sent: Sent;
  purpose: 'sign-in' | 'sign-up';
  intent: string;
  resend: string;
  submitLabel: string;
  /** What else asking again needs: a sign-up's name. */
  carry?: Record<string, string>;
}) => {
  const { t } = useTranslation();
  const busy = useNavigation().state !== 'idle';

  const hidden = (
    <>
      <input type="hidden" name="kind" value={sent.address.kind} />
      <input type="hidden" name="value" value={sent.address.value} />
      {Object.entries(carry).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
    </>
  );

  return (
    <div className="flex flex-col gap-4">
      <SentNote sent={sent} purpose={purpose} />
      <Form method="post" className="flex flex-col gap-3">
        {hidden}
        <input type="hidden" name="intent" value={intent} />
        {sent.reply ? (
          <input type="hidden" name="code" value={sent.reply.text} />
        ) : (
          <Field label={t('Code')}>
            {(ids) => (
              <Input
                {...ids}
                name="code"
                required
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="\d{6}"
                maxLength={6}
                className="text-center text-lg tracking-widest"
              />
            )}
          </Field>
        )}
        <Button type="submit" variant="primary" size="lg" disabled={busy}>
          {busy ? t('Checking…') : sent.reply ? t('I have sent it') : submitLabel}
        </Button>
      </Form>
      <Form method="post">
        {hidden}
        <input type="hidden" name="intent" value={resend} />
        <Button type="submit" variant="ghost" size="sm" disabled={busy}>
          {t('Send a new code')}
        </Button>
      </Form>
    </div>
  );
};
