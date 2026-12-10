import { memberQueries } from '@erxes/core-contract/client';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Button, MemberLink } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { ErrorText } from '~/components/Page.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { dateTime, day, label, money } from '~/lib/format.ts';
import type { Outputs } from '~/lib/api.ts';
import { orpc } from '~/orpc.ts';
import { fileUrl } from '@/tours/pictures/upload.tsx';
import type { Commitment } from './CommitmentFields.tsx';

type HistoryItem = Outputs['supplierCommitments']['history']['items'][number];

type Terms = HistoryItem['terms'] | Commitment;

export const CommitmentFacts = ({ terms }: { terms: Terms }) => {
  const { t } = useTranslation('tms');
  const start = [day(terms.startDate), terms.startTime].filter(Boolean).join(' ');
  const end = [day(terms.endDate), terms.endTime].filter(Boolean).join(' ');

  const serviceDates =
    !terms.startTime && terms.startDate === terms.endDate ? start : `${start} – ${end}`;

  return (
    <dl className="grid min-w-0 grid-cols-2 gap-x-3 gap-y-1 text-sm wrap-anywhere">
      <dt className="text-muted-foreground">{t('Service dates')}</dt>
      <dd>{serviceDates}</dd>
      <dt className="text-muted-foreground">{t('Required quantity')}</dt>
      <dd>
        {terms.quantity === null
          ? t('Quantity needed')
          : `${terms.quantity} · ${label(terms.unit)}`}
      </dd>
      {terms.confirmedQuantity !== null && (
        <>
          <dt className="text-muted-foreground">{t('Confirmed quantity')}</dt>
          <dd>{terms.confirmedQuantity}</dd>
        </>
      )}
      {terms.confirmBy && (
        <>
          <dt className="text-muted-foreground">{t('Confirm by')}</dt>
          <dd>{day(terms.confirmBy)}</dd>
        </>
      )}
      {terms.cancelBy && (
        <>
          <dt className="text-muted-foreground">{t('Cancel by')}</dt>
          <dd>{day(terms.cancelBy)}</dd>
        </>
      )}
      {terms.reference && (
        <>
          <dt className="text-muted-foreground">{t('Supplier reference')}</dt>
          <dd>{terms.reference}</dd>
        </>
      )}
      {terms.agreedAmount !== null && terms.agreedCurrency && (
        <>
          <dt className="text-muted-foreground">{t('Agreed total')}</dt>
          <dd>{money(terms.agreedAmount, terms.agreedCurrency)}</dd>
        </>
      )}
      {terms.notes && (
        <>
          <dt className="text-muted-foreground">{t('Staff notes')}</dt>
          <dd className="whitespace-pre-wrap">{terms.notes}</dd>
        </>
      )}
      {terms.evidenceFileId && (
        <>
          <dt className="text-muted-foreground">{t('Confirmation attachment')}</dt>
          <dd>
            <a className="underline" href={`${fileUrl(terms.evidenceFileId)}?download=1`}>
              {t('Download attachment')}
            </a>
          </dd>
        </>
      )}
    </dl>
  );
};

const ACTIONS: Record<HistoryItem['action'], string> = {
  plan: 'Requirement planned',
  edit: 'Terms edited',
  request: 'Request recorded',
  confirm: 'Confirmation recorded',
  reject: 'Supplier refusal recorded',
  cancel: 'Supplier cancellation recorded',
};

const TermHistory = ({ item }: { item: HistoryItem }) => {
  const { t } = useTranslation('tms');

  return (
    <li className="grid min-w-0 gap-2 rounded-md border p-2">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
        <strong>{t(ACTIONS[item.action])}</strong>
        <StatusBadge status={item.terms.status} />
        <time>{dateTime(item.createdAt)}</time>
        <MemberLink memberId={item.actorUserId} members={memberQueries} />
      </div>
      <p className="text-sm font-medium wrap-anywhere">
        {[item.terms.title, item.terms.supplierName, item.terms.serviceName]
          .filter(Boolean)
          .join(' · ')}
      </p>
      {item.reason && <p className="text-sm wrap-anywhere">{item.reason}</p>}
      <CommitmentFacts terms={item.terms} />
    </li>
  );
};

export const CommitmentHistory = ({ id }: { id: string }) => {
  const { t } = useTranslation('tms');

  const history = useInfiniteQuery(
    orpc.supplierCommitments.history.infiniteOptions({
      input: (beforeVersion: number | undefined) => ({ id, beforeVersion, limit: 10 }),
      initialPageParam: undefined,
      getNextPageParam: ({ nextVersion }) => nextVersion ?? undefined,
    }),
  );

  return (
    <div className="space-y-2">
      <ErrorText error={history.error} />
      <ol className="grid gap-2">
        {history.data?.pages
          .flatMap(({ items }) => items)
          .map((item) => (
            <TermHistory key={item.id} item={item} />
          ))}
      </ol>
      {history.isPending && <output className="text-sm">{t('Loading…')}</output>}
      {history.hasNextPage && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={history.isFetchingNextPage}
          onClick={() => void history.fetchNextPage()}
        >
          {t('Load more')}
        </Button>
      )}
    </div>
  );
};
