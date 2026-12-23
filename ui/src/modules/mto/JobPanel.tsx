import { RecordDetails } from '~/components/RecordDetails.tsx';
import { FormGroup } from '~/components/Forms.tsx';
import {
  IconBriefcase,
  IconBuilding,
  IconCalendar,
  IconCircleCheck,
  IconCoins,
  IconEyeOff,
  IconList,
  IconMail,
  IconMapPin,
  IconNotes,
  IconPencil,
  IconPhone,
  IconTrash,
  IconUsers,
  IconWorldUpload,
} from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { formatter, type TRecordSlotProps, useConfirm, useRecordPanel } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { type MenuItem, MoreMenu } from '~/components/MoreMenu.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { Field, Loaded, PanelTitle, TabBody } from '~/components/Panel.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Outputs } from '~/lib/api.ts';
import { dateTime, day, label } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { MTO_JOB } from '~/lib/records.ts';
import { usePanelForm } from '~/lib/panelForm.ts';
import { orpc } from '~/orpc.ts';
import { JobEdit } from './JobForm.tsx';
import { type Job, useJob } from './jobs.ts';

export const JobTitle = ({ contentId }: TRecordSlotProps) => (
  <PanelTitle
    query={useJob(contentId)}
    title={(job) => job?.title ?? ''}
    status={(job) => job?.status ?? ''}
  />
);

const useSalary = () => {
  const { t, i18n } = useTranslation('tms');
  const number = (amount: number) => formatter(i18n.language).number(amount);

  return ({ salaryMin, salaryMax, salaryCurrency, salaryNegotiable }: Job) => {
    const range = [salaryMin, salaryMax].filter((amount) => amount !== null).map(number);
    const amount = range.length ? `${range.join(' – ')} ${salaryCurrency}` : '';

    return salaryNegotiable ? [amount, t('Salary negotiable')].filter(Boolean).join(' · ') : amount;
  };
};

const Summary = ({ job }: { job: Job }) => {
  const { t } = useTranslation('tms');
  const salary = useSalary();

  return (
    <RecordDetails
      title={t('Job offer')}
      key={job.id}
      permission="tms.mto.register"
      renderEdit={(done) => <JobEdit job={job} onDone={done} />}
    >
      <Field label="Status" icon={IconCircleCheck}>
        <StatusBadge status={job.status} />
      </Field>
      <Field label="Company name" icon={IconBuilding}>
        {job.companyName}
      </Field>
      <Field label="Location" icon={IconMapPin}>
        {job.location}
      </Field>
      <Field label="Employment type" icon={IconBriefcase}>
        {label(job.employmentType)}
      </Field>
      <Field label="Salary" icon={IconCoins}>
        {salary(job)}
      </Field>
      <Field label="Deadline" icon={IconCalendar}>
        {job.deadline && day(job.deadline)}
      </Field>
      <Field label="Applications" icon={IconUsers}>
        {job.applicationCount}
      </Field>
      <Field label="Published on" icon={IconCalendar}>
        {job.publishedAt && dateTime(job.publishedAt)}
      </Field>

      <FormGroup title={t('Description')}>
        <Field label="Summary" icon={IconNotes}>
          {job.summary}
        </Field>
        <Field label="Description" icon={IconNotes}>
          {job.description}
        </Field>
        <Field label="Responsibilities" icon={IconList}>
          {job.responsibilities.join('\n')}
        </Field>
        <Field label="Requirements" icon={IconList}>
          {job.requirements.join('\n')}
        </Field>
        <Field label="Benefits" icon={IconList}>
          {job.benefits.join('\n')}
        </Field>
      </FormGroup>
      <FormGroup title={t('Contact')}>
        <Field label="Email" icon={IconMail}>
          {job.contactEmail}
        </Field>
        <Field label="Phone" icon={IconPhone}>
          {job.contactPhone}
        </Field>
      </FormGroup>
    </RecordDetails>
  );
};

const Gone = () => {
  const { t } = useTranslation('tms');

  return <ErrorText error={{ message: t('This job offer is no longer on MTO.') }} />;
};

