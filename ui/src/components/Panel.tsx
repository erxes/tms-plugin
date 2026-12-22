import { memberQueries } from '@erxes/core-contract/client';
import { type Icon, IconUserCircle } from '@tabler/icons-react';
import type { UseQueryResult } from '@tanstack/react-query';
import { MemberLink, PanelField, Skeleton, Spinner } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { reasonsOf } from '~/lib/mutate.ts';
import { useRecordNavigation } from '~/lib/recordNavigation.ts';
import type { RecordType } from '~/lib/records.ts';
import { RowButton } from './Cells.tsx';
import { ErrorText } from './Page.tsx';
import { StatusBadge } from './StatusBadge.tsx';

export const Field = ({
  label,
  icon,
  children,
}: {
  label: string;
  icon: Icon;
  children: ReactNode;
}) => {
  const { t } = useTranslation('tms');

  return (
    <PanelField label={t(label)} icon={icon} cell={false}>
      <span className="flex min-h-7 min-w-0 flex-wrap items-center gap-1.5 px-2 text-xs whitespace-pre-wrap">
        {children === null || children === undefined || children === false || children === '' ? (
          <span className="text-muted-foreground">—</span>
        ) : (
          children
        )}
      </span>
    </PanelField>
  );
};

export const MemberRow = ({ label, memberId }: { label: string; memberId: string | null }) => (
  <Field label={label} icon={IconUserCircle}>
    {memberId && <MemberLink memberId={memberId} members={memberQueries} />}
  </Field>
);

/** A record panel's title, with the record's status beside it as PMS's panels show it. */
export const PanelTitle = <T,>({
  query,
  title,
  status,
}: {
  query: UseQueryResult<T>;
  title: (record: T) => string;
  status?: (record: T) => string;
}) => {
  if (query.isPending) return <Skeleton className="h-4 w-32" />;

  return (
    <span className="flex min-w-0 items-center gap-2">
      <span className="truncate">
        {query.data ? title(query.data) : query.error && reasonsOf(query.error).join('; ')}
      </span>
      {query.data && status && <StatusBadge status={status(query.data)} />}
    </span>
  );
};

export const Loaded = <T,>({
  query,
  children,
}: {
  query: UseQueryResult<T>;
  children: (record: T) => ReactNode;
}) => {
  if (query.isPending) return <Spinner area="lg" />;

  if (query.isError) {
    return (
      <div className="p-3">
        <ErrorText error={query.error} />
      </div>
    );
  }

  return children(query.data);
};

export const TabBody = ({ children }: { children: ReactNode }) => (
  <div className="flex flex-col gap-4 p-3">{children}</div>
);

export const RecordLink = ({
  contentType,
  contentId,
  children,
}: {
  contentType: RecordType;
  contentId: string;
  children: string;
}) => {
  const { openRecord } = useRecordNavigation();

  return <RowButton onClick={() => openRecord(contentType, contentId)}>{children}</RowButton>;
};
