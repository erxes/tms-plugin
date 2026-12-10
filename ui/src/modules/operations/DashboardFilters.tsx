import { useQuery } from '@tanstack/react-query';
import { Button, Input, oneOf } from 'erxes-ui';
import { parseAsString, parseAsStringLiteral, useQueryStates } from 'nuqs';
import { useTranslation } from 'react-i18next';
import { TourPicker } from '~/components/RecordPickers.tsx';
import type { Inputs } from '~/lib/api.ts';
import { optional } from '~/lib/form.ts';
import { day, label } from '~/lib/format.ts';
import { orpc } from '~/orpc.ts';

type Filters = Omit<Inputs['operations']['dashboard'], 'limit' | 'cursor'>;

const STATUSES = ['draft', 'open', 'closed', 'in_progress', 'completed', 'cancelled'] as const;
const RISKS = ['ready', 'at_risk', 'blocked'] as const;
const CONTROL = 'h-8 w-full min-w-0 rounded-md border bg-background px-2 text-sm';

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

const FilterTour = ({ id }: { id: string | undefined }) => {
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
    />
  );
};

const selectedFilters = (form: HTMLFormElement): Filters => {
  const values = new FormData(form);

  return {
    from: optional(values, 'from') ?? undefined,
    to: optional(values, 'to') ?? undefined,
    tourId: optional(values, 'tourId') ?? undefined,
    status: oneOf(STATUSES, optional(values, 'status')) ?? undefined,
    risk: oneOf(RISKS, optional(values, 'risk')) ?? undefined,
  };
};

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

  return (
    <form
      aria-label={t('Departure filters')}
      className="grid min-w-0 items-start gap-3 rounded-lg border p-3 sm:grid-cols-2 xl:grid-cols-4"
      onSubmit={(event) => {
        event.preventDefault();

        change(selectedFilters(event.currentTarget));
      }}
    >
      <div className="flex min-w-0 flex-col gap-1">
        <label className="flex min-w-0 flex-col gap-1 text-sm">
          {t('From date')}
          <Input
            type="date"
            name="from"
            variant="bordered"
            className="min-w-0"
            defaultValue={active.from}
          />
        </label>
        <label className="flex min-w-0 flex-col gap-1 text-sm">
          {t('Through date')}
          <Input
            type="date"
            name="to"
            variant="bordered"
            className="min-w-0"
            defaultValue={active.to}
          />
        </label>
      </div>
      <div className="flex min-w-0 flex-col gap-1">
        <label className="flex min-w-0 flex-col gap-1 text-sm">
          {t('Departure status')}
          <select name="status" className={CONTROL} defaultValue={active.status ?? ''}>
            <option value="">{t('Active departures')}</option>
            {STATUSES.map((status) => (
              <option key={status} value={status}>
                {label(status)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex min-w-0 flex-col gap-1 text-sm">
          {t('Operational risk')}
          <select name="risk" className={CONTROL} defaultValue={active.risk ?? ''}>
            <option value="">{t('All readiness levels')}</option>
            {RISKS.map((risk) => (
              <option key={risk} value={risk}>
                {risk === 'blocked' ? t('Blocked readiness', 'Blocked') : label(risk)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <FilterTour id={active.tourId} />
      <div className="flex flex-col gap-2">
        <Button type="submit" variant="outline" className="self-start">
          {t('Apply filters')}
        </Button>
        {dates && (
          <p className="text-xs text-muted-foreground">
            {day(dates.from)} – {day(dates.to)}
          </p>
        )}
      </div>
    </form>
  );
};
