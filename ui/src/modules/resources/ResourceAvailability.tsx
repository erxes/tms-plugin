import { IconCalendarOff, IconCircleCheck, IconPencil, IconX } from '@tabler/icons-react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Button, type TRecordSlotProps } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FormSheet } from '~/components/FormSheet.tsx';
import { Loaded, RecordLink, TabBody } from '~/components/Panel.tsx';
import { CardMenu } from '~/components/RowMenu.tsx';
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

const PeriodMenu = ({ row, open }: { row: Unavailability; open: (action: Action) => void }) => {
  const { t } = useTranslation('tms');

  return (
    <CardMenu
      items={[
        { label: t('Edit'), icon: IconPencil, shown: true, run: () => open('edit') },
        {
          label: t('Activate unavailability'),
          icon: IconCalendarOff,
          shown: row.status === 'pending_resolution',
          run: () => open('activate'),
        },
        {
          label: t('Resolve period'),
          icon: IconCircleCheck,
          shown: true,
          run: () => open('resolve'),
        },
        {
          label: t('Cancel period'),
          icon: IconX,
          shown: true,
          run: () => open('cancel'),
          destructive: true,
        },
      ]}
    />
  );
};

interface Editing {
  action: Action;
  version: Unavailability;
}

const EditPeriod = ({
  action,
  version,
  timezone,
  done,
}: Editing & { timezone: string; done: () => void }) => {
  const { t } = useTranslation('tms');
  const { kinds } = useAvailabilityLabels();

  const titles = {
    edit: t('Edit'),
    activate: t('Activate unavailability'),
    resolve: t('Resolve period'),
    cancel: t('Cancel period'),
  };

  return (
    <FormSheet title={titles[action]} description={kinds[version.kind]} onClose={done}>
      {action === 'edit' ? (
        <AvailabilityEditor
          resourceId={version.resourceId}
          timezone={timezone}
          row={version}
          done={done}
        />
      ) : (
        <AvailabilityActionForm row={version} action={action} done={done} />
      )}
    </FormSheet>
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
  const [editing, setEditing] = useState<Editing | null>(null);
  const done = () => setEditing(null);
  const open = row.status !== 'cancelled' && row.status !== 'resolved';

  return (
    <li className="flex min-w-0 flex-col gap-2 rounded-md border p-3">
      <header className="flex items-center gap-2">
        {manage && open && (
          <PeriodMenu row={row} open={(action) => setEditing({ action, version: row })} />
        )}
        <h3 className="min-w-0 flex-1 text-sm font-medium">{kinds[row.kind]}</h3>
        <AvailabilityBadge status={row.status} />
      </header>
      <p className="text-sm">
        {scheduledTime(row.startsLocal)} – {scheduledTime(row.endsLocal)}
      </p>
      {row.description && (
        <p className="text-sm whitespace-pre-wrap wrap-anywhere">{row.description}</p>
      )}
      {open && (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="-ml-2 self-start"
          aria-expanded={inspecting}
          onClick={() => inspect(!inspecting)}
        >
          {t('Inspect conflicts')}
        </Button>
      )}
      {open && inspecting && <Conflicts id={row.id} />}
      {editing && <EditPeriod {...editing} timezone={timezone} done={done} />}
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
          manage && (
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
          <FormSheet title={t('Add unavailability')} onClose={() => setAdding(false)}>
            <AvailabilityEditor
              resourceId={contentId}
              timezone={zone}
              done={() => setAdding(false)}
            />
          </FormSheet>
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