const JobBody = ({ job }: { job: Job }) => {
  const { form, close } = usePanelForm(MTO_JOB, job.id);

  return form === 'edit' ? <JobEdit job={job} onDone={close} /> : <Summary job={job} />;
};

export const JobDetail = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useJob(contentId)}>{(job) => (job ? <JobBody job={job} /> : <Gone />)}</Loaded>
);

const useRemove = (job: Job) => {
  const { t } = useTranslation('tms');
  const { confirm } = useConfirm();
  const panel = useRecordPanel();

  const remove = useMutation(
    orpc.mto.removeJob.mutationOptions(
      useAfterChange([orpc.mto.myJobs.key()], () => panel?.dismiss()),
    ),
  );

  return () =>
    void confirm({
      message: t('Delete {{name}}?', { name: job.title }),
      options: {
        description: t(
          'mto-job-delete',
          'MTO takes it off its website and deletes the applications sent to it.',
        ),
        okLabel: t('Delete'),
        variants: { ok: 'destructive' },
      },
    }).then(() => remove.mutate({ id: job.id }));
};

const useJobMenu = (job: Job): MenuItem[] => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const form = usePanelForm(MTO_JOB, job.id);
  const remove = useRemove(job);
  const manage = can('tms.mto.register');

  const update = useMutation(
    orpc.mto.updateJob.mutationOptions(useAfterChange([orpc.mto.myJobs.key()])),
  );

  return [
    {
      label: t('Publish'),
      icon: IconWorldUpload,
      primary: true,
      shown: manage && job.status === 'draft',
      run: () => update.mutate({ id: job.id, status: 'published' }),
    },
    {
      label: t('Unpublish'),
      icon: IconEyeOff,
      shown: manage && job.status === 'published',
      run: () => update.mutate({ id: job.id, status: 'draft' }),
    },
    { label: t('Edit'), icon: IconPencil, shown: manage, run: () => form.open('edit') },
    { label: t('Delete'), icon: IconTrash, shown: manage, run: remove, destructive: true },
  ];
};

const Menu = ({ job }: { job: Job }) => <MoreMenu items={useJobMenu(job)} />;

export const JobActions = ({ contentId }: TRecordSlotProps) => {
  const job = useJob(contentId);

  return job.data ? <Menu job={job.data} /> : null;
};

type Application = Outputs['mto']['jobApplications']['items'][number];

const ApplicationCard = ({ application }: { application: Application }) => {
  const { t } = useTranslation('tms');

  return (
    <li className="flex flex-col gap-2 rounded-lg border p-3 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-medium">{application.name}</span>
        <span className="text-xs text-muted-foreground">{dateTime(application.createdAt)}</span>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {application.email && <a href={`mailto:${application.email}`}>{application.email}</a>}
        {application.phone && <a href={`tel:${application.phone}`}>{application.phone}</a>}
      </div>
      {application.message && <p className="whitespace-pre-wrap">{application.message}</p>}
      {application.files.length > 0 && (
        <ul aria-label={t('Files')} className="flex flex-wrap gap-2">
          {application.files.map((file) => (
            <li key={file.id}>
              {file.url ? (
                <a href={file.url} target="_blank" rel="noreferrer" className="underline">
                  {file.name}
                </a>
              ) : (
                <span className="text-muted-foreground">{file.name}</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
};

export const JobApplicationsTab = ({ contentId }: TRecordSlotProps) => {
  const { t } = useTranslation('tms');

  const query = useQuery(
    orpc.mto.jobApplications.queryOptions({
      input: { id: contentId },
      staleTime: 0,
      gcTime: 0,
      refetchOnMount: 'always',
    }),
  );

  return (
    <Loaded query={query}>
      {({ items }) => (
        <TabBody>
          {items.length ? (
            <ul className="flex flex-col gap-2">
              {items.map((application) => (
                <ApplicationCard key={application.id} application={application} />
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">{t('No applications yet')}</p>
          )}
        </TabBody>
      )}
    </Loaded>
  );
};
