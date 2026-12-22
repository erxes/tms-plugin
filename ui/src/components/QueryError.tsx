import type { UseQueryResult, UseInfiniteQueryResult } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { ErrorText } from './Page.tsx';

export const QueryError = ({ query }: { query: UseQueryResult | UseInfiniteQueryResult }) => {
  const { t } = useTranslation('tms');

  if (!query.error) return null;

  return (
    <div className="flex flex-wrap items-center gap-2 p-2">
      <ErrorText error={query.error} />
      <Button
        size="sm"
        variant="outline"
        disabled={query.isFetching}
        onClick={() =>
          void ('isFetchNextPageError' in query && query.isFetchNextPageError
            ? query.fetchNextPage()
            : query.refetch())
        }
      >
        {t('Retry')}
      </Button>
    </div>
  );
};
