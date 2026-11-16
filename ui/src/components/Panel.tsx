import type { Icon } from '@tabler/icons-react';
import type { UseQueryResult } from '@tanstack/react-query';
import { PanelField, Skeleton, Spinner, useOpenRecord } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { RecordType } from '../lib/records.ts';
import { RowButton } from './Cells.tsx';
import { ErrorText } from './Page.tsx';

/** One read-only row, as core's panel shows a field: icon and label, then the value. */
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

/** The header's title while its record loads, then its name, or why it could not be read. */
export const PanelTitle = <T,>({
  query,
  title,
}: {
  query: UseQueryResult<T>;
  title: (record: T) => string;
}) => {
  if (query.isPending) return <Skeleton className="h-4 w-32" />;

  return <span className="truncate">{query.data ? title(query.data) : query.error?.message}</span>;
};

/** A slot's body once its record loads: a spinner before, the error if it fails. */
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

/** A tab's body: its rows with the panel's padding. */
export const TabBody = ({ children }: { children: ReactNode }) => (
  <div className="flex flex-col gap-4 p-3">{children}</div>
);

/** Another TMS record by its name: a click opens it on top in the panel, and Back returns. */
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
