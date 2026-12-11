import { IconAlertTriangle, IconCalendar, IconCircleCheck, IconX } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Button, DatePicker, oneOf, PanelFormRow, toIsoDay } from 'erxes-ui';
import { parseAsString, parseAsStringLiteral, useQueryStates } from 'nuqs';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { TourPicker } from '~/components/RecordPickers.tsx';
import type { Inputs } from '~/lib/api.ts';
import { day, label } from '~/lib/format.ts';
import { orpc } from '~/orpc.ts';

type Filters = Omit<Inputs['operations']['dashboard'], 'limit' | 'cursor'>;

const STATUSES = ['draft', 'open', 'closed', 'in_progress', 'completed', 'cancelled'] as const;
export const RISKS = ['ready', 'at_risk', 'blocked'] as const;
const CONTROL = 'h-7 w-full min-w-0 rounded-md border bg-background px-2 text-sm';

export type Risk = (typeof RISKS)[number];

/** Names a readiness level; `Blocked` has its own key, as plain `Blocked` names a resource state. */
export const useRiskLabel = () => {
  const { t } = useTranslation('tms');

  return (risk: Risk) => (risk === 'blocked' ? t('Blocked readiness', 'Blocked') : label(risk));
};

export const useDashboardFilters = () => {
  const [saved, setSaved] = useQueryStates({
    from: parseAsString,
    to: parseAsString,
    tourId: parseAsString,
    status: parseAsStringLiteral(STATUSES),
    risk: parseAsStringLiteral(RISKS),
  });

  const filters: Filters = {
    from: saved.from ?? undefined,
    to: saved.to ?? undefined,
    tourId: saved.tourId ?? undefined,
    status: saved.status ?? undefined,
    risk: saved.risk ?? undefined,
  };

  const setFilters = (next: Filters) =>
    setSaved({
      from: next.from ?? null,
      to: next.to ?? null,
      tourId: next.tourId ?? null,
      status: next.status ?? null,
      risk: next.risk ?? null,
    });

  return { filters, setFilters };
};

const FilterTour = ({
  id,
  onChange,
}: {
  id: string | undefined;
  onChange: (tourId: string | undefined) => void;
}) => {
  const { t } = useTranslation('tms');

  const { data } = useQuery({
    ...orpc.tours.get.queryOptions({ input: { id: id ?? '' } }),
    enabled: Boolean(id),
  });

  const name = data ? `${data.code} · ${data.name}` : t('Selected tour');

  return (
    <TourPicker
      key={id ? name : ''}
      name="tourId"
      defaultValue={id ? { id, name } : null}
      none={{ value: '', label: t('All tours') }}
      includeArchived
      onChange={(picked) => onChange(picked?.id || undefined)}
    />
  );
};

const dayOf = (value: string) => new Date(`${value}T00:00:00`);

/** The status, risk, tour and dates the list shows; each change applies at once. */
export const DashboardFilters = ({
  active,
  dates,
  change,
}: {
  active: Filters;
  dates: { from: string; to: string } | undefined;
  change: (next: Filters) => void;
}) => {
  const { t } = useTranslation('tms');
  const riskLabel = useRiskLabel();
  const ids = { dates: useId(), status: useId(), risk: useId() };
  const set = (patch: Partial<Filters>) => change({ ...active, ...patch });
  const filtered = Object.values(active).some((value) => value !== undefined);

  return (
    <section
      aria-label={t('Departure filters')}
      className="grid min-w-0 gap-x-6 gap-y-1 rounded-lg border bg-background px-3 py-2 md:grid-cols-2"
    >
      <PanelFormRow label={t('Dates')} icon={IconCalendar} htmlFor={ids.dates}>
        <DatePicker
          id={ids.dates}
          mode="range"
          variant="field"
          placeholder={dates ? `${day(dates.from)} – ${day(dates.to)}` : t('Pick dates')}
          clearLabel={t('Clear')}
          value={{
            from: active.from ? dayOf(active.from) : undefined,
            to: active.to ? dayOf(active.to) : undefined,
          }}
          onChange={(picked) => {
            if (picked instanceof Date || Array.isArray(picked)) return;

            if (!picked?.from) set({ from: undefined, to: undefined });
            else if (picked.to) set({ from: toIsoDay(picked.from), to: toIsoDay(picked.to) });
          }}
        />
      </PanelFormRow>
      <FilterTour id={active.tourId} onChange={(tourId) => set({ tourId })} />
      <PanelFormRow label={t('Departure status')} icon={IconCircleCheck} htmlFor={ids.status}>
        <select
          id={ids.status}
          className={CONTROL}
          value={active.status ?? ''}
          onChange={(event) => set({ status: oneOf(STATUSES, event.target.value) ?? undefined })}
        >
          <option value="">{t('Active departures')}</option>
          {STATUSES.map((status) => (
            <option key={status} value={status}>
              {label(status)}
            </option>
          ))}
        </select>
      </PanelFormRow>
      <PanelFormRow label={t('Operational risk')} icon={IconAlertTriangle} htmlFor={ids.risk}>
        <select
          id={ids.risk}
          className={CONTROL}
          value={active.risk ?? ''}
          onChange={(event) => set({ risk: oneOf(RISKS, event.target.value) ?? undefined })}
        >
          <option value="">{t('All readiness levels')}</option>
          {RISKS.map((risk) => (
            <option key={risk} value={risk}>
              {riskLabel(risk)}
            </option>
          ))}
        </select>
      </PanelFormRow>
      {filtered && (
        <div className="flex justify-end md:col-span-2">
          <Button type="button" variant="ghost" size="sm" onClick={() => change({})}>
            <IconX />
            {t('Clear filters')}
          </Button>
        </div>
      )}
    </section>
  );
};
