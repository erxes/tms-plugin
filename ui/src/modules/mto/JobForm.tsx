import {
  IconBriefcase,
  IconBuilding,
  IconCalendar,
  IconCash,
  IconCircleCheck,
  IconCoins,
  IconLetterCase,
  IconList,
  IconMail,
  IconMapPin,
  IconNotes,
  IconPhone,
} from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import type { TRecordDraftProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { FormCheck } from '~/components/CheckFields.tsx';
import { CurrencySelect } from '~/components/CurrencySelect.tsx';
import { FormDate } from '~/components/DateFields.tsx';
import { FormGroup, FormInput, FormSelect, FormTextarea } from '~/components/Forms.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import { checked, lines, optional, optionalNumber, text } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { EMPLOYMENT_TYPES, MTO_JOB_STATUSES, oneOf } from '~/lib/options.ts';
import { orpc } from '~/orpc.ts';
import type { Job } from './jobs.ts';

const jobOf = (form: FormData) => ({
  title: text(form, 'title'),
  companyName: text(form, 'companyName') || undefined,
  location: text(form, 'location'),
  employmentType: oneOf(EMPLOYMENT_TYPES, text(form, 'employmentType')),
  deadline: optional(form, 'deadline'),
  salaryMin: optionalNumber(form, 'salaryMin'),
  salaryMax: optionalNumber(form, 'salaryMax'),
  salaryCurrency: text(form, 'currency') || 'MNT',
  salaryNegotiable: checked(form, 'salaryNegotiable'),
  summary: text(form, 'summary'),
  description: text(form, 'description'),
  responsibilities: lines(form, 'responsibilities'),
  requirements: lines(form, 'requirements'),
  benefits: lines(form, 'benefits'),
  contactEmail: text(form, 'contactEmail'),
  contactPhone: text(form, 'contactPhone'),
});

const LineField = ({ label, name, value }: { label: string; name: string; value?: string[] }) => {
  const { t } = useTranslation('tms');

  return (
    <FormTextarea
      icon={IconList}
      label={label}
      name={name}
      hint={t('One per line')}
      rows={3}
      defaultValue={value?.join('\n')}
    />
  );
};

const OfferFields = ({ job }: { job?: Job }) => {
  const { t } = useTranslation('tms');

  return (
    <FormGroup title={t('Job offer')}>
      <FormInput
        icon={IconLetterCase}
        label={t('Title')}
        name="title"
        required
        maxLength={200}
        defaultValue={job?.title}
      />
      <FormInput
        icon={IconBuilding}
        label={t('Company name')}
        name="companyName"
        hint={t('mto-job-company-hint', 'Left empty, MTO shows your company’s name.')}
        maxLength={200}
        defaultValue={job?.companyName}
      />
      <FormInput
        icon={IconMapPin}
        label={t('Location')}
        name="location"
        maxLength={200}
        defaultValue={job?.location}
      />
      <FormSelect
        icon={IconBriefcase}
        label={t('Employment type')}
        name="employmentType"
        options={EMPLOYMENT_TYPES}
        required
        defaultValue={job?.employmentType}
      />
      <FormDate
        icon={IconCalendar}
        label={t('Deadline')}
        name="deadline"
        defaultValue={job?.deadline ?? ''}
      />
    </FormGroup>
  );
};

const SalaryFields = ({ job }: { job?: Job }) => {
  const { t } = useTranslation('tms');

  return (
    <FormGroup title={t('Salary')}>
      <FormInput
        icon={IconCoins}
        label={t('Salary from')}
        name="salaryMin"
        type="number"
        min={0}
        defaultValue={job?.salaryMin ?? undefined}
      />
      <FormInput
        icon={IconCoins}
        label={t('Salary to')}
        name="salaryMax"
        type="number"
        min={0}
        defaultValue={job?.salaryMax ?? undefined}
      />
      <CurrencySelect defaultValue={job?.salaryCurrency ?? 'MNT'} />
      <FormCheck
        icon={IconCash}
        label={t('Salary negotiable')}
        name="salaryNegotiable"
        defaultChecked={job?.salaryNegotiable}
      />
    </FormGroup>
  );
};

const JobFields = ({ job }: { job?: Job }) => {
  const { t } = useTranslation('tms');

  return (
    <>
      <OfferFields job={job} />
      <SalaryFields job={job} />
      <FormGroup title={t('Description')}>
        <FormTextarea
          icon={IconNotes}
          label={t('Summary')}
          name="summary"
          rows={2}
          maxLength={2000}
          defaultValue={job?.summary}
        />
        <FormTextarea
          icon={IconNotes}
          label={t('Description')}
          name="description"
          rows={6}
          maxLength={20_000}
          defaultValue={job?.description}
        />
        <LineField
          label={t('Responsibilities')}
          name="responsibilities"
          value={job?.responsibilities}
        />
        <LineField label={t('Requirements')} name="requirements" value={job?.requirements} />
        <LineField label={t('Benefits')} name="benefits" value={job?.benefits} />
      </FormGroup>
      <FormGroup title={t('Contact')}>
        <FormInput
          icon={IconMail}
          label={t('Email')}
          name="contactEmail"
          type="email"
          defaultValue={job?.contactEmail}
        />
        <FormInput
          icon={IconPhone}
          label={t('Phone')}
          name="contactPhone"
          type="tel"
          maxLength={50}
          defaultValue={job?.contactPhone}
        />
      </FormGroup>
    </>
  );
};

export const JobNew = ({ onCreated, onCancel }: TRecordDraftProps) => {
  const { t } = useTranslation('tms');

  const create = useMutation(
    orpc.mto.createJob.mutationOptions(
      useAfterChange([orpc.mto.myJobs.key()], (saved: { id: string }) => onCreated(saved.id)),
    ),
  );

  const save = (form: FormData) =>
    create.mutate({ ...jobOf(form), status: oneOf(MTO_JOB_STATUSES, text(form, 'status')) });

  return (
    <SaveForm
      save={save}
      error={create.error}
      pending={create.isPending}
      submit={t('Create job offer')}
      onCancel={onCancel}
    >
      <FormSelect
        icon={IconCircleCheck}
        label={t('Status')}
        name="status"
        options={MTO_JOB_STATUSES}
        required
      />
      <JobFields />
    </SaveForm>
  );
};

export const JobEdit = ({ job, onDone }: { job: Job; onDone: () => void }) => {
  const update = useMutation(
    orpc.mto.updateJob.mutationOptions(useAfterChange([orpc.mto.myJobs.key()], onDone)),
  );

  return (
    <SaveForm
      save={(form) => update.mutate({ id: job.id, ...jobOf(form) })}
      error={update.error}
      pending={update.isPending}
      onCancel={onDone}
    >
      <JobFields job={job} />
    </SaveForm>
  );
};
