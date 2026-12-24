import {
  IconArrowsExchange,
  IconCalendar,
  IconCategory,
  IconCoins,
  IconNotes,
  IconUsers,
} from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { fromAmountInput, oneOf, toAmountInput } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ServicePicker, type SupplierService } from '@/departures/CostForms.tsx';
import { CurrencySelect } from '~/components/CurrencySelect.tsx';
import { FormGroup, FormInput, FormSelect } from '~/components/Forms.tsx';
import { FormSheet } from '~/components/FormSheet.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import type { Quotation } from '~/lib/api.ts';
import { optionalInt, text } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { QUOTATION_LINE_KINDS } from '~/lib/options.ts';
import { orpc } from '~/orpc.ts';
import { inputOf, type Line, type LineInput, rateText } from './lineInput.ts';

/** The form's line; one being changed keeps its kind and the supplier's service it came from. */
const lineOf = (form: FormData, sellingCurrency: string, line?: Line): LineInput => {
  const currency = text(form, 'currency').toUpperCase() || sellingCurrency;
  const unitCost = text(form, 'unitCost');

  return {
    kind: line?.kind ?? oneOf(QUOTATION_LINE_KINDS, text(form, 'kind')) ?? 'additional',
    supplierId: line ? line.supplierId : text(form, 'supplierId') || null,
    serviceId: line ? line.serviceId : text(form, 'serviceId') || null,
    dayNumber: optionalInt(form, 'dayNumber'),
    description: text(form, 'description'),
    quantity: text(form, 'quantity') || '1',
    unitCost: unitCost ? fromAmountInput(unitCost, currency) : undefined,
    currency,
    exchangeRate:
      currency === sellingCurrency ? undefined : text(form, 'exchangeRate') || undefined,
  };
};

const RateInput = ({ line, selling }: { line?: Line; selling: string }) => {
  const { t } = useTranslation('tms');

  return (
    <FormInput
      icon={IconArrowsExchange}
      label={t('Rate to {{currency}}', { currency: selling })}
      hint={t(
        '{{currency}} per one unit of the line’s currency. Entered, never looked up; it can come later.',
        { currency: selling },
      )}
      name="exchangeRate"
      inputMode="decimal"
      pattern="\d+(\.\d{1,8})?"
      defaultValue={line?.exchangeRate ? rateText(line.exchangeRate) : ''}
    />
  );
};

const LineFields = ({
  service,
  line,
  selling,
}: {
  service?: SupplierService;
  line?: Line;
  selling: string;
}) => {
  const { t } = useTranslation('tms');
  const from = line ?? service;
  const [currency, setCurrency] = useState(from?.currency ?? selling);

  return (
    <>
      <FormInput
        icon={IconNotes}
        label={t('Description')}
        name="description"
        defaultValue={line?.description ?? service?.name}
      />
      <FormInput
        icon={IconCalendar}
        label={t('Day')}
        name="dayNumber"
        type="number"
        min={1}
        defaultValue={line?.dayNumber ?? ''}
      />
      <FormInput
        icon={IconUsers}
        label={t('Quantity')}
        name="quantity"
        inputMode="decimal"
        pattern="\d+(\.\d{1,3})?"
        required
        defaultValue={line ? String(Number(line.quantity)) : '1'}
      />
      <FormInput
        icon={IconCoins}
        label={t('Unit cost')}
        name="unitCost"
        type="number"
        step="any"
        min={0}
        placeholder={from && from.unitCost === null ? t('Supplier rate') : undefined}
        defaultValue={
          from && from.unitCost !== null ? toAmountInput(from.unitCost, from.currency) : ''
        }
      />
      <CurrencySelect required defaultValue={currency} onChange={setCurrency} />
      {currency && currency !== selling && (
        <RateInput
          key={currency}
          line={line?.currency === currency ? line : undefined}
          selling={selling}
        />
      )}
    </>
  );
};

/** Adds a cost to the draft, from a supplier's service at its rate or typed in, or changes one. */
export const LineForm = ({
  quotation,
  line,
  onDone,
}: {
  quotation: Quotation;
  line?: Line;
  onDone: () => void;
}) => {
  const { t } = useTranslation('tms');
  const [kind, setKind] = useState<string>('supplier');
  const [service, setService] = useState<SupplierService>();

  const save = useMutation(
    orpc.quotations.saveLines.mutationOptions(useAfterChange([orpc.quotations.key()], onDone)),
  );

  const submit = (form: FormData) => {
    const next = lineOf(form, quotation.currency, line);

    save.mutate({
      id: quotation.id,
      lines: line
        ? quotation.lines.map((other) => (other.id === line.id ? next : inputOf(other)))
        : [...quotation.lines.map(inputOf), next],
    });
  };

  return (
    <FormSheet
      title={line ? t('Edit') : t('Add line')}
      description={line && (line.description || line.supplierName || undefined)}
      onClose={onDone}
    >
      <SaveForm
        save={submit}
        error={save.error}
        pending={save.isPending}
        submit={line ? t('Save') : t('Add line')}
        onCancel={onDone}
      >
        <FormGroup title={t('Basic information')}>
          {!line && (
            <FormSelect
              icon={IconCategory}
              label={t('Kind')}
              name="kind"
              options={QUOTATION_LINE_KINDS}
              defaultValue="supplier"
              onChange={setKind}
            />
          )}
          {!line && kind === 'supplier' && <ServicePicker onPick={setService} />}
          <LineFields
            key={service?.id ?? kind}
            service={service}
            line={line}
            selling={quotation.currency}
          />
        </FormGroup>
      </SaveForm>
    </FormSheet>
  );
};
