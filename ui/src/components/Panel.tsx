import { memberQueries } from '@erxes/core-contract/client';
import { type Icon, IconUserCircle } from '@tabler/icons-react';
import type { UseQueryResult } from '@tanstack/react-query';
import { MemberLink, PanelField, Skeleton, Spinner, useOpenRecord } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { reasonsOf } from '~/lib/mutate.ts';
import type { RecordType } from '~/lib/records.ts';
import { RowButton } from './Cells.tsx';
import { ErrorText } from './Page.tsx';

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
        {children}
      </span>
    </PanelField>
  );
};

export const MemberRow = ({ label, memberId }: { label: string; memberId: string | null }) => (
  <Field label={label} icon={IconUserCircle}>
    {memberId && <MemberLink memberId={memberId} members={memberQueries} />}
  </Field>
);

export const PanelTitle = <T,>({
  query,
  title,
}: {
  query: UseQueryResult<T>;
  title: (record: T) => string;
}) => {
  if (query.isPending) return <Skeleton className="h-4 w-32" />;

  return (
    <span className="truncate">
      {query.data ? title(query.data) : query.error && reasonsOf(query.error).join('; ')}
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
  const { open } = useOpenRecord();

  return <RowButton onClick={() => open({ contentType, contentId })}>{children}</RowButton>;
};
