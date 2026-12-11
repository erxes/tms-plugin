import { IconCalendar, IconFilter2 } from '@tabler/icons-react';
import {
  Button,
  Command,
  DatePicker,
  Filter,
  PageSubHeader,
  Popover,
  toIsoDay,
  useFilterContext,
} from 'erxes-ui';
import { createParser, parseAsIsoDate, useQueryState } from 'nuqs';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { day, isoDay } from '~/lib/format.ts';

export interface ReportRange {
  from: string;
  to: string;
}

const PERIOD = 'period';

const periodParser = createParser<ReportRange>({
  parse: (value) => {
    const [from, to, extra] = value.split('..');

    return extra === undefined &&
      from?.length === 10 &&
      to?.length === 10 &&
      from <= to &&
      parseAsIsoDate.parse(from) &&
      parseAsIsoDate.parse(to)
      ? { from, to }
      : null;
  },
  serialize: ({ from, to }) => `${from}..${to}`,
  eq: (a, b) => a.from === b.from && a.to === b.to,
});

export const useReportPeriod = (fromDays: number, toDays: number) => {
  const [chosen, setChosen] = useQueryState(PERIOD, periodParser);

  return {
    range: chosen ?? { from: isoDay(fromDays), to: isoDay(toDays) },
    custom: chosen !== null,
    select: (range: ReportRange) => void setChosen(range),
  };
};

type Period = ReturnType<typeof useReportPeriod>;

const PeriodChip = ({ range, custom }: Period) => {
  const { t } = useTranslation('tms');
  const { setOpen, setView } = useFilterContext();
  const label = t('Report period');
  const dates = range.from === range.to ? day(range.from) : `${day(range.from)} – ${day(range.to)}`;

  const edit = () => {
    setView(PERIOD);
    setOpen(true);
  };

  if (!custom) {
    return (
      <Button
        size="sm"
        variant="ghost"
        className="h-7 min-w-0"
        aria-label={`${label}: ${dates}`}
        onClick={edit}
      >
        <IconCalendar />
        <span className="truncate">{dates}</span>
      </Button>
    );
  }

  return (
    <Filter.BarItem queryKey={PERIOD} className="min-w-0">
      <Filter.BarName className="hidden shrink-0 sm:flex">
        <IconCalendar />
        {label}
      </Filter.BarName>
      <Filter.BarButton className="min-w-0" aria-label={`${label}: ${dates}`} onClick={edit}>
        <span className="truncate">{dates}</span>
      </Filter.BarButton>
    </Filter.BarItem>
  );
};

const PeriodCalendar = ({ range, select }: Period) => {
  const { t } = useTranslation('tms');
  const { resetFilterState } = useFilterContext();

  const [draft, setDraft] = useState<{ from: Date; to?: Date }>(() => ({
    from: new Date(`${range.from}T00:00:00`),
    to: new Date(`${range.to}T00:00:00`),
  }));

  return (
    <DatePicker
      inline
      mode="range"
      aria-label={t('Report period')}
      clearable={false}
      value={draft}
      defaultMonth={draft.from}
      onChange={(picked) => {
        if (!picked || picked instanceof Date || Array.isArray(picked) || !picked.from) return;

        setDraft({ from: picked.from, to: picked.to });

        if (picked.to) {
          select({ from: toIsoDay(picked.from), to: toIsoDay(picked.to) });
          resetFilterState();
        }
      }}
    />
  );
};

const PeriodOptions = ({
  presets,
  select,
}: {
  presets?: readonly number[];
  select: Period['select'];
}) => {
  const { t } = useTranslation('tms');

  return (
    <Command>
      <Command.Input placeholder={t('Add filter…')} focusOnMount />
      <Command.List>
        <Filter.Item value={PERIOD} keywords={[t('Report period')]}>
          <IconCalendar />
          {t('Report period')}
        </Filter.Item>
        {presets && (
          <Command.Group heading={t('Quick period')}>
            {presets.map((days) => {
              const label = t('Next {{count}} days', { count: days });

              return (
                <Filter.CommandItem
                  key={days}
                  value={label}
                  onSelect={() => select({ from: isoDay(), to: isoDay(days) })}
                >
                  {label}
                </Filter.CommandItem>
              );
            })}
          </Command.Group>
        )}
      </Command.List>
    </Command>
  );
};

/** The page filter opens the period picker, and a selected range stays in the address. */
export const ReportPeriodFilter = ({
  id,
  period,
  presets,
}: {
  id: string;
  period: Period;
  presets?: readonly number[];
}) => {
  const { t } = useTranslation('tms');

  return (
    <PageSubHeader className="items-center justify-between">
      <Filter id={id}>
        <PeriodChip {...period} />
        <Filter.Popover scope={id}>
          <Popover.Trigger
            render={
              <Button
                size="icon"
                variant={period.custom ? 'secondary' : 'ghost'}
                tone={period.custom ? 'default' : 'muted'}
                className="size-7 shrink-0"
                aria-label={t('Filter')}
              />
            }
          >
            <IconFilter2 />
          </Popover.Trigger>
          <Popover.Content
            variant="flush"
            align="end"
            className="w-72"
            aria-label={t('Add filter…')}
          >
            <Filter.View>
              <PeriodOptions presets={presets} select={period.select} />
            </Filter.View>
            <Filter.View filterKey={PERIOD}>
              <PeriodCalendar {...period} />
            </Filter.View>
          </Popover.Content>
        </Filter.Popover>
      </Filter>
    </PageSubHeader>
  );
};
