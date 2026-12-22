import { IconAlertTriangle, IconCircleCheck, IconMap2 } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Command, EntityPicker, Filter, useFilterContext } from 'erxes-ui';
import { parseAsString, parseAsStringLiteral, useQueryState, useQueryStates } from 'nuqs';
import { useState } from 'react';
import { useChannel } from '@/channels/useChannel.ts';
import { useTranslation } from 'react-i18next';
import { FilterChip, ReportPeriodFilter, useReportPeriod } from '~/components/ReportPeriod.tsx';
import type { Inputs } from '~/lib/api.ts';
import { label } from '~/lib/format.ts';
import { PLUGIN, orpc } from '~/orpc.ts';

type Filters = Omit<Inputs['operations']['dashboard'], 'limit' | 'cursor'>;

const STATUSES = ['draft', 'open', 'closed', 'in_progress', 'completed', 'cancelled'] as const;
export const RISKS = ['ready', 'at_risk', 'blocked'] as const;
const FILTER = `${PLUGIN}_operations`;
const MATCHES = 20;

export type Risk = (typeof RISKS)[number];

/** Names a readiness level; `Blocked` has its own key, as plain `Blocked` names a resource state. */
export const useRiskLabel = () => {
  const { t } = useTranslation('tms');

  return (risk: Risk) => (risk === 'blocked' ? t('Blocked readiness', 'Blocked') : label(risk));
};

const PARAMS = {
  tourId: parseAsString,
  status: parseAsStringLiteral(STATUSES),
  risk: parseAsStringLiteral(RISKS),
};

/** The dates, tour, status and readiness the list shows, from the address. */
export const useDashboardFilters = () => {
  // The server's own default is the next 30 days in the organisation's time zone.
  const period = useReportPeriod(0, 29);
  const [channel] = useChannel();
  const [saved, setSaved] = useQueryStates(PARAMS);

  const filters: Filters = {
    ...(period.custom ? period.range : {}),
    channelId: channel ?? undefined,
    tourId: saved.tourId ?? undefined,
    status: saved.status ?? undefined,
    risk: saved.risk ?? undefined,
  };

  return { period, filters, setRisk: (risk: Risk | null) => void setSaved({ risk }) };
};

/** The tours the member searches for, one picked at a time. */
const TourOptions = () => {
  const { t } = useTranslation('tms');
  const { setOpen } = useFilterContext();
  const [tourId, setTourId] = useQueryState('tourId', PARAMS.tourId);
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

/** A fixed list of values for one filter; picking one applies it and closes the menu. */
const ValueOptions = <V extends string>({
  values,
  name,
  pick,
}: {
  values: readonly V[];
  name: (value: V) => string;
  pick: (value: V) => void;
}) => (
  <Command>
    <Command.List>
      {values.map((value) => (
        <Filter.CommandItem key={value} value={name(value)} onSelect={() => pick(value)}>
          {name(value)}
        </Filter.CommandItem>
      ))}
    </Command.List>
  </Command>
);

const TourChip = ({ id }: { id: string | null }) => {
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

/** The tour, status and readiness picked, each a chip that reopens its list. */
const Chips = () => {
  const { t } = useTranslation('tms');
  const riskLabel = useRiskLabel();
  const [saved] = useQueryStates(PARAMS);

  return (
    <>
      <TourChip id={saved.tourId} />
      <FilterChip
        queryKey="status"
        icon={IconCircleCheck}
        name={t('Departure status')}
        value={saved.status ? label(saved.status) : ''}
      />
      <FilterChip
        queryKey="risk"
        icon={IconAlertTriangle}
        name={t('Operational risk')}
        value={saved.risk ? riskLabel(saved.risk) : ''}
      />
    </>
  );
};

const Items = () => {
  const { t } = useTranslation('tms');

  return (
    <>
      <Filter.Item value="tourId">
        <IconMap2 />
        {t('Tour')}
      </Filter.Item>
      <Filter.Item value="status">
        <IconCircleCheck />
        {t('Departure status')}
      </Filter.Item>
      <Filter.Item value="risk">
        <IconAlertTriangle />
        {t('Operational risk')}
      </Filter.Item>
    </>
  );
};

/** Core's filter bar: the period, then the tour, status and readiness picked, each its own chip. */
export const DashboardFilters = ({ period }: { period: ReturnType<typeof useReportPeriod> }) => {
  const riskLabel = useRiskLabel();
  const [saved, setSaved] = useQueryStates(PARAMS);
  const filtered = period.custom || Object.values(saved).some((value) => value !== null);

  return (
    <ReportPeriodFilter
      id={FILTER}
      period={period}
      presets={[7, 30, 90]}
      filtered={filtered}
      chips={<Chips />}
      items={<Items />}
      views={
        <>
          <Filter.View filterKey="tourId">
            <TourOptions />
          </Filter.View>
          <Filter.View filterKey="status">
            <ValueOptions
              values={STATUSES}
              name={label}
              pick={(status) => void setSaved({ status })}
            />
          </Filter.View>
          <Filter.View filterKey="risk">
            <ValueOptions
              values={RISKS}
              name={riskLabel}
              pick={(risk) => void setSaved({ risk })}
            />
          </Filter.View>
        </>
      }
    />
  );
};
