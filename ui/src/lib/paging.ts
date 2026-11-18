/**
 * Infinite-query options for a list API that pages by `cursor` and answers `nextCursor`: pass
 * them to its `infiniteOptions`, with the rest of its input.
 */
export const pagesOf = <I extends object>(input: I) => ({
  input: (cursor: string | undefined) => ({ ...input, cursor }),
  initialPageParam: undefined,
  getNextPageParam: (page: { nextCursor: string | null }) => page.nextCursor ?? undefined,
});

/** Every row an infinite list query has loaded so far. */
export const rowsOf = <T>(data: { pages: { items: T[] }[] } | undefined) =>
  data?.pages.flatMap((page) => page.items) ?? [];
