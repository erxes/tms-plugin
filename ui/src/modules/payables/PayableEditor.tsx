import { IconCalendar, IconCash, IconFile, IconNotes, IconReceipt } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { fromAmountInput, toAmountInput } from 'erxes-ui';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { Commitment } from '@/suppliers/CommitmentFields.tsx';
import { RateField, rateInput } from '~/components/CurrencyRateField.tsx';
import { FormGroup, FormInput, FormSelect } from '~/components/Forms.tsx';
import { CardForm } from '~/components/SaveForm.tsx';
import type { Inputs, Outputs } from '~/lib/api.ts';
import { text } from '~/lib/form.ts';
import { money } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { uploadFile } from '~/lib/uploadFile.ts';
import { oneOf } from '~/lib/options.ts';
import { orpc } from '~/orpc.ts';

export type Payable = Outputs['supplierPayables']['list'][number];

export type PayableAction = 'approve' | 'dispute' | 'release' | 'cancel' | 'record';

type Changes = Inputs['supplierPayables'];

type EditorProps = { close: () => void };

const keys = [orpc.supplierPayables.key(), orpc.reports.key()];

const useSubmission = () => {
  const last = useRef<{ key: string; id: string } | null>(null);
  const file = useRef<{ selected: File; id: string } | null>(null);

  return {
    idFor(input: unknown) {
      const key = JSON.stringify(input);

      if (last.current?.key !== key) last.current = { key, id: crypto.randomUUID() };

      return last.current.id;
    },
    async evidenceOf(form: FormData) {
      const selected = form.get('evidence');

      if (!(selected instanceof File) || selected.size === 0) return undefined;

      if (file.current?.selected !== selected)
        file.current = { selected, id: await uploadFile(selected) };

      return file.current.id;
    },
  };
};

const Attachment = () => {
  const { t } = useTranslation('tms');

  return <FormInput icon={IconFile} label={t('Supporting document')} name="evidence" type="file" />;
};

export const DraftPayableForm = ({
  commitment,
  currency,
  tourCurrency,
  close,
  done,
}: EditorProps & {
  commitment: Commitment;
  currency: string;
  tourCurrency: string;
  done: () => void;
}) => {
  const { t } = useTranslation('tms');
  const attempt = useSubmission();

  const draft = useMutation({
    ...useAfterChange(keys, done),
    mutationFn: async (form: FormData) => {
      const input: Omit<Changes['create'], 'id'> = {
        commitmentId: commitment.id,
        expectedCommitmentVersion: commitment.version,
        dueDate: text(form, 'dueDate'),
        invoiceReference: text(form, 'reference'),
        ...rateInput(form, currency, tourCurrency),
        evidenceFileId: await attempt.evidenceOf(form),
      };

      return orpc.supplierPayables.create.call({ ...input, id: attempt.idFor(input) });
    },
  });

  return (
    <CardForm
      save={(form) => {
        if (!draft.isPending) draft.mutate(form);
      }}
      pending={draft.isPending}
      error={draft.error}
      onCancel={close}
      submit={t('Create payable draft')}
    >
      <p className="text-sm">
        {t('Agreed supplier amount')}: {money(commitment.agreedAmount ?? 0, currency)}
      </p>
      <FormGroup title={t('Basic information')}>
        <FormInput
          icon={IconCalendar}
          label={t('Payable due date')}
          name="dueDate"
          type="date"
          required
        />
        <FormInput
          icon={IconReceipt}
          label={t('Supplier invoice reference')}
          name="reference"
          defaultValue={commitment.reference}
          required
          maxLength={200}
        />
        <RateField from={currency} to={tourCurrency} />
        <Attachment />
      </FormGroup>
    </CardForm>
  );
};

const ACTIONS = {
  approve: 'Approve payable',
  dispute: 'Flag a dispute',
  release: 'Resolve dispute',
  cancel: 'Cancel payable',
  record: 'Record supplier payment',
} as const;

