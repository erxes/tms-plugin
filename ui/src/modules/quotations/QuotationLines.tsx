import { IconArrowsExchange, IconPencil, IconPlus, IconTrash } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type Column, DataList } from '~/components/DataList.tsx';
import { RowMenu } from '~/components/RowMenu.tsx';
import { Section } from '~/components/Page.tsx';
import type { Quotation } from '~/lib/api.ts';
import { label, money } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { LineForm } from './LineForm.tsx';
import { inputOf, type Line, rateText } from './lineInput.ts';
import { RatesForm } from './RatesForm.tsx';

const columnsOf = (quotation: Quotation): Column<Line>[] => [
  {
    header: 'Line',
    cell: (row) => [label(row.kind), row.supplierName, row.description].filter(Boolean).join(' · '),
  },
  { header: 'Day', cell: (row) => row.dayNumber ?? '' },
  { header: 'Quantity', cell: (row) => Number(row.quantity) },
  { header: 'Unit cost', cell: (row) => money(row.unitCost, row.currency) },
  {
    header: 'Rate',
    cell: (row) => {
      if (row.currency === quotation.currency) return '';

      return row.exchangeRate === null ? label('rate_needed') : rateText(row.exchangeRate);
    },
  },
  {
    header: 'Cost',
    cell: (row) =>
      row.costInSelling === null ? '—' : money(row.costInSelling, quotation.currency),
  },
];

const LineMenu = ({ onEdit, onRemove }: { onEdit: () => void; onRemove: () => void }) => {
  const { t } = useTranslation('tms');

  return (
    <RowMenu
      items={[
        { label: t('Edit'), icon: IconPencil, shown: true, run: onEdit },
        { label: t('Remove'), icon: IconTrash, shown: true, run: onRemove, destructive: true },
      ]}
    />
  );
};

/** The draft's costs, each converted into the selling currency at its own rate. */
export const QuotationLines = ({
  quotation,
  editable,
}: {
  quotation: Quotation;
  editable: boolean;
}) => {
  const { t } = useTranslation('tms');
  const [form, setForm] = useState<Line | 'add' | 'rates' | null>(null);
  const foreign = quotation.lines.some((line) => line.currency !== quotation.currency);

  const save = useMutation(
    orpc.quotations.saveLines.mutationOptions(useAfterChange([orpc.quotations.key()])),
  );

  const remove = (line: Line) =>
    save.mutate({
      id: quotation.id,
      lines: quotation.lines.filter((other) => other.id !== line.id).map(inputOf),
    });

  const close = () => setForm(null);

  return (
    <Section
      title={t('Costs')}
      actions={
        editable && (
          <>
            {foreign && (
              <Button variant="outline" onClick={() => setForm('rates')}>
                <IconArrowsExchange />
                {t('Set rates')}
              </Button>
            )}
            <Button variant="outline" onClick={() => setForm('add')}>
              <IconPlus />
              {t('Add line')}
            </Button>
          </>
        )
      }
    >
      <DataList
        rows={quotation.lines}
        rowKey={(row) => row.id}
        renderMenu={
          editable
            ? (row) => <LineMenu onEdit={() => setForm(row)} onRemove={() => remove(row)} />
            : undefined
        }
        columns={columnsOf(quotation)}
        error={save.error}
        empty={t('No costs yet')}
      />
      {form === 'rates' && <RatesForm quotation={quotation} onDone={close} />}
      {form && form !== 'rates' && (
        <LineForm quotation={quotation} line={form === 'add' ? undefined : form} onDone={close} />
      )}
    </Section>
  );
};
