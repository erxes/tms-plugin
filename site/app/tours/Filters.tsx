import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Form, Link, useSubmit } from 'react-router';
import type { Filters } from '../catalogue.server.ts';
import { Button } from '../ui/button.tsx';
import { Field, Select } from '../ui/form.tsx';

export interface FilterOptions {
  destinations: { value: string; label: string; count: number }[];
  categories: { value: string; label: string; count: number }[];
  markets: { value: 'inbound' | 'outbound' | 'domestic'; count: number }[];
  months: { value: string; label: string; count: number }[];
  lengths: ('short' | 'medium' | 'long')[];
}

export const MARKET_NAMES = {
  inbound: 'Inbound',
  outbound: 'Outbound',
  domestic: 'Domestic',
} as const;

export const LENGTH_NAMES = {
  short: 'Up to 3 days',
  medium: '4 to 7 days',
  long: '8 days or more',
} as const;

/** One filter's choices; none shows when the catalogue has no value for it. */
const Choice = ({
  label,
  name,
  any,
  value,
  options,
}: {
  label: string;
  name: string;
  any: string;
  value: string | undefined;
  options: { value: string; label: string }[];
}) =>
  options.length ? (
    <Field label={label}>
      {(ids) => (
        <Select {...ids} name={name} defaultValue={value ?? ''}>
          <option value="">{any}</option>
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </Select>
      )}
    </Field>
  ) : null;

/** The filters the catalogue has values for, each as its own choice. */
const FilterChoices = ({ filters, options }: { filters: Filters; options: FilterOptions }) => {
  const { t } = useTranslation();

  return (
    <>
      <Choice
        label={t('Destination')}
        name="destination"
        any={t('Any destination')}
        value={filters.destination}
        options={options.destinations.map((option) => ({
          value: option.value,
          label: `${option.label} (${option.count})`,
        }))}
      />
      <Choice
        label={t('Tour type')}
        name="category"
        any={t('Any type')}
        value={filters.category}
        options={options.categories.map((option) => ({
          value: option.value,
          label: `${option.label} (${option.count})`,
        }))}
      />
      {options.markets.length > 1 && (
        <Choice
          label={t('Travel')}
          name="market"
          any={t('All tours')}
          value={filters.market}
          options={options.markets.map((option) => ({
            value: option.value,
            label: `${t(MARKET_NAMES[option.value])} (${option.count})`,
          }))}
        />
      )}
      <Choice
        label={t('Travel month')}
        name="month"
        any={t('Any month')}
        value={filters.month}
        options={options.months.map((option) => ({ value: option.value, label: option.label }))}
      />
      {options.lengths.length > 1 && (
        <Choice
          label={t('Length')}
          name="length"
          any={t('Any length')}
          value={filters.length}
          options={options.lengths.map((length) => ({
            value: length,
            label: t(LENGTH_NAMES[length]),
          }))}
        />
      )}
    </>
  );
};

/**
 * The catalogue's filters as one GET form, so the choice lives in the address: shared, kept when
 * going back, and working without JavaScript. Only filters the catalogue has values for show.
 */
export const FilterForm = ({
  action,
  filters,
  options,
  live = false,
  onApplied,
}: {
  action: string;
  filters: Filters;
  options: FilterOptions;
  /** Apply each change at once (the sidebar); otherwise when the visitor asks (the drawer). */
  live?: boolean;
  onApplied?: () => void;
}) => {
  const { t } = useTranslation();
  const submit = useSubmit();

  return (
    <Form
      method="get"
      action={action}
      onChange={
        live
          ? (event) => {
              void submit(event.currentTarget);
            }
          : undefined
      }
      onSubmit={onApplied}
      className="flex flex-col gap-5"
    >
      {filters.search && <input type="hidden" name="search" value={filters.search} />}
      <FilterChoices filters={filters} options={options} />
      <label className="flex cursor-pointer items-center gap-3 text-sm">
        <input
          type="checkbox"
          name="available"
          value="true"
          defaultChecked={filters.available === 'true'}
          className="size-5 rounded accent-brand"
        />
        {t('Only tours with seats on sale')}
      </label>
      <Button type="submit" variant="primary" className="w-full">
        {t('Show tours')}
      </Button>
    </Form>
  );
};

/** The filters in force, each with a link that drops it, and one that drops them all. */
export const ActiveFilters = ({
  chips,
  clear,
}: {
  chips: { label: string; to: string }[];
  clear: string;
}) => {
  const { t } = useTranslation();

  if (!chips.length) return null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="sr-only">{t('Filters in use')}:</span>
      {chips.map((chip) => (
        <Link
          key={chip.label}
          to={chip.to}
          className="inline-flex items-center gap-1.5 rounded-full border border-line-strong bg-raised py-1.5 pr-2.5 pl-3.5 text-sm hover:bg-sunken"
        >
          {chip.label}
          <X aria-hidden className="size-3.5" />
          <span className="sr-only">{t('Remove this filter')}</span>
        </Link>
      ))}
      <Link to={clear} className="px-2 text-sm font-semibold text-brand-ink hover:underline">
        {t('Clear all')}
      </Link>
    </div>
  );
};