const TRANSITION_HINTS = {
  approve: 'Approve the supplier obligation at the stored amount and rate.',
  dispute: 'Pause payment recording until the dispute has been resolved.',
  release: 'Allow payment recording for the remaining balance.',
  cancel: 'Cancel this unpaid obligation and retain its history.',
} as const;

export const actionLabel = (action: PayableAction) => ACTIONS[action];

export const PayableTransitionForm = ({
  payable,
  action,
  close,
}: EditorProps & { payable: Payable; action: Exclude<PayableAction, 'record'> }) => {
  const { t } = useTranslation('tms');
  const attempt = useSubmission();

  const update = useMutation({
    ...useAfterChange(keys, close),
    mutationFn: (form: FormData) => {
      const fields = {
        id: payable.id,
        expectedVersion: payable.version,
        reason: text(form, 'reason'),
      };

      const requestId = attempt.idFor(fields);

      return action === 'approve'
        ? orpc.supplierPayables.approve.call({
            id: fields.id,
            expectedVersion: fields.expectedVersion,
            requestId,
          })
        : orpc.supplierPayables[action].call({ ...fields, requestId });
    },
  });

  return (
    <CardForm
      save={(form) => {
        if (!update.isPending) update.mutate(form);
      }}
      pending={update.isPending}
      error={update.error}
      onCancel={close}
      submit={t(actionLabel(action))}
    >
      <p className="text-sm">{t(TRANSITION_HINTS[action])}</p>
      {action !== 'approve' && (
        <FormInput icon={IconNotes} label={t('Reason')} name="reason" required maxLength={200} />
      )}
    </CardForm>
  );
};

const METHODS = ['bank_transfer', 'cash'] as const;

export const SupplierPaymentForm = ({ payable, close }: EditorProps & { payable: Payable }) => {
  const { t } = useTranslation('tms');
  const attempt = useSubmission();

  const save = useMutation({
    ...useAfterChange(keys, close),
    mutationFn: async (form: FormData) => {
      const input: Omit<Changes['recordPayment'], 'id'> = {
        payableId: payable.id,
        amount: fromAmountInput(text(form, 'amount'), payable.currency),
        paidOn: text(form, 'paidOn'),
        method: oneOf(METHODS, text(form, 'method')),
        reference: text(form, 'reference'),
        evidenceFileId: await attempt.evidenceOf(form),
        ...rateInput(form, payable.currency, payable.tourCurrency),
      };

      return orpc.supplierPayables.recordPayment.call({ ...input, id: attempt.idFor(input) });
    },
  });

  return (
    <CardForm
      save={(form) => {
        if (!save.isPending) save.mutate(form);
      }}
      error={save.error}
      pending={save.isPending}
      onCancel={close}
      submit={t('Record supplier payment')}
    >
      <p className="text-sm">{t('Record money already paid to the supplier outside TMS.')}</p>
      <FormGroup title={t('Payment details')}>
        <FormInput
          icon={IconCash}
          label={t('Supplier payment amount ({{currency}})', { currency: payable.currency })}
          name="amount"
          type="number"
          step={toAmountInput(1, payable.currency)}
          min={toAmountInput(1, payable.currency)}
          required
          max={toAmountInput(payable.remainingAmount, payable.currency)}
          defaultValue={toAmountInput(payable.remainingAmount, payable.currency)}
        />
        <FormInput
          icon={IconCalendar}
          label={t('Payment date')}
          name="paidOn"
          type="date"
          required
        />
        <FormSelect
          icon={IconCash}
          label={t('Payment method')}
          name="method"
          options={METHODS}
          defaultValue="bank_transfer"
          required
        />
        <FormInput
          icon={IconReceipt}
          label={t('Transfer or receipt reference')}
          name="reference"
          required
          maxLength={200}
        />
        <RateField from={payable.currency} to={payable.tourCurrency} />
        <Attachment />
      </FormGroup>
    </CardForm>
  );
};
