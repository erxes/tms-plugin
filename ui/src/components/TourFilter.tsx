import { IconMap2 } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { EntityPicker, Filter, useFilterContext } from 'erxes-ui';
import { useQueryState } from 'nuqs';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { orpc } from '~/orpc.ts';
import { FilterChip } from './ReportPeriod.tsx';

const MATCHES = 20;

export const TourFilterItem = () => {
  const { t } = useTranslation('tms');
  const [tourId] = useQueryState('tourId');

  return (
    <Filter.Item value="tourId" keywords={[t('Tour')]} active={Boolean(tourId)}>
      <IconMap2 />
      {t('Tour')}
    </Filter.Item>
  );
};

/** The tours the member searches for, one picked at a time. */
export const TourOptions = () => {
  const { t } = useTranslation('tms');
  const { setOpen } = useFilterContext();
  const [tourId, setTourId] = useQueryState('tourId');
  const [typed, setTyped] = useState('');

  const tours = useQuery(
    orpc.tours.list.queryOptions({
      input: { search: typed.trim() || undefined, limit: MATCHES },
    }),
  );

  return (
    <EntityPicker
      items={tours.data?.items ?? []}
      itemKey={(tour) => ({ id: tour.id, label: `${tour.code} · ${tour.name}` })}
      value={tourId ? [tourId] : []}
      onValueChange={([next]) => {
        void setTourId(next ?? null);
        setOpen(false);
      }}
      loading={tours.isPending}
      error={tours.error}
      onSearchChange={setTyped}
      searchPlaceholder={t('Search')}
    />
  );
};

export const TourChip = ({ id }: { id: string | null }) => {
  const { t } = useTranslation('tms');

  const tour = useQuery({
    ...orpc.tours.get.queryOptions({ input: { id: id ?? '' } }),
    enabled: Boolean(id),
  });

  return (
    <FilterChip
      queryKey="tourId"
      icon={IconMap2}
      name={t('Tour')}
      value={tour.data ? `${tour.data.code} · ${tour.data.name}` : t('Selected tour')}
    />
  );
};
