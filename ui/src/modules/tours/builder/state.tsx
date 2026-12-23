import { type ComponentProps, createContext, type ReactNode, use, useMemo, useState } from 'react';
import { SaveForm } from '~/components/SaveForm.tsx';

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

/** Cancel resets the entire step, including pickers and lists with their own state. */
export const TrackedForm = (props: Omit<ComponentProps<typeof SaveForm>, 'onCancel'>) => {
  const { touch, discard } = useBuilder();
  const [round, setRound] = useState(0);

  const cancel = () => {
    setRound((old) => old + 1);
    discard();
  };

  return (
    <div className="contents" onInput={touch} onChange={touch}>
      <SaveForm key={round} {...props} onCancel={cancel} />
    </div>
  );
};
