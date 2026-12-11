import { orpc } from '@erxes/core-contract/client';
import { IconBookmark, IconChevronDown, IconUsers } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { cn, listFilterQuery, Sidebar } from 'erxes-ui';
import { createSerializer, parseAsString, useQueryState } from 'nuqs';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router-dom';
import { CHANNEL_PARAM } from '@/channels/useChannel.ts';
import type { RecordType } from '~/lib/records.ts';

const viewHref = createSerializer({
  ...listFilterQuery,
  view: parseAsString,
  [CHANNEL_PARAM]: parseAsString,
});

/** Sidebar links use the same saved-view query and URL as the list's tabs. */
export const SavedViewLinks = ({
  recordType,
  path,
  channel,
}: {
  recordType: RecordType;
  path: string;
  channel: string | null;
}) => {
  const { t } = useTranslation('tms');
  const { pathname } = useLocation();
  const [viewId] = useQueryState('view');
  const [folded, setFolded] = useState(true);

  const { data } = useQuery(
    orpc.views.list.queryOptions({ input: { recordType }, staleTime: 30_000 }),
  );

  const views = data?.data ?? [];

  if (!views.length) return null;

  const activeId = pathname === path ? viewId : null;
  const shown = folded ? views.filter((view) => view.id === activeId) : views;
  const toggleLabel = folded ? t('Show saved views') : t('Hide saved views');

  return (
    <>
      <Sidebar.MenuAction
        aria-expanded={!folded}
        aria-label={toggleLabel}
        title={toggleLabel}
        onClick={() => setFolded(!folded)}
      >
        <IconChevronDown
          className={cn('text-muted-foreground transition-transform', folded && '-rotate-90')}
        />
      </Sidebar.MenuAction>
      {shown.length > 0 && (
        <Sidebar.Sub>
          {shown.map((view) => {
            const active = view.id === activeId;

            const to = viewHref(path, {
              view: view.id,
              advanced: view.filter?.rules.length ? view.filter : null,
              searchValue: view.search || null,
              [CHANNEL_PARAM]: channel,
            });

            return (
              <Sidebar.SubItem key={view.id}>
                <Sidebar.SubButton
                  size="sm"
                  isActive={active}
                  aria-current={active ? 'page' : undefined}
                  render={
                    <Link to={to} title={view.shared ? t('Shared with the team') : t('Only you')} />
                  }
                >
                  {view.shared ? <IconUsers /> : <IconBookmark />}
                  <span className="truncate">{view.name}</span>
                </Sidebar.SubButton>
              </Sidebar.SubItem>
            );
          })}
        </Sidebar.Sub>
      )}
    </>
  );
};
