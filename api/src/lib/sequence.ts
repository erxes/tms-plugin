/**
 * Runs `run` on each item, each after the previous one finished. One
 * transaction has one connection, so writes per item (events, audit entries)
 * go one at a time anyway; `no-await-in-loop` is on, so the loops that are
 * sequential on purpose all go through here.
 */
export const inOrder = <T>(items: Iterable<T>, run: (item: T, index: number) => Promise<unknown>) =>
  Array.from(items).reduce<Promise<void>>(async (previous, item, index) => {
    await previous;
    await run(item, index);
  }, Promise.resolve());
