import { ChevronDown } from 'lucide-react';
import type { ReactNode } from 'react';

/** An item that opens and closes on the browser's own <details>: it works without JavaScript. */
export const AccordionItem = ({
  summary,
  children,
  open = false,
}: {
  summary: ReactNode;
  children: ReactNode;
  open?: boolean;
}) => (
  <details open={open} className="group border-b border-line last:border-b-0">
    <summary className="flex cursor-pointer items-center gap-4 py-4 select-none">
      <span className="min-w-0 flex-1">{summary}</span>
      <ChevronDown
        aria-hidden
        className="size-5 shrink-0 text-muted transition group-open:rotate-180"
      />
    </summary>
    <div className="pb-5">{children}</div>
  </details>
);
