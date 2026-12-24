import { IconPlus } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Button, useOpenRecord } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ContactName } from '~/components/ContactName.tsx';
import { type Column, DataList } from '~/components/DataList.tsx';
import { FormSheet } from '~/components/FormSheet.tsx';
import { Section } from '~/components/Page.tsx';
import { RecordRowMenu } from '~/components/RecordRowMenu.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Departure, Outputs } from '~/lib/api.ts';
import { dateTime } from '~/lib/format.ts';
import { WAITLIST } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { ConvertForm, useEntryItems } from '@/waitlist/EntryForms.tsx';

type Entry = Outputs['waitlist']['list'][number];

const COLUMNS: Column<Entry>[] = [
  { header: 'Place', cell: (row) => row.position ?? '' },
  {
    header: 'Traveller',
    cell: (row) => <ContactName kind="customer" id={row.customerId} name="" />,
  },
  { header: 'Seats', cell: (row) => row.seats, align: 'end' },
  { header: 'Status', cell: (row) => <StatusBadge status={row.status} /> },
  {
    header: 'Offer until',
    cell: (row) =>
      row.status === 'offered' && row.offerExpiresAt ? dateTime(row.offerExpiresAt) : '',
  },
  { header: 'Note', cell: (row) => row.note },
];

const EntryMenu = ({ entry, onConvert }: { entry: Entry; onConvert: () => void }) => (
  <RecordRowMenu recordType={WAITLIST} id={entry.id} actions={useEntryItems(entry, onConvert)} />
);

/**
 * Travellers waiting for seats on a full departure, in the order they joined. Freed seats go to
 * the first ones they fit, held for the offer window; staff can offer by hand too.
 */
export const Waitlist = ({ departure }: { departure: Departure }) => {
  const { t } = useTranslation('tms');
  const { can, readOnly } = useAccess();
  const { openNew } = useOpenRecord();
  const [form, setForm] = useState<Entry | null>(null);

  const entries = useQuery(
    orpc.waitlist.list.queryOptions({ input: { departureId: departure.id } }),
  );

  const manage = can('tms.booking.manage') && !readOnly;
  const close = () => setForm(null);

  return (
    <Section
      title={t('Waitlist')}
      actions={
        manage &&
        departure.status === 'open' && (
          <Button
            variant="outline"
            onClick={() => openNew(WAITLIST, { departureId: departure.id })}
          >
            <IconPlus />
            {t('Add to waitlist')}
          </Button>
        )
      }
    >
      <DataList
        rows={entries.data ?? []}
        rowKey={(row) => row.id}
        renderMenu={(row) => <EntryMenu entry={row} onConvert={() => setForm(row)} />}
        columns={COLUMNS}
        pending={entries.isPending}
        error={entries.error}
        empty={t('Nobody is waiting')}
      />
      {form && (
        <FormSheet title={t('Book the offer')} onClose={close}>
          <ConvertForm entry={form} onClose={close} />
        </FormSheet>
      )}
    </Section>
  );
};
