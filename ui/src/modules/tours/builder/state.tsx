import {
  type ComponentProps,
  createContext,
  type ReactNode,
  use,
  useMemo,
  useRef,
  useState,
} from 'react';
import { SaveForm } from '~/components/SaveForm.tsx';
import { StackedForm } from '~/components/StackedRow.tsx';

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
  /** What to do once the save under way is done; an edit or a discard forgets it. */
  afterSave: (next: () => void) => void;
}

const State = createContext<Builder | null>(null);

export const BuilderState = ({ children }: { children: ReactNode }) => {
  const [dirty, setDirty] = useState(false);
  const [savedAt, setSavedAt] = useState<Date | null>(null);

  const next = useRef<(() => void) | null>(null);

  const value = useMemo(
    () => ({
      dirty,
      savedAt,
      touch: () => {
        next.current = null;
        setDirty(true);
      },
      saved: () => {
        setDirty(false);
        setSavedAt(new Date());
        next.current?.();
        next.current = null;
      },
      discard: () => {
        next.current = null;
        setDirty(false);
      },
      afterSave: (then: () => void) => {
        next.current = then;
      },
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

/** A step's form, its fields in two columns. Cancel resets the entire step, including pickers and lists with their own state. */
export const TrackedForm = (props: Omit<ComponentProps<typeof SaveForm>, 'onCancel'>) => {
  const { touch, discard } = useBuilder();
  const [round, setRound] = useState(0);

  const cancel = () => {
    setRound((old) => old + 1);
    discard();
  };

  return (
    <div className="contents" onInput={touch} onChange={touch}>
      <StackedForm value>
        <SaveForm key={round} {...props} onCancel={cancel} />
      </StackedForm>
    </div>
  );
};
