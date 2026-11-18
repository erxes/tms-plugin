import { matchQuery, type QueryKey, useQueryClient } from '@tanstack/react-query';
import { toast } from 'erxes-ui';
import { getI18n } from 'react-i18next';
import { label, money } from './format.ts';

type Issue = Record<string, unknown>;

const isIssue = (value: unknown): value is Issue => typeof value === 'object' && value !== null;

const t = (key: string, values: Record<string, unknown> = {}) =>
  getI18n().t(key, { ns: 'tms', ...values, interpolation: { escapeValue: false } });

/** `startDate` → `Start date`, in the UI's language. */
const wordsOf = (part: string) => {
  const words = part
    .replaceAll(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replaceAll('_', ' ')
    .toLowerCase();

  return t(`${words.charAt(0).toUpperCase()}${words.slice(1)}`);
};

const fieldOf = (path: unknown) =>
  (Array.isArray(path) ? path : [])
    .map((part: unknown) => (typeof part === 'number' ? `#${part + 1}` : wordsOf(String(part))))
    .join(' ');

const issueOf = ({ code, origin, minimum, maximum, inclusive, message }: Issue) => {
  const max = String(maximum);
  const min = String(minimum);

  if (code === 'too_big' && origin === 'number')
    return inclusive
      ? t('must be {{max}} or less', { max })
      : t('must be less than {{max}}', { max });

  if (code === 'too_small' && origin === 'number')
    return inclusive
      ? t('must be {{min}} or more', { min })
      : t('must be more than {{min}}', { min });

  if (code === 'too_big' && origin === 'string')
    return t('must be {{max}} characters or fewer', { max });

  if (code === 'too_small' && origin === 'string')
    return minimum === 1 ? t('is required') : t('must be at least {{min}} characters', { min });

  return typeof message === 'string' ? t(message) : t('is not valid');
};

interface Reason {
  reason: string;
  params: Issue;
}

const isReason = (value: unknown): value is Reason =>
  isIssue(value) && typeof value.reason === 'string' && isIssue(value.params);

// `status` and `type` hold a code, and `due` an amount of `currency`: the API's `Reason`.
const CODES = new Set(['status', 'type']);

const valueOf = (name: string, value: unknown, params: Issue, depth: number): unknown => {
  if (Array.isArray(value)) {
    return value
      .filter(isReason)
      .map((item) => sayOf(item, depth + 1))
      .join(depth ? ', ' : '; ');
  }

  if (CODES.has(name)) return label(String(value)).toLocaleLowerCase();

  if (name === 'due' && typeof value === 'number' && typeof params.currency === 'string')
    return money(value, params.currency);

  return value;
};

/** A reason the API sent, in the UI's language. A nested list joins with commas. */
export const sayOf = ({ reason, params }: Reason, depth = 0): string =>
  t(
    reason,
    Object.fromEntries(
      Object.entries(params).map(([name, value]) => [name, valueOf(name, value, params, depth)]),
    ),
  );

/** Why the API refused, in the UI's language: its reason, each invalid field, or its message. */
export const reasonsOf = (error: { message: string }) => {
  const data = 'data' in error ? error.data : undefined;

  if (isReason(data)) return [sayOf(data)];

  const issues = isIssue(data) && Array.isArray(data.issues) ? data.issues : [];

  const reasons = issues.filter(isIssue).map((issue) => {
    const field = fieldOf(issue.path);

    return field ? `${field}: ${issueOf(issue)}` : issueOf(issue);
  });

  return reasons.length ? reasons : [t(error.message)];
};

/**
 * What every change does after it lands: refetch what it touched, and show
 * the API's message when it is refused. `onDone` gets what the API returned.
 * A deleted record's own query is `gone`: it isn't refetched, which would answer 404.
 */
export const useAfterChange = <T>(
  keys: QueryKey[],
  onDone?: (saved: T) => void,
  gone?: QueryKey,
) => {
  const queryClient = useQueryClient();

  return {
    onSuccess: (saved: T) => {
      for (const queryKey of keys) {
        void queryClient.invalidateQueries({
          queryKey,
          predicate: (query) => !gone || !matchQuery({ queryKey: gone }, query),
        });
      }

      onDone?.(saved);
    },
    onError: (error: Error) => {
      toast({ variant: 'destructive', title: reasonsOf(error).join('; ') });
    },
  };
};
