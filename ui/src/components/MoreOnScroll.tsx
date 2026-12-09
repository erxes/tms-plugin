import { RecordList } from 'erxes-ui';
import type { ReactNode } from 'react';

/** An infinite query's next page, which `MoreOnScroll` loads. */
export interface More {
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  fetchNextPage: () => Promise<unknown>;
}

/**
 * Placeholder rows under a list: scrolled into view, they load the next page, as core's tables
 * do. `children` replaces the default list skeleton.
 */
export const MoreOnScroll = ({ more, children }: { more: More; children?: ReactNode }) => {
  if (!more.hasNextPage) return null;

  const watch = (node: HTMLDivElement | null) => {
    if (!node) return;

    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting) && !more.isFetchingNextPage) {
        void more.fetchNextPage();
      }
    });

    observer.observe(node);

    return () => observer.disconnect();
  };

  return <div ref={watch}>{children ?? <RecordList.Skeleton />}</div>;
};
