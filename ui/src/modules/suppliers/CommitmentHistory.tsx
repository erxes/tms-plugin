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

const datesOf = (terms: Terms) => {
  const start = [day(terms.startDate), terms.startTime].filter(Boolean).join(' ');
  const end = [day(terms.endDate), terms.endTime].filter(Boolean).join(' ');

  return !terms.startTime && terms.startDate === terms.endDate ? start : `${start} – ${end}`;
};

/** What was asked of the supplier and what they agreed to, each under its name. */
export const CommitmentFacts = ({ terms }: { terms: Terms }) => {
  const { t } = useTranslation('tms');

  const facts: [string, string | false | null | undefined][] = [
    [
      t('Required quantity'),
      terms.quantity === null ? t('Quantity needed') : `${terms.quantity} · ${label(terms.unit)}`,
    ],
    [t('Confirmed quantity'), terms.confirmedQuantity?.toString()],
    [t('Confirm by'), terms.confirmBy && day(terms.confirmBy)],
    [t('Cancel by'), terms.cancelBy && day(terms.cancelBy)],
    [t('Supplier reference'), terms.reference],
    [
      t('Agreed total'),
      terms.agreedAmount !== null &&
        terms.agreedCurrency &&
        money(terms.agreedAmount, terms.agreedCurrency),
    ],
  ];

  return (
    <div className="@container">
      <dl className="grid min-w-0 grid-cols-2 gap-x-4 gap-y-2 text-sm wrap-anywhere @md:grid-cols-3">
        <div className="col-span-full @md:col-span-1">
          <dt className="text-xs text-muted-foreground">{t('Service dates')}</dt>
          <dd>{datesOf(terms)}</dd>
        </div>
        {facts.map(
          ([name, value]) =>
            value && (
              <div key={name}>
                <dt className="text-xs text-muted-foreground">{name}</dt>
                <dd>{value}</dd>
              </div>
            ),
        )}
        {terms.evidenceFileId && (
          <div>
            <dt className="text-xs text-muted-foreground">{t('Confirmation attachment')}</dt>
            <dd>
              <a className="underline" href={`${fileUrl(terms.evidenceFileId)}?download=1`}>
                {t('Download attachment')}
              </a>
            </dd>
          </div>
        )}
        {terms.notes && (
          <div className="col-span-full">
            <dt className="text-xs text-muted-foreground">{t('Staff notes')}</dt>
            <dd className="whitespace-pre-wrap">{terms.notes}</dd>
          </div>
        )}
      </dl>
    </div>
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
    <li className="grid min-w-0 gap-2">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
        <strong className="font-medium">{t(ACTIONS[item.action])}</strong>
        <StatusBadge status={item.terms.status} />
        <time className="text-muted-foreground">{dateTime(item.createdAt)}</time>
        <MemberLink memberId={item.actorUserId} members={memberQueries} />
      </div>
      <p className="text-sm text-muted-foreground wrap-anywhere">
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
      <ol className="grid gap-4 border-l pl-3">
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
