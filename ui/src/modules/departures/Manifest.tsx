import { useMutation, useQuery } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ContactName } from '~/components/ContactName.tsx';
import { type Column, DataList } from '~/components/DataList.tsx';
import { ExportCsv } from '~/components/ExportCsv.tsx';
import { RecordLink } from '~/components/Panel.tsx';
import { BOOKING } from '~/lib/records.ts';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Departure, Outputs } from '~/lib/api.ts';
import { label } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';

import { AddonSummary } from './AddonSummary.tsx';
import { allPassengers, ManifestFilters, matchesPassenger } from './ManifestFilters.tsx';

type Row = Outputs['operations']['manifest']['passengers'][number];

const CheckIn = ({ row }: { row: Row }) => {
  const { t } = useTranslation('tms');

  const mark = useMutation(
    orpc.operations.attendance.mutationOptions(
      useAfterChange([orpc.operations.key(), orpc.bookings.key()]),
    ),
  );

  const passenger = [row.firstName, row.lastName, row.bookingNumber].filter(Boolean).join(' ');

  const set = (attendance: 'expected' | 'checked_in' | 'no_show') =>
    mark.mutate({ passengerIds: [row.id], attendance });

  return (
    <div className="flex gap-1">
      {row.attendance !== 'checked_in' && (
        <Button
          size="sm"
          variant="outline"
          disabled={mark.isPending}
          aria-label={`${t('Check in')} · ${passenger}`}
          onClick={() => set('checked_in')}
        >
          {t('Check in')}
        </Button>
      )}
      {row.attendance === 'expected' ? (
        <Button
          size="sm"
          variant="ghost"
          disabled={mark.isPending}
          aria-label={`${t('No show')} · ${passenger}`}
          onClick={() => set('no_show')}
        >
          {t('No show')}
        </Button>
      ) : (
        <Button
          size="sm"
          variant="ghost"
          disabled={mark.isPending}
          aria-label={`${t('Undo')} · ${passenger}`}
          onClick={() => set('expected')}
        >
          {t('Undo')}
        </Button>
      )}
    </div>
  );
};

const details = (row: Row) =>
  [
    row.personalHidden ? '•••' : row.documentType && `${row.documentType} ${row.documentNumber}`,
    row.nationality,
    row.phone,
  ]
    .filter(Boolean)
    .join(' · ');

const needs = (row: Row) =>
  [row.dietaryRequirements, row.specialRequirements].filter(Boolean).join(' · ');

/** `Camel ride, Horse ride × 2`: the add-ons the passenger takes. */
const addonsOf = (row: Row) =>
  row.addons
    .map((addon) => (addon.quantity > 1 ? `${addon.name} × ${addon.quantity}` : addon.name))
    .join(', ');

const COLUMNS: Column<Row>[] = [
  {
    header: 'Passenger',
    cell: (row) => (
      <ContactName
        kind="customer"
        id={row.customerId}
        name={`${row.firstName} ${row.lastName}`.trim()}
      />
    ),
  },
  { header: 'Type', cell: (row) => label(row.passengerType) },
  {
    header: 'Booking',
    cell: (row) => (
      <RecordLink contentType={BOOKING} contentId={row.bookingId}>
        {row.bookingNumber}
      </RecordLink>
    ),
  },
  { header: 'Document and phone', cell: details },
  { header: 'Needs', cell: needs },
  { header: 'Add-ons', cell: addonsOf },
  { header: 'Attendance', cell: (row) => <StatusBadge status={row.attendance} /> },
];

const HEADER = [
  'Last name',
  'First name',
  'Type',
  'Booking',
  'Nationality',
  'Document',
  'Phone',
  'Email',
  'Dietary needs',
  'Special needs',
  'Add-ons',
  'Attendance',
];

const exported = (row: Row) => [
  row.lastName,
  row.firstName,
  row.passengerType,
  row.bookingNumber,
  row.nationality,
  row.personalHidden ? '' : [row.documentType, row.documentNumber].filter(Boolean).join(' '),
  row.phone,
  row.email,
  row.dietaryRequirements,
  row.specialRequirements,
  addonsOf(row),
  row.attendance,
];

const ACTION: Column<Row> = { header: 'Check-in', cell: (row) => <CheckIn row={row} /> };

/** Passengers of confirmed bookings, for the guide: who came, what they need. */
export const Manifest = ({ departure }: { departure: Departure }) => {
  const { t } = useTranslation('tms');
  const { can, needs: needsPlan, readOnly } = useAccess();
  const [filter, setFilter] = useState(allPassengers);

  const manifest = useQuery(
    orpc.operations.manifest.queryOptions({ input: { departureId: departure.id } }),
  );

  const rows = manifest.data?.passengers ?? [];
  const visible = rows.filter((row) => matchesPassenger(row, filter));
  const filtered = Boolean(filter.search.trim() || filter.attendance !== 'all');
  const checkedIn = rows.filter((row) => row.attendance === 'checked_in').length;

  const checking = !readOnly && can('tms.operation.manage') && departure.status === 'in_progress';

  return (
    <div className="flex flex-col gap-3">
      {manifest.data && <ManifestFilters value={filter} change={setFilter} />}
      {manifest.data && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">
            {t('{{checkedIn}} of {{total}} checked in', { checkedIn, total: rows.length })}
          </p>
          <ExportCsv
            name={`manifest-${departure.code}${filtered ? '-filtered' : ''}`}
            header={HEADER}
            rows={visible.map(exported)}
          />
        </div>
      )}
      {filtered && manifest.data && (
        <output className="text-xs text-muted-foreground">
          {t('Showing {{shown}} of {{total}} passengers', {
            shown: visible.length,
            total: rows.length,
          })}
        </output>
      )}
      <DataList
        rows={visible}
        error={manifest.error}
        pending={manifest.isPending}
        rowKey={(row) => row.id}
        columns={checking ? [...COLUMNS, ACTION] : COLUMNS}
        empty={rows.length ? t('No matching passengers') : t('No passengers yet')}
      />
      {!needsPlan('addons') && <AddonSummary departureId={departure.id} />}
    </div>
  );
};
