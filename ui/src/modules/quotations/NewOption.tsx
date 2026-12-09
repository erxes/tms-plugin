import { IconLetterCase } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { PanelSection } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { CurrencySelect } from '~/components/CurrencySelect.tsx';
import { FormInput } from '~/components/Forms.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import type { Enquiry } from '~/lib/api.ts';
import { text } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';

/**
 * A new option: its name and the currency it sells in, the budget's or the organisation's unless
 * the member picks another. It starts from the base tour's programme when the enquiry has one.
 */
export const NewOption = ({
  enquiry,
  onDone,
}: {
  enquiry: Enquiry;
  onDone: (id?: string) => void;
}) => {
  const { t } = useTranslation('tms');
  const settings = useQuery(orpc.settings.get.queryOptions());

  const create = useMutation(
    orpc.quotations.create.mutationOptions(
      useAfterChange([orpc.quotations.key(), orpc.enquiries.key()], (made: { id: string }) =>
        onDone(made.id),
      ),
    ),
  );

  return (
    <PanelSection title={t('New option')}>
      <SaveForm
        save={(form) =>
          create.mutate({
            enquiryId: enquiry.id,
            label: text(form, 'label'),
            currency: text(form, 'currency').toUpperCase() || undefined,
          })
        }
        error={create.error}
        pending={create.isPending}
        submit={t('Start option')}
        onCancel={() => onDone()}
      >
        <FormInput label={t('Label')} icon={IconLetterCase} name="label" />
        <CurrencySelect
          required
          defaultValue={enquiry.budgetCurrency ?? settings.data?.defaultCurrency ?? undefined}
        />
      </SaveForm>
    </PanelSection>
  );
};
