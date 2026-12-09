import {
  IconCalendar,
  IconCheck,
  IconLetterCase,
  IconLock,
  IconMessage,
  IconPercentage,
  IconPlus,
  IconUsers,
  IconX,
} from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CurrencySelect } from '~/components/CurrencySelect.tsx';
import { FormDate } from '~/components/DateFields.tsx';
import { FormGroup, FormInput, FormTextarea } from '~/components/Forms.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import { entriesOf, entryOf, moveEntry, newEntry } from '@/tours/entries.ts';
import { DayEntries } from '@/tours/ItineraryDays.tsx';
import type { Quotation } from '~/lib/api.ts';
import { int, list, optional, text } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';

const Terms = ({ quotation }: { quotation: Quotation }) => {
  const { t } = useTranslation('tms');

  const count = (name: 'adults' | 'children' | 'infants', label: string) => (
    <FormInput
      label={label}
      icon={IconUsers}
      name={name}
      type="number"
      min={0}
      defaultValue={quotation[name]}
    />
  );

  return (
    <FormGroup title={t('Terms')}>
      <FormInput
        label={t('Label')}
        icon={IconLetterCase}
        name="label"
        defaultValue={quotation.label}
      />
      <CurrencySelect
        required
        defaultValue={quotation.currency}
        hint={t(
          'Changing it keeps every line’s amount; lines in other currencies then need a rate.',
        )}
      />
      <FormDate
        label={t('Valid until')}
        icon={IconCalendar}
        name="validUntil"
        defaultValue={quotation.validUntil ?? ''}
      />
      {count('adults', t('Adults'))}
      {count('children', t('Children'))}
      {count('infants', t('Infants'))}
      <FormInput
        label={t('Markup')}
        icon={IconPercentage}
        name="markupPercent"
        inputMode="decimal"
        pattern="\d{1,4}(\.\d{1,2})?"
        hint={t('Percent added to the total cost.')}
        defaultValue={Number(quotation.markupPercent)}
      />
      <FormInput
        label={t('Included')}
        icon={IconCheck}
        name="included"
        hint={t('Separate with commas.')}
        defaultValue={quotation.included.join(', ')}
      />
      <FormInput
        label={t('Not included')}
        icon={IconX}
        name="excluded"
        hint={t('Separate with commas.')}
        defaultValue={quotation.excluded.join(', ')}
      />
      <FormTextarea
        label={t('For the customer')}
        icon={IconMessage}
        name="customerNotes"
        rows={3}
        defaultValue={quotation.customerNotes}
      />
      <FormTextarea
        label={t('Internal notes')}
        icon={IconLock}
        name="internalNotes"
        rows={2}
        defaultValue={quotation.internalNotes}
      />
    </FormGroup>
  );
};

/** A draft's terms and day-by-day programme, saved together; its costs are saved line by line. */
export const QuotationEditor = ({ quotation }: { quotation: Quotation }) => {
  const { t } = useTranslation('tms');

  const update = useMutation(
    orpc.quotations.update.mutationOptions(useAfterChange([orpc.quotations.key()])),
  );

  const length = Math.max(1, ...quotation.days.map((day) => day.dayNumber));
  const [days, setDays] = useState(length);
  const [entries, setEntries] = useState(() => entriesOf(quotation.days, length));

  return (
    <SaveForm
      save={(form) =>
        update.mutate({
          id: quotation.id,
          label: text(form, 'label'),
          currency: text(form, 'currency').toUpperCase() || undefined,
          validUntil: optional(form, 'validUntil'),
          adults: int(form, 'adults'),
          children: int(form, 'children'),
          infants: int(form, 'infants'),
          markupPercent: text(form, 'markupPercent') || '0',
          included: list(form, 'included'),
          excluded: list(form, 'excluded'),
          customerNotes: text(form, 'customerNotes'),
          internalNotes: text(form, 'internalNotes'),
          days: entries
            .filter((entry) => entry.dayNumber <= days)
            .toSorted((a, b) => a.dayNumber - b.dayNumber)
            .map((entry) => entryOf(form, entry)),
        })
      }
      error={update.error}
      pending={update.isPending}
      submit={t('Save quotation')}
    >
      <Terms quotation={quotation} />
      {Array.from({ length: days }, (_, index) => index + 1).map((dayNumber) => (
        <DayEntries
          key={dayNumber}
          dayNumber={dayNumber}
          disabled={false}
          entries={entries.filter((entry) => entry.dayNumber === dayNumber)}
          onAdd={() => setEntries([...entries, newEntry(dayNumber)])}
          onRemove={(key) => setEntries(entries.filter((entry) => entry.key !== key))}
          onMove={(key, by) => setEntries(moveEntry(entries, key, by))}
        />
      ))}
      <div className="flex gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setEntries([...entries, newEntry(days + 1)]);
            setDays(days + 1);
          }}
        >
          <IconPlus />
          {t('Add day')}
        </Button>
        {days > 1 && (
          <Button type="button" variant="ghost" onClick={() => setDays(days - 1)}>
            {t('Remove last day')}
          </Button>
        )}
      </div>
    </SaveForm>
  );
};
