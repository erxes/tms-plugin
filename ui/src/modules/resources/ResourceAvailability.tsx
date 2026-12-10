import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Button, type TRecordSlotProps } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loaded, RecordLink, TabBody } from '~/components/Panel.tsx';
import { ErrorText, Section } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import { scheduledTime } from '~/lib/format.ts';
import { pagesOf, rowsOf } from '~/lib/paging.ts';
import { DEPARTURE } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import {
  type AvailabilityAction,
  AvailabilityActionForm,
  AvailabilityEditor,
} from './AvailabilityEditor.tsx';
import {
  AvailabilityBadge,
  type Unavailability,
  useAvailabilityLabels,
} from './AvailabilityLabels.tsx';

const Conflicts = ({ id }: { id: string }) => {
  const { t } = useTranslation('tms');
  const query = useQuery(orpc.resourceUnavailability.conflicts.queryOptions({ input: { id } }));

  return (
    <Loaded query={query}>
      {({ items, hasMore }) => (
        <div className="space-y-2 text-sm">
          {items.length ? (
            <ul aria-label={t('Conflicting assignments')} className="space-y-1">
              {items.map((row) => (
                <li key={row.id} className="flex flex-wrap items-center gap-x-2">
                  <RecordLink contentType={DEPARTURE} contentId={row.departureId}>
                    {row.departureCode}
                  </RecordLink>
                  <span>
                    {scheduledTime(row.startsLocal)} – {scheduledTime(row.endsLocal)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p>{t('No conflicting assignments')}</p>
          )}
          {hasMore && <p>{t('Resolve these assignments to see the remaining conflicts.')}</p>}
        </div>
      )}
    </Loaded>
  );
};

type Action = 'edit' | AvailabilityAction;

const PeriodActions = ({ row, open }: { row: Unavailability; open: (action: Action) => void }) => {
  const { t } = useTranslation('tms');

  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={() => open('edit')}>
        {t('Edit period')}
      </Button>
      {row.status === 'pending_resolution' && (
        <Button type="button" variant="outline" size="sm" onClick={() => open('activate')}>
          {t('Activate unavailability')}
        </Button>
      )}
      <Button type="button" variant="outline" size="sm" onClick={() => open('cancel')}>
        {t('Cancel period')}
      </Button>
      <Button type="button" variant="outline" size="sm" onClick={() => open('resolve')}>
        {t('Resolve period')}
      </Button>
    </>
  );
};

const Period = ({
  row,
  timezone,
  manage,
}: {
  row: Unavailability;
  timezone: string;
  manage: boolean;
}) => {
  const { t } = useTranslation('tms');
  const { kinds } = useAvailabilityLabels();
  const [inspecting, inspect] = useState(false);
  const [editing, setEditing] = useState<{ action: Action; version: Unavailability } | null>(null);
  const done = () => setEditing(null);
  const open = row.status !== 'cancelled' && row.status !== 'resolved';

  return (
    <li className="flex min-w-0 flex-col gap-2 rounded-md border p-3">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-medium">{kinds[row.kind]}</h3>
        <AvailabilityBadge status={row.status} />
      </header>
      <p className="text-sm">
        {scheduledTime(row.startsLocal)} – {scheduledTime(row.endsLocal)}
      </p>
      {row.description && (
        <p className="text-sm whitespace-pre-wrap wrap-anywhere">{row.description}</p>
      )}
      {editing ? (
        editing.action === 'edit' ? (
          <AvailabilityEditor
            resourceId={row.resourceId}
            timezone={timezone}
            row={editing.version}
            done={done}
          />
        ) : (
          <AvailabilityActionForm row={editing.version} action={editing.action} done={done} />
        )
      ) : (
        <div className="flex flex-wrap gap-2">
          {open && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              aria-expanded={inspecting}
              onClick={() => inspect(!inspecting)}
            >
              {t('Inspect conflicts')}
            </Button>
          )}
          {manage && open && (
            <PeriodActions row={row} open={(action) => setEditing({ action, version: row })} />
          )}
        </div>
      )}
      {open && inspecting && <Conflicts id={row.id} />}
    </li>
  );
};

export const ResourceAvailability = ({ contentId }: TRecordSlotProps) => {
  const { t } = useTranslation('tms');
  const { can, readOnly } = useAccess();
  const manage = can('tms.resource.manage') && !readOnly;
  const [adding, setAdding] = useState(false);

  const query = useInfiniteQuery(
    orpc.resourceUnavailability.list.infiniteOptions(pagesOf({ resourceId: contentId, limit: 20 })),
  );

  const zone = query.data?.pages[0]?.timezone;
  const rows = rowsOf(query.data);

  return (
    <TabBody>
      <Section
        title={t('Unavailability')}
        actions={
          zone &&
          manage &&
          !adding && (
            <Button type="button" variant="outline" onClick={() => setAdding(true)}>
              {t('Add unavailability')}
            </Button>
          )
        }
      >
        <ErrorText error={query.error} />
        {query.isPending && <output className="text-sm">{t('Loading…')}</output>}
        {zone && (
          <p className="text-sm text-muted-foreground">
            {t('Times are shown in {{timezone}}. See Activity for changes.', { timezone: zone })}
          </p>
        )}
        {adding && manage && zone && (
          <AvailabilityEditor
            resourceId={contentId}
            timezone={zone}
            done={() => setAdding(false)}
          />
        )}
        {query.isSuccess && rows.length === 0 && (
          <p className="text-sm">{t('No unavailability recorded')}</p>
        )}
        {zone && (
          <ul className="grid gap-2">
            {rows.map((row) => (
              <Period key={row.id} row={row} timezone={zone} manage={manage} />
            ))}
          </ul>
        )}
        {query.hasNextPage && (
          <Button
            type="button"
            variant="outline"
            disabled={query.isFetchingNextPage}
            onClick={() => void query.fetchNextPage()}
          >
            {t('Load more')}
          </Button>
        )}
      </Section>
    </TabBody>
  );
};
