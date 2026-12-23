import {
  IconArrowsExchange,
  IconCalendar,
  IconCategory,
  IconCoins,
  IconNotes,
  IconPlus,
  IconUsers,
} from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, fromAmountInput, oneOf, toAmountInput } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CurrencySelect } from '~/components/CurrencySelect.tsx';
import { type Column, DataList } from '~/components/DataList.tsx';
import { FormGroup, FormInput, FormSelect } from '~/components/Forms.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import { Section } from '~/components/Page.tsx';
import { ServicePicker, type SupplierService } from '@/departures/CostForms.tsx';
import type { Quotation } from '~/lib/api.ts';
import { optionalInt, text } from '~/lib/form.ts';
import { label, money } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { QUOTATION_LINE_KINDS } from '~/lib/options.ts';
import { orpc } from '~/orpc.ts';
import { inputOf, type Line, type LineInput, rateText } from './lineInput.ts';
import { RatesForm } from './RatesForm.tsx';

const columnsOf = (quotation: Quotation, remove?: (line: Line) => void): Column<Line>[] => [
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
  ...(remove
    ? [
        {
          header: 'Actions',
          cell: (row: Line) => (
            <Button variant="ghost" size="sm" onClick={() => remove(row)}>
              {label('remove')}
            </Button>
          ),
        },
      ]
    : []),
];

/** A new line: from a supplier's service at its rate, or any other cost typed in. */
const lineOf = (form: FormData, sellingCurrency: string): LineInput => {
  const currency = text(form, 'currency').toUpperCase() || sellingCurrency;
  const unitCost = text(form, 'unitCost');

  return {
    kind: oneOf(QUOTATION_LINE_KINDS, text(form, 'kind')) ?? 'additional',
    supplierId: text(form, 'supplierId') || null,
    serviceId: text(form, 'serviceId') || null,
    dayNumber: optionalInt(form, 'dayNumber'),
    description: text(form, 'description'),
    quantity: text(form, 'quantity') || '1',
    unitCost: unitCost ? fromAmountInput(unitCost, currency) : undefined,
    currency,
    exchangeRate:
      currency === sellingCurrency ? undefined : text(form, 'exchangeRate') || undefined,
  };
};

const LineFields = ({ service, selling }: { service?: SupplierService; selling: string }) => {
  const { t } = useTranslation('tms');
  const [currency, setCurrency] = useState(service?.currency ?? selling);

  return (
    <>
      <FormInput
        icon={IconNotes}
        label={t('Description')}
        name="description"
        defaultValue={service?.name}
      />
      <FormInput icon={IconCalendar} label={t('Day')} name="dayNumber" type="number" min={1} />
      <FormInput
        icon={IconUsers}
        label={t('Quantity')}
        name="quantity"
        inputMode="decimal"
        pattern="\d+(\.\d{1,3})?"
        required
        defaultValue="1"
      />
      <FormInput
        icon={IconCoins}
        label={t('Unit cost')}
        name="unitCost"
        type="number"
        step="any"
        min={0}
        placeholder={service && service.unitCost === null ? t('Supplier rate') : undefined}
        defaultValue={
          service && service.unitCost !== null
            ? toAmountInput(service.unitCost, service.currency)
            : ''
        }
      />
      <CurrencySelect required defaultValue={currency} onChange={setCurrency} />
      {currency && currency !== selling && (
        <FormInput
          icon={IconArrowsExchange}
          label={t('Rate to {{currency}}', { currency: selling })}
          hint={t(
            '{{currency}} per one unit of the line’s currency. Entered, never looked up; it can come later.',
            {
              currency: selling,
            },
          )}
          name="exchangeRate"
          inputMode="decimal"
          pattern="\d+(\.\d{1,8})?"
        />
      )}
    </>
  );
};

const AddLine = ({ quotation, onDone }: { quotation: Quotation; onDone: () => void }) => {
  const { t } = useTranslation('tms');
  const [kind, setKind] = useState<string>('supplier');
  const [service, setService] = useState<SupplierService>();

  const save = useMutation(
    orpc.quotations.saveLines.mutationOptions(useAfterChange([orpc.quotations.key()], onDone)),
  );

  return (
    <SaveForm
      save={(form) =>
        save.mutate({
          id: quotation.id,
          lines: [...quotation.lines.map(inputOf), lineOf(form, quotation.currency)],
        })
      }
      error={save.error}
      pending={save.isPending}
      submit={t('Add line')}
      onCancel={onDone}
    >
      <FormGroup title={t('Basic information')}>
        <FormSelect
          icon={IconCategory}
          label={t('Kind')}
          name="kind"
          options={QUOTATION_LINE_KINDS}
          defaultValue="supplier"
          onChange={setKind}
        />
        {kind === 'supplier' && <ServicePicker onPick={setService} />}
        <LineFields key={service?.id ?? kind} service={service} selling={quotation.currency} />
      </FormGroup>
    </SaveForm>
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
  const [form, setForm] = useState<'add' | 'rates' | null>(null);
  const foreign = quotation.lines.some((line) => line.currency !== quotation.currency);

  const save = useMutation(
    orpc.quotations.saveLines.mutationOptions(useAfterChange([orpc.quotations.key()])),
  );

  const remove = (line: Line) =>
    save.mutate({
      id: quotation.id,
      lines: quotation.lines.filter((other) => other.id !== line.id).map(inputOf),
    });

  if (form === 'add') return <AddLine quotation={quotation} onDone={() => setForm(null)} />;

  if (form === 'rates') return <RatesForm quotation={quotation} onDone={() => setForm(null)} />;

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
        columns={columnsOf(quotation, editable ? remove : undefined)}
        error={save.error}
        empty={t('No costs yet')}
      />
    </Section>
  );
};
