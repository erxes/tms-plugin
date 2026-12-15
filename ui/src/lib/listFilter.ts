import { jsonOf, useListFilterParams } from 'erxes-ui';
import { z } from 'zod';

/** A rule or a group of core's condition group, read only for the paths it filters on. */
interface Condition {
  path?: string;
  rules?: Condition[];
}

const CONDITION: z.ZodType<Condition> = z.lazy(() =>
  z.object({ path: z.string().optional(), rules: z.array(CONDITION).optional() }),
);

const FILTER = jsonOf(CONDITION);

const pathsOf = ({ path, rules = [] }: Condition): string[] => [
  ...(path ? [path] : []),
  ...rules.flatMap(pathsOf),
];

/**
 * The list's filter and search from the URL. A filter on a path the list lacks is another list's,
 * read while the page hands over to that list: it is left out, so the list API never sees it.
 */
export const useListFilter = (fields: readonly { path: string }[]) => {
  const { filter, search } = useListFilterParams();
  const parsed = filter ? FILTER.safeParse(filter) : undefined;

  const own =
    parsed?.success && pathsOf(parsed.data).every((path) => fields.some((f) => f.path === path));

  return { filter: own ? filter : undefined, search };
};
