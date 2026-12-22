import {
  IconBuildingStore,
  IconCalendarEvent,
  IconMap2,
  IconMessageQuestion,
} from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { Departure, Inputs } from '~/lib/api.ts';
import { day } from '~/lib/format.ts';
import { orpc } from '~/orpc.ts';
import { PickerField, type PickerProps, usePickerSearch } from './PickerField.tsx';

// Each picker asks for the first matches of what the member typed.
const MATCHES = 20;

/** A tour that still sells (not archived). */
export const TourPicker = ({
  includeArchived = false,
  ...props
}: PickerProps & { includeArchived?: boolean }) => {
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
      rows={(tours.data?.items ?? []).filter(
        (tour) => includeArchived || tour.status !== 'archived',
      )}
      nameOf={(tour) => `${tour.code} · ${tour.name}`}
      loading={tours.isPending}
      error={tours.error}
    />
  );
};

type DepartureFilter = Pick<
  Inputs['departures']['list'],
  'tourId' | 'status' | 'from' | 'channelId'
>;

/** `TB-0412 · 12 Jun`. */
export const departureName = (departure: Departure) =>
  `${departure.code} · ${day(departure.startDate)}`;

/** A departure from `filter`, kept by `keep`, named by `nameOf`. */
export const DeparturePicker = ({
  filter,
  keep = () => true,
  nameOf = departureName,
  ...props
}: PickerProps & {
  filter: DepartureFilter;
  keep?: (departure: Departure) => boolean;
  nameOf?: (departure: Departure) => string;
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
      search={search}
      rows={(departures.data?.items ?? []).filter(keep)}
      nameOf={nameOf}
      loading={departures.isPending}
      error={departures.error}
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

/** An enquiry still being worked on: not lost and not booked. */
export const EnquiryPicker = (props: PickerProps) => {
  const { t } = useTranslation('tms');
  const search = usePickerSearch();

  const enquiries = useQuery({
    ...orpc.enquiries.list.queryOptions({ input: { search: search.search, limit: MATCHES } }),
    enabled: search.open,
  });

  return (
    <PickerField
      label={t('Enquiry')}
      icon={IconMessageQuestion}
      {...props}
      search={search}
      rows={(enquiries.data?.items ?? []).filter(
        (enquiry) => !['lost', 'booked'].includes(enquiry.status),
      )}
      nameOf={(enquiry) => [`E-${enquiry.number}`, enquiry.contactName].filter(Boolean).join(' · ')}
      loading={enquiries.isPending}
      error={enquiries.error}
    />
  );
};
