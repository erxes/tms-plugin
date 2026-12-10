import { useInfiniteQuery } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { RecordLink } from '~/components/Panel.tsx';
import { ErrorText, Section } from '~/components/Page.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Departure, Inputs } from '~/lib/api.ts';
import { pagesOf } from '~/lib/paging.ts';
import { DEPARTURE, detailPath } from '~/lib/records.ts';
import { CommitmentPayable } from '@/payables/CommitmentPayable.tsx';
import { orpc } from '~/orpc.ts';
import { AddCommitment, type CommitmentAction, EditCommitment } from './CommitmentEditor.tsx';
import type { Commitment } from './CommitmentFields.tsx';
import { CommitmentFollowUps } from './CommitmentFollowUps.tsx';
import { CommitmentFacts, CommitmentHistory } from './CommitmentHistory.tsx';

const ACTIONS: Record<CommitmentAction, string> = {
  edit: 'Edit requirement',
  request: 'Request service',
  confirm: 'Confirm service',
  reject: 'Mark unavailable',
  cancel: 'Cancel commitment',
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
      <ul className="list-inside list-disc space-y-1 text-sm text-warning-text">
        {notices.map((notice) => (
          <li key={notice}>{notice}</li>
        ))}
      </ul>
    )
  );
};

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
  const actions = manage && departure ? actionsFor(row) : [];

  return (
    <li className="flex min-w-0 flex-col gap-2 rounded-lg border p-3">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="font-medium wrap-anywhere">{row.title}</h3>
          <p className="text-sm text-muted-foreground wrap-anywhere">
            {[
              row.supplierName ?? t('Supplier undecided'),
              row.serviceName,
              row.required ? t('Required') : t('Optional'),
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        <StatusBadge status={missingQuantity(row) > 0 ? 'partly_confirmed' : row.status} />
      </header>
      {!departure && (
        <RecordLink contentType={DEPARTURE} contentId={row.departureId}>
          {row.departureCode}
        </RecordLink>
      )}
      <CommitmentFacts terms={row} />
      <Exceptions row={row} />
      <CommitmentFollowUps row={row} manage={manage} />
      {departure && <CommitmentPayable row={row} departure={departure} />}
      {editor && departure ? (
        <EditCommitment
          departure={departure}
          row={editor.reviewed}
          action={editor.action}
          close={() => setEditor(null)}
        />
      ) : (
        <div className="flex flex-wrap gap-2">
          {actions.map((action) => (
            <Button
              key={action}
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setEditor({ action, reviewed: row })}
            >
              {t(ACTIONS[action])}
            </Button>
          ))}
          <Button
            type="button"
            size="sm"
            variant="ghost"
            aria-expanded={history}
            onClick={() => setHistory(!history)}
          >
            {t('Confirmation history')}
          </Button>
        </div>
      )}
      {history && <CommitmentHistory id={row.id} />}
    </li>
  );
};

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
      <ul className="grid gap-3">
        {rows.map((row) => (
          <CommitmentCard key={row.id} row={row} departure={departure} manage={manage} />
        ))}
      </ul>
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
        canAdd &&
        !adding && (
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
      {adding && canAdd && <AddCommitment departure={departure} close={() => setAdding(false)} />}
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
