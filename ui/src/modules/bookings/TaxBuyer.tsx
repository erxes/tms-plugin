import { IconBuilding, IconReceipt, IconUser } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FormInput, FormSelect } from '~/components/Forms.tsx';
import { FormSheet } from '~/components/FormSheet.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import { text } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';

const BUYERS = ['person', 'company', 'none'] as const;

/** The form's receipt choice: `taxReceipt` and the number given, leaving out the empty one. */
export const buyerOf = (form: FormData) => ({
  taxReceipt: text(form, 'buyer') !== 'none',
  companyNo: text(form, 'companyNo') || undefined,
  consumerNo: text(form, 'consumerNo') || undefined,
});

/** Who the eBarimt receipt is for: a person, by default, a company by its registration number, or no receipt. */
export const BuyerFields = () => {
  const { t } = useTranslation('tms');
  const [buyer, setBuyer] = useState<string>('person');

  return (
    <>
      <FormSelect
        icon={IconReceipt}
        label={t('Receipt for')}
        name="buyer"
        options={BUYERS}
        names={{ person: t('A person'), company: t('A company'), none: t('No receipt') }}
        defaultValue="person"
        required
        onChange={setBuyer}
      />
      {buyer === 'company' && (
        <FormInput
          key="companyNo"
          icon={IconBuilding}
          label={t('Registration number')}
          name="companyNo"
          hint={t('7 digits, or the tax number.')}
          required
          pattern="\d{7}|\d{11}|\d{12}|\d{14}|[А-ЯЁӨҮа-яёөү]{2}\d{8}"
        />
      )}
      {buyer === 'person' && (
        <FormInput
          key="consumerNo"
          icon={IconUser}
          label={t('eBarimt number')}
          name="consumerNo"
          hint={t("The person's 8-digit number, if they want the receipt in their name.")}
          inputMode="numeric"
          pattern="\d{8}"
        />
      )}
    </>
  );
};

/** Changes who a paid payment's receipt is for, or whether it has one; core replaces or returns a receipt already issued. */
export const BuyerForm = ({
  paymentId,
  bookingId,
  onClose,
}: {
  paymentId: string;
  bookingId: string;
  onClose: () => void;
}) => {
  const { t } = useTranslation('tms');

  const change = useMutation(
    orpc.receipts.setBuyer.mutationOptions(
      useAfterChange([orpc.receipts.list.key({ input: { bookingId } })], onClose),
    ),
  );

  return (
    <FormSheet title={t('Change the receipt')} onClose={onClose}>
      <SaveForm
        save={(form) => change.mutate({ paymentId, ...buyerOf(form) })}
        error={change.error}
        pending={change.isPending}
        submit={t('Change')}
        onCancel={onClose}
      >
        <BuyerFields />
      </SaveForm>
    </FormSheet>
  );
};
