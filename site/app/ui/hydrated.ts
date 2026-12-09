import { useSyncExternalStore } from 'react';

const never = () => () => undefined;

/** False on the server and while the page hydrates; true once the browser runs the page. */
export const useHydrated = () =>
  useSyncExternalStore(
    never,
    () => true,
    () => false,
  );
