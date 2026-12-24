import { IconLetterCase } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { type TRecordDraftProps } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CurrencySelect } from '~/components/CurrencySelect.tsx';
import { FormSheet } from '~/components/FormSheet.tsx';
import { FormGroup, FormInput } from '~/components/Forms.tsx';
import { EnquiryPicker } from '~/components/RecordPickers.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import { text } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';

/**
 * A new option: its name and the currency it sells in, the budget's or the organisation's unless
 * the member picks another. It starts from the base tour's programme when the enquiry has one.
 * Without `enquiryId` the member picks an enquiry still being worked on.
 */
const OptionForm = ({
  enquiryId,
  onCreated,
  onCancel,
}: {
  enquiryId: string | null;
  onCreated: (id: string) => void;
  onCancel: () => void;
}) => {
  const { t } = useTranslation('tms');
  const [picked, setPicked] = useState(enquiryId ?? '');
  const settings = useQuery(orpc.settings.get.queryOptions());

  const enquiry = useQuery({
    ...orpc.enquiries.get.queryOptions({ input: { id: picked } }),
    enabled: Boolean(picked),
  }).data;

  const create = useMutation(
    orpc.quotations.create.mutationOptions(
      useAfterChange([orpc.quotations.key(), orpc.enquiries.key()], (made: { id: string }) =>
        onCreated(made.id),
      ),
    ),
  );

  return (
    <SaveForm
      save={(form) =>
        create.mutate({
          enquiryId: enquiryId ?? text(form, 'enquiryId'),
          label: text(form, 'label'),
          currency: text(form, 'currency').toUpperCase() || undefined,
        })
      }
      error={create.error}
      pending={create.isPending}
      submit={t('Start option')}
      onCancel={onCancel}
    >
      <FormGroup title={t('Basic information')}>
        {!enquiryId && (
          <EnquiryPicker name="enquiryId" required onChange={(next) => setPicked(next?.id ?? '')} />
        )}
        <FormInput
          label={t('Label')}
          icon={IconLetterCase}
          name="label"
          placeholder={t('e.g. Private tour')}
        />
        <CurrencySelect
          key={enquiry?.id ?? 'none'}
          required
          defaultValue={enquiry?.budgetCurrency ?? settings.data?.defaultCurrency ?? undefined}
        />
      </FormGroup>
    </SaveForm>
  );
};

/** The enquiry's Quotations tab: a new option beside the others. */
export const NewOption = ({
  enquiryId,
  onDone,
}: {
  enquiryId: string;
  onDone: (id?: string) => void;
}) => {
  const { t } = useTranslation('tms');

  return (
    <FormSheet title={t('New option')} onClose={() => onDone()}>
      <OptionForm enquiryId={enquiryId} onCreated={onDone} onCancel={() => onDone()} />
    </FormSheet>
  );
};

/** Core's side panel "New quotation": for the enquiry it was opened from, or one picked. */
export const QuotationNew = ({ defaults, onCreated, onCancel }: TRecordDraftProps) => (
  <OptionForm
    enquiryId={typeof defaults.enquiryId === 'string' ? defaults.enquiryId : null}
    onCreated={onCreated}
    onCancel={onCancel}
  />
);
