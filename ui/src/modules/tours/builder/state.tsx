import { createContext, type ReactNode, use, useMemo, useState } from 'react';

interface Builder {
  /** A step has changes not saved yet. */
  dirty: boolean;
  /** When the last save finished. */
  savedAt: Date | null;
  touch: () => void;
  /** Saved: nothing waits any more. */
  saved: () => void;
  /** Dropped without saving. */
  discard: () => void;
}

const State = createContext<Builder | null>(null);

export const BuilderState = ({ children }: { children: ReactNode }) => {
  const [dirty, setDirty] = useState(false);
  const [savedAt, setSavedAt] = useState<Date | null>(null);

  const value = useMemo(
    () => ({
      dirty,
      savedAt,
      touch: () => setDirty(true),
      saved: () => {
        setDirty(false);
        setSavedAt(new Date());
      },
      discard: () => setDirty(false),
    }),
    [dirty, savedAt],
  );

  return <State value={value}>{children}</State>;
};

export const useBuilder = () => {
  const builder = use(State);

  if (!builder) throw new Error('useBuilder needs a BuilderState');

  return builder;
};

/**
 * Marks the step changed as the member types or picks: input and change events bubble here
 * from every field, a picker's hidden input included. Cancel resets the form, and the step.
 */
export const Tracked = ({ children }: { children: ReactNode }) => {
  const { touch, discard } = useBuilder();

  return (
    <div className="contents" onInput={touch} onChange={touch} onReset={discard}>
      {children}
    </div>
  );
};
