import { IconBuildingStore, IconCalendarEvent, IconMap2, IconUser } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { Departure, Inputs } from '~/lib/api.ts';
import { day, label } from '~/lib/format.ts';
import { orpc } from '~/orpc.ts';
import { PickerField, type PickerProps, usePickerSearch } from './PickerField.tsx';

// Each picker asks for the first matches of what the member typed.
const MATCHES = 20;

/** A tour that still sells (not archived). */
export const TourPicker = (props: PickerProps) => {
  const { t } = useTranslation('tms');
  const search = usePickerSearch();

  const tours = useQuery({
    ...orpc.tours.list.queryOptions({ input: { search: search.search, limit: MATCHES } }),
    enabled: search.open,
  });

  return (
    <PickerField
      label={t('Tour')}
      icon={IconMap2}
      {...props}
      search={search}
      rows={(tours.data?.items ?? []).filter((tour) => tour.status !== 'archived')}
      nameOf={(tour) => `${tour.code} · ${tour.name}`}
      loading={tours.isPending}
      error={tours.error}
    />
  );
};

type DepartureFilter = Pick<Inputs['departures']['list'], 'tourId' | 'status' | 'from'>;

/** `TB-0412 · 12 Jun`. */
export const departureName = (departure: Departure) =>
  `${departure.code} · ${day(departure.startDate)}`;

/** A departure from `filter`, kept by `keep`, named by `nameOf`. */
export const DeparturePicker = ({
  filter,
  keep = () => true,
  nameOf = departureName,
  none,
  ...props
}: PickerProps & {
  filter: DepartureFilter;
  keep?: (departure: Departure) => boolean;
  nameOf?: (departure: Departure) => string;
  none?: { value: string; label: string };
}) => {
  const { t } = useTranslation('tms');
  const search = usePickerSearch();

  const departures = useQuery({
    ...orpc.departures.list.queryOptions({
      input: { ...filter, search: search.search, limit: MATCHES },
    }),
    enabled: search.open,
  });

  return (
    <PickerField
      label={t('Departure')}
      icon={IconCalendarEvent}
      {...props}
      none={none}
      search={search}
      rows={(departures.data?.items ?? []).filter(keep)}
      nameOf={nameOf}
      loading={departures.isPending}
      error={departures.error}
    />
  );
};

/** An active guide, driver, vehicle or other resource. */
export const ResourcePicker = (props: PickerProps) => {
  const { t } = useTranslation('tms');
  const search = usePickerSearch();

  const resources = useQuery({
    ...orpc.resources.list.queryOptions({
      input: { status: 'active', search: search.search, limit: MATCHES },
    }),
    enabled: search.open,
  });

  return (
    <PickerField
      label={t('Resource')}
      icon={IconUser}
      {...props}
      search={search}
      rows={resources.data?.items ?? []}
      nameOf={(resource) => `${resource.name} (${label(resource.type)})`}
      loading={resources.isPending}
      error={resources.error}
    />
  );
};

/** An approved supplier. */
export const SupplierPicker = (props: PickerProps) => {
  const { t } = useTranslation('tms');
  const search = usePickerSearch();

  const suppliers = useQuery({
    ...orpc.suppliers.list.queryOptions({
      input: { status: 'approved', search: search.search, limit: MATCHES },
    }),
    enabled: search.open,
  });

  return (
    <PickerField
      label={t('Supplier')}
      icon={IconBuildingStore}
      {...props}
      search={search}
      rows={suppliers.data?.items ?? []}
      nameOf={(supplier) => supplier.name}
      loading={suppliers.isPending}
      error={suppliers.error}
    />
  );
};
