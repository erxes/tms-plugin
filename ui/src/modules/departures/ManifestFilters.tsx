import { Button, Input, Select } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { Outputs } from '~/lib/api.ts';
import { label } from '~/lib/format.ts';

type Passenger = Outputs['operations']['manifest']['passengers'][number];

const ATTENDANCE = [
  'expected',
  'checked_in',
  'no_show',
] as const satisfies readonly Passenger['attendance'][];

export interface ManifestFilter {
  search: string;
  attendance: string;
}

export const allPassengers: ManifestFilter = { search: '', attendance: 'all' };

export const matchesPassenger = (row: Passenger, filter: ManifestFilter) => {
  if (filter.attendance !== 'all' && row.attendance !== filter.attendance) return false;

  const text = `${row.firstName} ${row.lastName} ${row.bookingNumber}`.toLowerCase();

  return filter.search
    .trim()
    .toLowerCase()
    .split(/\s+/u)
    .every((word) => text.includes(word));
};

export const ManifestFilters = ({
  value,
  change,
}: {
  value: ManifestFilter;
  change: (next: ManifestFilter) => void;
}) => {
  const { t } = useTranslation('tms');

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Input
        type="search"
        className="w-full sm:w-64"
        aria-label={t('Search passengers')}
        placeholder={t('Name or booking number')}
        value={value.search}
        onChange={(event) => change({ ...value, search: event.target.value })}
      />
      <Select
        value={value.attendance}
        onValueChange={(attendance) => change({ ...value, attendance: attendance ?? 'all' })}
      >
        <Select.Trigger aria-label={t('Attendance')}>
          <Select.Value>
            {value.attendance === 'all' ? t('All attendance statuses') : label(value.attendance)}
          </Select.Value>
        </Select.Trigger>
        <Select.Content>
          <Select.Item value="all">{t('All attendance statuses')}</Select.Item>
          {ATTENDANCE.map((state) => (
            <Select.Item key={state} value={state}>
              {label(state)}
            </Select.Item>
          ))}
        </Select.Content>
      </Select>
      {(value.search || value.attendance !== 'all') && (
        <Button size="sm" variant="ghost" onClick={() => change(allPassengers)}>
          {t('Reset filters')}
        </Button>
      )}
    </div>
  );
};
