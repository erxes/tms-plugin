import type { InfiniteData, UseInfiniteQueryResult } from '@tanstack/react-query';
import { RecordList } from 'erxes-ui';

/** Placeholder rows under a list: scrolled into view, they load the query's next page. */
export const MoreOnScroll = <T,>({ query }: { query: UseInfiniteQueryResult<InfiniteData<T>> }) => {
  if (!query.hasNextPage) return null;

  const watch = (node: HTMLDivElement | null) => {
    if (!node) return;

    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting) && !query.isFetchingNextPage) {
        void query.fetchNextPage();
      }
    });

    observer.observe(node);

    return () => observer.disconnect();
  };

  return (
    <div ref={watch}>
      <RecordList.Skeleton />
    </div>
  );
};
