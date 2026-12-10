import { IconFile, IconNotes, IconReceipt } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FormInput, FormTextarea } from '~/components/Forms.tsx';
import { CardForm } from '~/components/SaveForm.tsx';
import type { Departure, Inputs } from '~/lib/api.ts';
import { checked, optionalNumber, text } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { uploadFile } from '~/lib/uploadFile.ts';
import { orpc } from '~/orpc.ts';
import {
  AgreedPrice,
  CancellationDeadline,
  type Commitment,
  NotesAndRequirement,
  priceInput,
  QuantityField,
  readCommitment,
  RequirementFields,
} from './CommitmentFields.tsx';

const keys = [orpc.supplierCommitments.key(), orpc.operations.key(), orpc.tasks.key()];

type Change = Inputs['supplierCommitments']['update']['change'];

export type CommitmentAction = Change['action'];

const ACTION_WORDS: Record<CommitmentAction, string> = {
  edit: 'Save requirement',
  request: 'Record supplier request',
  confirm: 'Record supplier confirmation',
  reject: 'Record supplier refusal',
  cancel: 'Record supplier cancellation',
};

const prompt: Partial<Record<CommitmentAction, string>> = {
  request: 'Record the request after contacting the supplier.',
  confirm: 'Record the quantity the supplier has confirmed.',
  reject: 'Record that the supplier cannot provide the service.',
  cancel: 'Record the cancellation after checking the supplier terms and any notice deadline.',
};

export const AddCommitment = ({
  departure,
  close,
}: {
  departure: Departure;
  close: () => void;
}) => {
  const { t } = useTranslation('tms');
  const [id] = useState(() => crypto.randomUUID());

  const create = useMutation(
    orpc.supplierCommitments.create.mutationOptions(useAfterChange(keys, close)),
  );

  return (
    <CardForm
      submit={t('Save requirement')}
      onCancel={close}
      pending={create.isPending}
      error={create.error}
      save={(form) => create.mutate({ id, departureId: departure.id, ...readCommitment(form) })}
    >
      <RequirementFields departure={departure} />
    </CardForm>
  );
};

const Attachment = ({
  pending,
  setAttachment,
}: {
  pending: boolean;
  setAttachment: (file: File | null) => void;
}) => {
  const { t } = useTranslation('tms');
  const id = useId();

  return (
    <div className="grid min-w-0 gap-1 text-sm">
      <label htmlFor={id} className="flex items-center gap-1">
        <IconFile className="size-4" />
        {t('Confirmation attachment')}
      </label>
      <input
        id={id}
        type="file"
        accept="application/pdf,image/*,text/plain"
        disabled={pending}
        className="block w-full min-w-0 rounded-md border p-2"
        onChange={(event) => setAttachment(event.currentTarget.files?.[0] ?? null)}
      />
    </div>
  );
};

const ConfirmFields = ({
  row,
  pending,
  setAttachment,
}: {
  row: Commitment;
  pending: boolean;
  setAttachment: (file: File | null) => void;
}) => {
  const { t } = useTranslation('tms');

  return (
    <>
      <QuantityField confirmed value={row.quantity} />
      <FormInput
        icon={IconReceipt}
        label={t('Supplier reference')}
        name="reference"
        defaultValue={row.reference}
        maxLength={200}
      />
      <CancellationDeadline row={row} />
      <AgreedPrice row={row} />
      <Attachment pending={pending} setAttachment={setAttachment} />
    </>
  );
};

const readChange = (row: Commitment, action: CommitmentAction, form: FormData): Change => {
  if (action === 'confirm')
    return {
      action,
      confirmedQuantity: optionalNumber(form, 'confirmedQuantity') ?? 0,
      reference: text(form, 'reference'),
      cancelBy: text(form, 'cancelBy') || null,
      ...priceInput(form),
    };

  if (action === 'edit')
    return {
      action,
      fields:
        row.status === 'cancelled'
          ? { required: checked(form, 'required'), notes: text(form, 'notes') }
          : readCommitment(form),
    };

  if (action === 'cancel' || action === 'reject') return { action, reason: text(form, 'reason') };

  return { action };
};

export const EditCommitment = ({
  departure,
  row,
  action,
  close,
}: {
  departure: Departure;
  row: Commitment;
  action: CommitmentAction;
  close: () => void;
}) => {
  const { t } = useTranslation('tms');
  const [attachment, setAttachment] = useState<File | null>(null);
  const uploaded = useRef<{ file: File; id: string } | null>(null);
  const attempt = useRef<{ key: string; id: string } | null>(null);

  const update = useMutation({
    ...useAfterChange(keys, close),
    mutationFn: async (input: Change) => {
      let change = input;

      if (change.action === 'confirm' && attachment) {
        if (uploaded.current?.file !== attachment) {
          uploaded.current = { file: attachment, id: await uploadFile(attachment) };
        }

        change = { ...change, evidenceFileId: uploaded.current.id };
      }

      const key = JSON.stringify(change);

      if (attempt.current?.key !== key) attempt.current = { key, id: crypto.randomUUID() };

      return orpc.supplierCommitments.update.call({
        id: row.id,
        expectedVersion: row.version,
        requestId: attempt.current.id,
        change,
      });
    },
  });

  const guidance = prompt[action];

  return (
    <CardForm
      submit={t(ACTION_WORDS[action])}
      onCancel={close}
      error={update.error}
      pending={update.isPending}
      save={(form) => update.mutate(readChange(row, action, form))}
    >
      {guidance && <p className="text-sm">{t(guidance)}</p>}
      {action === 'edit' &&
        (row.status === 'cancelled' ? (
          <NotesAndRequirement row={row} />
        ) : (
          <RequirementFields departure={departure} row={row} />
        ))}
      {action === 'confirm' && (
        <ConfirmFields row={row} pending={update.isPending} setAttachment={setAttachment} />
      )}
      {(action === 'reject' || action === 'cancel') && (
        <FormTextarea
          icon={IconNotes}
          label={t('Reason')}
          name="reason"
          rows={2}
          maxLength={200}
          required
        />
      )}
    </CardForm>
  );
};
