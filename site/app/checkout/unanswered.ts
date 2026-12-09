import type { ShouldRevalidateFunctionArgs } from 'react-router';

// A checkout or payment step whose request gets no answer: the visitor's connection dropped, or
// the server didn't answer. React Router would throw, and the error page would replace the
// checkout and all the visitor typed. The step answers `offline` instead, in the page; the
// checkout's idempotency keys make the retry safe.

/** The step's answer, or `offline` when none came back. A redirect (booked, seats given back) goes on. */
export const answerOf = async <T>(serverAction: () => Promise<T>) => {
  try {
    return await serverAction();
  } catch (error) {
    if (error instanceof Response) throw error;

    return { ok: false, problem: 'offline' } as const;
  }
};

const isOffline = (result: unknown) =>
  typeof result === 'object' &&
  result !== null &&
  'problem' in result &&
  result.problem === 'offline';

const isPrepare = (json: ShouldRevalidateFunctionArgs['json']) =>
  typeof json === 'object' &&
  json !== null &&
  !Array.isArray(json) &&
  'intent' in json &&
  json.intent === 'prepare';

/**
 * Whether the page's loaders run again after an action. Not after one that got no answer: asking
 * the server again would fail too and replace the page. Nor after `prepare`, which only keeps a
 * key in the cookie and changes nothing the page shows.
 */
export const revalidates = ({
  actionResult,
  json,
  defaultShouldRevalidate,
}: ShouldRevalidateFunctionArgs) =>
  !isOffline(actionResult) && !isPrepare(json) && defaultShouldRevalidate;
