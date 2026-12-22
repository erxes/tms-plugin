import { useMutation } from '@tanstack/react-query';
import { toast } from 'erxes-ui';
import { useSetAtom } from 'jotai';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { reasonsOf, notifySuccess, useChangeEffects } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import type { FormTools } from './form/AnswerField.tsx';
import type { RegistrationPage } from './form/model.ts';
import { registrationDraftState } from './form/draft.ts';
import { RegistrationForm, type Sent } from './form/RegistrationForm.tsx';
import { RegistrationStatus } from './RegistrationStatus.tsx';

const FORM_ID = 'mto-registration-form';

const MAX_FILE_BYTES = 5 * 1024 * 1024;

const useFormTools = (page: RegistrationPage): FormTools => {
  const { t } = useTranslation('tms');
  const [names, setNames] = useState<Record<string, string>>({});

  const upload = useMutation(
    orpc.mto.uploadFile.mutationOptions({
      onSuccess: () => notifySuccess(t('Upload complete')),
    }),
  );

  return {
    locations: page.locations,
    files: {
      uploading: upload.isPending,
      nameOf: (key) => names[key] ?? page.registration.fileNames[key] ?? t('File'),
      upload: async (file) => {
        if (file.size > MAX_FILE_BYTES) {
          toast({ variant: 'destructive', title: t('{{name}} is over 5 MB', { name: file.name }) });

          return null;
        }

        const sent = await upload.mutateAsync({ file }).catch((error: unknown) => {
          const reason = error instanceof Error ? reasonsOf(error).join('; ') : String(error);

          toast({
            variant: 'destructive',
            title: t('Could not upload {{name}}', { name: file.name }),
            description: reason,
          });

          return null;
        });

        if (sent) setNames((current) => ({ ...current, [sent.key]: sent.name }));

        return sent?.key ?? null;
      },
    },
  };
};

export const RegistrationView = ({
  page,
  refreshing,
  onRefresh,
}: {
  page: RegistrationPage;
  refreshing: boolean;
  onRefresh: () => void;
}) => {
  const { t } = useTranslation('tms');
  const tools = useFormTools(page);
  const { registration, review } = page;
  const sentBack = review?.status === 'rejected';
  const editable = registration.status === 'draft' || sentBack;

  const done = () => notifySuccess(t('Sent to MTO'));
  const after = useChangeEffects([orpc.mto.key()], done);
  const submit = useMutation(orpc.mto.submitRegistration.mutationOptions(after));
  const renew = useMutation(orpc.mto.submitRenewal.mutationOptions(after));

  const renewal = !editable && page.renewalForm;
  const clearForm = useSetAtom(registrationDraftState(registration.id));
  const clearRenewal = useSetAtom(registrationDraftState(`${registration.id}:renewal`));

  return (
    <div className="flex min-h-full flex-col">
      <div className="p-4">
        <RegistrationStatus
          page={page}
          refreshing={refreshing}
          onRefresh={onRefresh}
          onFix={() => document.getElementById(FORM_ID)?.scrollIntoView({ behavior: 'smooth' })}
        />
      </div>
      {editable && page.form && (
        <RegistrationForm
          id={FORM_ID}
          draftKey={registration.id}
          key={`${registration.id}:${registration.status}:${review?.status ?? ''}`}
          form={page.form}
          initial={{ answers: registration.answers ?? {}, branchIds: registration.branchIds }}
          branches={page.branches}
          tools={tools}
          saving={submit.isPending}
          onSubmit={(sent: Sent) => submit.mutate(sent, { onSuccess: () => clearForm(null) })}
        />
      )}
      {renewal && (
        <RegistrationForm
          key={`${registration.id}:renewal`}
          draftKey={`${registration.id}:renewal`}
          form={renewal}
          initial={{ answers: registration.renewalAnswers ?? {} }}
          branches={[]}
          tools={tools}
          saving={renew.isPending}
          onSubmit={(sent: Sent) => renew.mutate(sent, { onSuccess: () => clearRenewal(null) })}
        />
      )}
      {editable && !page.form && (
        <p role="alert" className="px-4 text-sm text-muted-foreground">
          {t('MTO has no form for this membership type')}
        </p>
      )}
    </div>
  );
};
