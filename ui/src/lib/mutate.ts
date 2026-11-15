import { type QueryKey, useQueryClient } from '@tanstack/react-query';
import { toast } from 'erxes-ui';

type Issue = Record<string, unknown>;

const isIssue = (value: unknown): value is Issue => typeof value === 'object' && value !== null;

const fieldOf = (path: unknown) => {
  const words = (Array.isArray(path) ? path : [])
    .map((part: unknown) =>
      typeof part === 'number'
        ? `#${part + 1}`
        : String(part)
            .replaceAll(/([a-z0-9])([A-Z])/g, '$1 $2')
            .replaceAll('_', ' ')
            .toLowerCase(),
    )
    .join(' ');

  return `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
};

const reasonOf = ({ code, origin, minimum, maximum, inclusive, message }: Issue) => {
  const max = String(maximum);
  const min = String(minimum);

  if (code === 'too_big' && origin === 'number')
    return inclusive ? `must be ${max} or less` : `must be less than ${max}`;

  if (code === 'too_small' && origin === 'number')
    return inclusive ? `must be ${min} or more` : `must be more than ${min}`;

  if (code === 'too_big' && origin === 'string') return `must be ${max} characters or fewer`;

  if (code === 'too_small' && origin === 'string')
    return minimum === 1 ? 'is required' : `must be at least ${min} characters`;

  return typeof message === 'string' ? message : 'is not valid';
};

/** The API's message, or one line per field when it refused the input: `Hold minutes: must be 1 or more`. */
export const reasonsOf = (error: { message: string }) => {
  const data = 'data' in error ? error.data : undefined;
  const issues = isIssue(data) && Array.isArray(data.issues) ? data.issues : [];

  const reasons = issues.filter(isIssue).map((issue) => {
    const field = fieldOf(issue.path);

    return field ? `${field}: ${reasonOf(issue)}` : reasonOf(issue);
  });

  return reasons.length ? reasons : [error.message];
};

/**
 * What every change does after it lands: refetch what it touched, and show
 * the API's message when it is refused.
 */
export const useAfterChange = (keys: QueryKey[], onDone?: () => void) => {
  const queryClient = useQueryClient();

  return {
    onSuccess: () => {
      for (const queryKey of keys) void queryClient.invalidateQueries({ queryKey });
      onDone?.();
    },
    onError: (error: Error) => {
      toast({ variant: 'destructive', title: reasonsOf(error).join('; ') });
    },
  };
};
