import { IconPlus } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type Column, DataList } from '~/components/DataList.tsx';
import { Section } from '~/components/Page.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { BookingDetail } from '~/lib/api.ts';
import { label } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { RowButton } from '~/components/Cells.tsx';
import { ContactName } from '~/components/ContactName.tsx';
import { type Passenger, PassengerForm, passengerKeys } from './PassengerForm.tsx';

const RemovePassenger = ({ passenger }: { passenger: Passenger }) => {
  const { t } = useTranslation('tms');
  const remove = useMutation(orpc.passengers.remove.mutationOptions(useAfterChange(passengerKeys)));

  return (
    <Button
      size="sm"
      variant="ghost"
      disabled={remove.isPending}
      onClick={() => remove.mutate({ id: passenger.id })}
    >
      {t('Remove')}
    </Button>
  );
};

const COLUMNS: Column<Passenger>[] = [
  {
    header: 'Document',
    cell: (row) =>
      row.personalHidden ? '•••' : [row.documentType, row.documentNumber].filter(Boolean).join(' '),
  },
  {
    header: 'Needs',
    cell: (row) => [row.dietaryRequirements, row.specialRequirements].filter(Boolean).join(' · '),
  },
  { header: 'Attendance', cell: (row) => <StatusBadge status={row.attendance} /> },
];

const PERSON: Column<Passenger> = {
  header: 'Passenger',
  cell: (row) => (
    <ContactName
      kind="customer"
      id={row.customerId}
      name={`${row.firstName} ${row.lastName}`.trim() || label('name_to_come')}
    />
  ),
};

/** `Infant · No seat` for an infant on a lap; else the type. */
const typeOf = (row: Passenger) =>
  [label(row.passengerType), row.takesSeat ? '' : label('no_seat')].filter(Boolean).join(' · ');

const editColumn = (open: (row: Passenger) => void): Column<Passenger> => ({
  header: 'Travel details',
  cell: (row) => <RowButton onClick={() => open(row)}>{typeOf(row)}</RowButton>,
});

const TYPE: Column<Passenger> = { header: 'Type', cell: typeOf };

const REMOVE: Column<Passenger> = {
  header: 'Actions',
  cell: (row) => <RemovePassenger passenger={row} />,
};

/** Who travels. Adding or removing one prices the booking again. */
export const Passengers = ({ booking }: { booking: BookingDetail }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const [editing, setEditing] = useState<Passenger | 'new' | null>(null);

  const manage =
    can('tms.booking.manage') && ['pending', 'on_hold', 'confirmed'].includes(booking.status);

  if (editing) {
    return (
      <PassengerForm
        booking={booking}
        passenger={editing === 'new' ? undefined : editing}
        onClose={() => setEditing(null)}
      />
    );
  }

  return (
    <Section
      title={t('Passengers ({{count}})', { count: booking.passengers.length })}
      actions={
        manage && (
          <Button variant="outline" onClick={() => setEditing('new')}>
            <IconPlus />
            {t('Add passenger')}
          </Button>
        )
      }
    >
      <DataList
        rows={booking.passengers}
        rowKey={(row) => row.id}
        columns={[
          PERSON,
          manage ? editColumn(setEditing) : TYPE,
          ...COLUMNS,
          ...(manage ? [REMOVE] : []),
        ]}
        empty={t('No passengers')}
      />
    </Section>
  );
};
