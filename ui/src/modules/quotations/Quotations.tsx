import { IconCopy, IconPlus } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RowButton } from '~/components/Cells.tsx';
import { type Column, DataList } from '~/components/DataList.tsx';
import { ErrorText, Section } from '~/components/Page.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Enquiry, Quotation } from '~/lib/api.ts';
import { day, money } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { NewOption } from './NewOption.tsx';
import { average, quotationName } from './QuotationPreview.tsx';
import { QuotationView } from './QuotationView.tsx';

/** Each option's latest version, side by side: what the customer is choosing between. */
const latestOf = (versions: Quotation[]) =>
  versions.filter(
    (row) => !versions.some((other) => other.option === row.option && other.version > row.version),
  );

const columnsOf = (open: (row: Quotation) => void, costs: boolean): Column<Quotation>[] => [
  {
    header: 'Quotation',
    cell: (row) => <RowButton onClick={() => open(row)}>{quotationName(row)}</RowButton>,
  },
  { header: 'Status', cell: (row) => <StatusBadge status={row.status} /> },
  { header: 'Price', cell: (row) => money(row.sellingTotal, row.currency) },
  { header: 'Travellers', cell: (row) => `${row.adults} + ${row.children} + ${row.infants}` },
  { header: 'Average per traveller', cell: average },
  ...(costs ? [{ header: 'Margin', cell: (row: Quotation) => `${row.marginPercent ?? ''}%` }] : []),
  { header: 'Days', cell: (row) => row.days.length },
  { header: 'Included', cell: (row) => row.included.join(', ') },
  { header: 'Valid until', cell: (row) => (row.validUntil ? day(row.validUntil) : '') },
];

/** Another option with this one's programme, lines and terms, in one click. */
const CopyOption = ({
  quotation,
  onCreated,
}: {
  quotation: Quotation;
  onCreated: (id: string) => void;
}) => {
  const { t } = useTranslation('tms');

  const create = useMutation(
    orpc.quotations.create.mutationOptions(
      useAfterChange([orpc.quotations.key(), orpc.enquiries.key()], (made: { id: string }) =>
        onCreated(made.id),
      ),
    ),
  );

  return (
    <>
      <Button
        variant="outline"
        disabled={create.isPending}
        onClick={() => create.mutate({ enquiryId: quotation.enquiryId, copyOf: quotation.id })}
      >
        <IconCopy />
        {t('Copy as new option')}
      </Button>
      <ErrorText error={create.error} />
    </>
  );
};

/**
 * An enquiry's quotations: its options compared, every version kept, and the one picked shown
 * below for editing, answering or booking.
 */
export const Quotations = ({ enquiry }: { enquiry: Enquiry }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();

  const versions = useQuery(
    orpc.quotations.list.queryOptions({ input: { enquiryId: enquiry.id } }),
  );

  const [picked, setPicked] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const rows = versions.data ?? [];
  const latest = latestOf(rows);
  const selected = rows.find((row) => row.id === picked) ?? latest[0];
  const costs = rows.some((row) => !row.costsHidden);
  const open = (row: Quotation) => setPicked(row.id);
  const manager = can('tms.quotation.manage') && !['lost', 'booked'].includes(enquiry.status);

  if (starting) {
    return (
      <NewOption
        enquiryId={enquiry.id}
        onDone={(id) => {
          setStarting(false);

          if (id) setPicked(id);
        }}
      />
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <Section
        title={t('Options')}
        actions={
          manager && (
            <>
              {selected && <CopyOption quotation={selected} onCreated={setPicked} />}
              <Button variant="outline" onClick={() => setStarting(true)}>
                <IconPlus />
                {t('New option')}
              </Button>
            </>
          )
        }
      >
        <DataList
          rows={latest}
          rowKey={(row) => row.id}
          columns={columnsOf(open, costs)}
          pending={versions.isPending}
          error={versions.error}
          empty={t(
            'No quotations yet: start an option, from the base tour if the enquiry has one.',
          )}
        />
      </Section>
      {rows.length > latest.length && (
        <Section title={t('Earlier versions')}>
          <DataList
            rows={rows.filter((row) => !latest.includes(row))}
            rowKey={(row) => row.id}
            columns={columnsOf(open, costs)}
            empty=""
          />
        </Section>
      )}
      {selected && (
        <QuotationView
          key={selected.id}
          quotation={selected}
          enquiry={enquiry}
          onSelect={setPicked}
        />
      )}
    </div>
  );
};
