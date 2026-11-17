import { useInfiniteQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { DataList } from '~/components/DataList.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { DEPARTURE_COLUMNS } from '@/departures/columns.tsx';
import { useAccess } from '~/lib/access.tsx';
import { isoDay } from '~/lib/format.ts';
import { pagesOf, rowsOf } from '~/lib/paging.ts';
import { orpc } from '~/orpc.ts';

const Departures = () => {
  const { t } = useTranslation('tms');

  const departures = useInfiniteQuery(
    orpc.departures.list.infiniteOptions(pagesOf({ from: isoDay(0), to: isoDay(14), limit: 10 })),
  );

  return (
    <DataList
      rows={rowsOf(departures.data)}
      more={departures}
      pending={departures.isPending}
      error={departures.error}
      rowKey={(row) => row.id}
      columns={DEPARTURE_COLUMNS}
      empty={t('No departures in the next two weeks')}
    />
  );
};

export const NextDepartures = () => {
  const { t } = useTranslation('tms');
  const { can, failed, loading } = useAccess();

  if (loading) return null;

  if (failed) return <ErrorText error={failed} />;

  if (!can('tms.tour.view')) {
    return <p className="text-xs text-muted-foreground">{t('You need the tours permission.')}</p>;
  }

  return <Departures />;
};
