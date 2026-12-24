import {
  type Icon,
  IconAlertTriangle,
  IconCalendarEvent,
  IconChevronDown,
  IconCircleCheck,
  IconCircleOff,
  IconHistory,
  IconPencil,
  IconSend,
  IconX,
} from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Button, cn } from 'erxes-ui';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { FormSheet } from '~/components/FormSheet.tsx';
import { RecordLink } from '~/components/Panel.tsx';
import { ErrorText, Section } from '~/components/Page.tsx';
import { CardMenu } from '~/components/RowMenu.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Departure, Inputs } from '~/lib/api.ts';
import { pagesOf } from '~/lib/paging.ts';
import { DEPARTURE, detailPath } from '~/lib/records.ts';
import { CommitmentPayable, usePayableDraft } from '@/payables/CommitmentPayable.tsx';
import { orpc } from '~/orpc.ts';
import { AddCommitment, type CommitmentAction, EditCommitment } from './CommitmentEditor.tsx';
import type { Commitment } from './CommitmentFields.tsx';
import { CommitmentFollowUps } from './CommitmentFollowUps.tsx';
import { CommitmentFacts, CommitmentHistory } from './CommitmentHistory.tsx';

const ACTIONS: Record<CommitmentAction, { label: string; icon: Icon }> = {
  edit: { label: 'Edit', icon: IconPencil },
  request: { label: 'Request service', icon: IconSend },
  confirm: { label: 'Confirm service', icon: IconCircleCheck },
  reject: { label: 'Mark unavailable', icon: IconCircleOff },
  cancel: { label: 'Cancel commitment', icon: IconX },
};

const actionsFor = (row: Commitment): CommitmentAction[] => {
  if (row.departureStatus === 'completed') return [];

  if (row.departureStatus === 'cancelled') return row.status === 'cancelled' ? [] : ['cancel'];

  if (row.status === 'cancelled') return ['edit'];

  if (row.status === 'requested') return ['edit', 'confirm', 'reject', 'cancel'];

  if (row.status === 'reconfirmation_required')
    return ['edit', 'request', 'confirm', 'reject', 'cancel'];

  return ['edit', 'request', 'cancel'];
};

const missingQuantity = (row: Commitment) =>
  row.status === 'confirmed' && row.quantity !== null
    ? Number((row.quantity - (row.confirmedQuantity ?? 0)).toFixed(3))
    : 0;

const Exceptions = ({ row }: { row: Commitment }) => {
  const { t } = useTranslation('tms');

  const notices = [
    row.status === 'reconfirmation_required'
      ? t('Check whether the supplier is still holding the previous service.')
      : null,
    row.overdue ? t('Past confirmation deadline') : null,
    row.outsideDeparture ? t('Service dates no longer fit this departure') : null,
    row.capacityConflict
      ? t('Confirmed quantities exceed the recorded service capacity for part of this window.')
      : null,
    missingQuantity(row) > 0
      ? t('Still needed: {{quantity}}', { quantity: missingQuantity(row) })
      : null,
    row.departureStatus === 'cancelled' &&
    ['requested', 'confirmed', 'reconfirmation_required'].includes(row.status)
      ? t('Departure cancelled. Check the supplier outcome.')
      : null,
  ].filter(Boolean);

  return (
    notices.length > 0 && (
      <ul className="flex flex-col gap-1 text-sm text-warning-text">
        {notices.map((notice) => (
          <li key={notice} className="flex items-start gap-1.5">
            <IconAlertTriangle aria-hidden className="mt-0.5 size-4 flex-none" />
            {/* Its own element, so the notice reads as one text. */}
            <span className="min-w-0">{notice}</span>
          </li>
        ))}
      </ul>
    )
  );
};

