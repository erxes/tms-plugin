import { IconArrowsExchange } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { FormInput } from '~/components/Forms.tsx';
import { FormSheet } from '~/components/FormSheet.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import type { Quotation } from '~/lib/api.ts';
import { text } from '~/lib/form.ts';
import { money } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { inputOf, rateText } from './lineInput.ts';

/**
 * The rate of each line in another currency into the selling currency, as the member was given
 * it. Each line keeps its own amount and currency; nothing is looked up.
 */
export const RatesForm = ({ quotation, onDone }: { quotation: Quotation; onDone: () => void }) => {
  const { t } = useTranslation('tms');
  const foreign = quotation.lines.filter((line) => line.currency !== quotation.currency);

  const save = useMutation(
    orpc.quotations.saveLines.mutationOptions(useAfterChange([orpc.quotations.key()], onDone)),
  );

  return (
    <FormSheet
      title={t('Rates into {{currency}}', { currency: quotation.currency })}
      onClose={onDone}
    >
      <SaveForm
        save={(form) =>
          save.mutate({
            id: quotation.id,
            lines: quotation.lines.map((line) => ({
              ...inputOf(line),
              ...(line.currency !== quotation.currency && {
                exchangeRate: text(form, `rate-${line.id}`) || undefined,
              }),
            })),
          })
        }
        error={save.error}
        pending={save.isPending}
        submit={t('Save rates')}
        onCancel={onDone}
      >
        {foreign.map((line) => (
          <FormInput
            key={line.id}
            icon={IconArrowsExchange}
            label={`${line.description || line.supplierName || line.kind} · ${money(line.unitCost, line.currency)}`}
            hint={t('{{to}} per one {{from}}. Entered, never looked up.', {
              to: quotation.currency,
              from: line.currency,
            })}
            name={`rate-${line.id}`}
            inputMode="decimal"
            pattern="\d+(\.\d{1,8})?"
            defaultValue={line.exchangeRate ? rateText(line.exchangeRate) : ''}
          />
        ))}
      </SaveForm>
    </FormSheet>
  );
};
