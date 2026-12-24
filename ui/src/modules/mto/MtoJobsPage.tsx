import {
  IconBriefcase,
  IconCalendar,
  IconCircleCheck,
  IconLetterCase,
  IconLock,
  IconPlus,
  IconUsers,
} from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { Button, buttonVariants, Empty, useOpenRecord } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { column, moreColumn, nameColumn } from '~/components/Columns.tsx';
import { CursorTable } from '~/components/CursorTable.tsx';
import { ErrorText, Page } from '~/components/Page.tsx';
import { RecordRowMenu } from '~/components/RecordRowMenu.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { day } from '~/lib/format.ts';
import { reasonsOf } from '~/lib/mutate.ts';
import { MTO_JOB } from '~/lib/records.ts';
import { orpc, PLUGIN } from '~/orpc.ts';
import { type Job, useJobs } from './jobs.ts';
import { MTO_REGISTRATION_PATH, useMtoMembership } from './membership.ts';
import { Notice, ReloadButton, Waiting } from './MtoRegistration.tsx';

const Locked = ({ reason }: { reason?: string }) => {
  const { t } = useTranslation('tms');

  return (
    <Notice
      icon={<IconLock />}
      title={t('Job offers')}
      description={t('mto-locked', 'This section opens once your MTO membership is active.')}
    >
      {reason && <p className="text-sm text-muted-foreground">{reason}</p>}
      <Link to={MTO_REGISTRATION_PATH} className={buttonVariants()}>
        {t('Membership registration')}
      </Link>
    </Notice>
  );
};

const COLUMNS = [
  moreColumn<Job>((job) => <RecordRowMenu recordType={MTO_JOB} id={job.id} />),
  nameColumn<Job>('Title', IconLetterCase, MTO_JOB, (job) => job.title, 280),
  column('status', 'Status', IconCircleCheck, (job: Job) => <StatusBadge status={job.status} />),
  column('deadline', 'Deadline', IconCalendar, (job: Job) => job.deadline && day(job.deadline)),
  column('applications', 'Applications', IconUsers, (job: Job) => job.applicationCount, 140, 'end'),
];

const ALL_LOADED = {
  hasNextPage: false,
  isFetchingNextPage: false,
  fetchNextPage: async () => null,
};

const JobList = ({ add }: { add: ReactNode }) => {
  const { t } = useTranslation('tms');
  const jobs = useJobs();
  const rows = jobs.data?.items ?? [];

  if (jobs.error) {
    return (
      <div className="p-3">
        <ErrorText error={jobs.error} />
      </div>
    );
  }

  if (!jobs.isPending && !rows.length) {
    return (
      <Empty className="absolute inset-0 justify-center">
        <Empty.Header>
          <Empty.Media variant="icon">
            <IconBriefcase />
          </Empty.Media>
          <Empty.Title>{t('No job offers yet')}</Empty.Title>
          <Empty.Description className="max-w-80">
            {t(
              'mto-jobs-empty',
              "Published offers show on MTO's website, where MTO's members apply.",
            )}
          </Empty.Description>
        </Empty.Header>
        <Empty.Content>{add}</Empty.Content>
      </Empty>
    );
  }

  return (
    <CursorTable
      tableId={`${PLUGIN}_mto_jobs`}
      columns={COLUMNS}
      rows={rows}
      pending={jobs.isPending}
      more={ALL_LOADED}
      sticky={['more', 'name']}
      className="m-3 tms-list-table"
    />
  );
};

export const MtoJobsPage = () => {
  const { t } = useTranslation('tms');
  const queryClient = useQueryClient();
  const { openNew } = useOpenRecord();
  const membership = useMtoMembership();
  const active = membership.data?.active === true;

  const reload = () => {
    void membership.refetch();

    if (active) void queryClient.invalidateQueries({ queryKey: orpc.mto.myJobs.key() });
  };

  const add = (
    <Button onClick={() => openNew(MTO_JOB)}>
      <IconPlus />
      {t('New job offer')}
    </Button>
  );

  const body = (): ReactNode => {
    if (membership.error) return <Locked reason={reasonsOf(membership.error).join(' ')} />;

    if (!membership.data) return <Waiting />;

    return active ? <JobList add={add} /> : <Locked />;
  };

  return (
    <Page
      icon={IconBriefcase}
      crumbs={[{ label: t('MTO') }, { label: t('Job offers') }]}
      bodyClassName="flex flex-col overflow-hidden"
      actions={
        <>
          <ReloadButton fetching={membership.isFetching} reload={reload} />
          {active && add}
        </>
      }
    >
      {body()}
    </Page>
  );
};
