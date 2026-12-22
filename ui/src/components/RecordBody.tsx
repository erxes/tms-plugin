import {
  createContext,
  useCallback,
  type ComponentType,
  type ReactNode,
  Suspense,
  use,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { type TRecordSlotProps, Spinner } from 'erxes-ui';

type Body = { target: HTMLDivElement; content: ReactNode };

const MountBody = createContext<((body: Body | null) => void) | null>(null);

/** AppLayout swaps the desktop and mobile trees. Keep the live form above that swap
 * so a resize or device rotation preserves typed values, uploads and expanded sections. */
export const RecordBodyHost = ({ children }: { children: ReactNode }) => {
  const [container] = useState(() => {
    const node = document.createElement('div');
    node.className = 'flex min-h-0 flex-col overflow-auto';

    return node;
  });

  const [body, setBody] = useState<Body | null>(null);

  const mount = useCallback(
    (next: Body | null) => {
      if (next) next.target.append(container);
      else container.remove();
      setBody(next);
    },
    [container],
  );

  return (
    <MountBody value={mount}>
      {children}
      {body &&
        createPortal(
          <Suspense fallback={<Spinner area="lg" />}>{body.content}</Suspense>,
          container,
        )}
    </MountBody>
  );
};

export const RecordBody = ({
  Detail,
  contentId,
  contentType,
}: TRecordSlotProps & { Detail: ComponentType<TRecordSlotProps> }) => {
  const mount = use(MountBody);

  const attach = useCallback(
    (target: HTMLDivElement | null) => {
      if (!target || !mount) return;
      mount({
        target,
        content: (
          <Detail key={contentType + contentId} contentType={contentType} contentId={contentId} />
        ),
      });

      return () => mount(null);
    },
    [Detail, contentId, contentType, mount],
  );

  return <div className="flex min-h-0 flex-col" ref={attach} />;
};