const CardHeading = ({ row, departure }: { row: Commitment; departure?: Departure }) => {
  const { t } = useTranslation('tms');

  return (
    <>
      <div className="min-w-0 flex-1">
        <h3 className="text-sm font-medium wrap-anywhere">{row.title}</h3>
        <p className="text-sm text-muted-foreground wrap-anywhere">
          {[
            // The supplier's own page has its name at the top.
            departure && (row.supplierName ?? t('Supplier undecided')),
            row.serviceName,
            row.required ? t('Required') : t('Optional'),
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      </div>
      <StatusBadge status={missingQuantity(row) > 0 ? 'partly_confirmed' : row.status} />
    </>
  );
};

/** One service asked of a supplier: what, when and how much, what is wrong, and what to do next. */
const CommitmentCard = ({
  row,
  departure,
  manage,
}: {
  row: Commitment;
  departure?: Departure;
  manage: boolean;
}) => {
  const { t } = useTranslation('tms');

  // Keep the terms and version the operator originally read, even if a background refetch updates the card.
  const [editor, setEditor] = useState<{ action: CommitmentAction; reviewed: Commitment } | null>(
    null,
  );

  const [history, setHistory] = useState(false);
  const draft = usePayableDraft(row, departure);
  const actions = manage && departure ? actionsFor(row) : [];

  const items = actions.map((action) => ({
    label: t(ACTIONS[action].label),
    icon: ACTIONS[action].icon,
    shown: true,
    run: () => setEditor({ action, reviewed: row }),
    destructive: action === 'cancel',
  }));

  return (
    <li className="flex min-w-0 flex-col gap-3 p-3">
      <header className="flex items-start gap-2">
        <CardMenu
          items={[
            ...items.filter((item) => !item.destructive),
            draft.item,
            ...items.filter((item) => item.destructive),
          ]}
        />
        <CardHeading row={row} departure={departure} />
      </header>
      <CommitmentFacts terms={row} />
      <Exceptions row={row} />
      <CommitmentFollowUps row={row} manage={manage} />
      {departure && <CommitmentPayable row={row} departure={departure} draft={draft} />}
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="-ml-2 self-start"
        aria-expanded={history}
        onClick={() => setHistory(!history)}
      >
        <IconHistory aria-hidden />
        {t('Confirmation history')}
        <IconChevronDown aria-hidden className={cn(history && 'rotate-180')} />
      </Button>
      {history && <CommitmentHistory id={row.id} />}
      {editor && departure && (
        <FormSheet
          title={t(ACTIONS[editor.action].label)}
          description={row.title}
          onClose={() => setEditor(null)}
        >
          <EditCommitment
            departure={departure}
            row={editor.reviewed}
            action={editor.action}
            close={() => setEditor(null)}
          />
        </FormSheet>
      )}
    </li>
  );
};

/** The rows of each departure together, in the order the departures first come. */
const byDeparture = (rows: Commitment[]) => [
  ...Map.groupBy(rows, (row) => row.departureId).values(),
];

const CommitmentList = ({
  filter,
  departure,
  manage,
}: {
  filter: Pick<Inputs['supplierCommitments']['list'], 'departureId' | 'supplierId' | 'id'>;
  departure?: Departure;
  manage: boolean;
}) => {
  const { t } = useTranslation('tms');

  const commitments = useInfiniteQuery(
    orpc.supplierCommitments.list.infiniteOptions(pagesOf({ ...filter, limit: 20 })),
  );

  const rows = commitments.data?.pages.flatMap(({ items }) => items) ?? [];

  return (
    <>
      <ErrorText error={commitments.error} />
      {commitments.isPending && <output className="text-sm">{t('Loading…')}</output>}
      {commitments.isSuccess && rows.length === 0 && (
        <p className="text-sm text-muted-foreground">{t('No supplier commitments yet')}</p>
      )}
      {byDeparture(rows).map((group) => (
        <div key={group[0]?.departureId} className="min-w-0 overflow-hidden rounded-lg border">
          {!departure && group[0] && (
            <div className="flex items-center gap-2 border-b bg-muted/40 px-3 py-2 text-sm">
              <IconCalendarEvent aria-hidden className="size-4 flex-none text-muted-foreground" />
              <RecordLink contentType={DEPARTURE} contentId={group[0].departureId}>
                {group[0].departureCode}
              </RecordLink>
            </div>
          )}
          <ul className="divide-y">
            {group.map((row) => (
              <CommitmentCard key={row.id} row={row} departure={departure} manage={manage} />
            ))}
          </ul>
        </div>
      ))}
      {commitments.hasNextPage && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={commitments.isFetchingNextPage}
          onClick={() => void commitments.fetchNextPage()}
        >
          {t('Load more')}
        </Button>
      )}
    </>
  );
};

export const DepartureCommitments = ({ departure }: { departure: Departure }) => {
  const { t } = useTranslation('tms');
  const { can, readOnly } = useAccess();
  const [adding, setAdding] = useState(false);
  const [params] = useSearchParams();
  const selected = params.get('commitment') ?? undefined;
  const manage = can('tms.operation.manage') && !readOnly;
  const canAdd = manage && !['cancelled', 'completed'].includes(departure.status);

  return (
    <Section
      title={t('Supplier commitments')}
      actions={
        canAdd && (
          <Button type="button" variant="outline" onClick={() => setAdding(true)}>
            {t('Add supplier requirement')}
          </Button>
        )
      }
    >
      {selected && (
        <Link
          className="text-sm underline"
          to={`${detailPath(DEPARTURE)(departure.id)}?tab=readiness`}
        >
          {t('Show all supplier commitments')}
        </Link>
      )}
      {adding && canAdd && (
        <FormSheet title={t('Add supplier requirement')} onClose={() => setAdding(false)}>
          <AddCommitment departure={departure} close={() => setAdding(false)} />
        </FormSheet>
      )}
      <CommitmentList
        departure={departure}
        filter={{ departureId: departure.id, id: selected }}
        manage={manage}
      />
    </Section>
  );
};

export const SupplierCommitments = ({ supplierId }: { supplierId: string }) => {
  const { t } = useTranslation('tms');

  return (
    <Section title={t('Supplier commitments')}>
      <CommitmentList filter={{ supplierId }} manage={false} />
    </Section>
  );
};
