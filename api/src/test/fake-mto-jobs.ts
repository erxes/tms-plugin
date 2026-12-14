import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import { type CompanyJob, CompanyJobInput } from '#/modules/mto/protocol.ts';

type Job = z.infer<typeof CompanyJob>;

export const APPLICATION = {
  id: 'application-1',
  name: 'Bat',
  email: 'bat@example.com',
  phone: '99112233',
  message: 'I know the Gobi',
  createdAt: '2026-12-10T00:00:00.000Z',
  files: [{ id: 'file-1', name: 'cv.pdf', url: 'https://mto.example/files/cv.pdf?signature=1' }],
};

export interface JobsState {
  jobs: Job[];
  appliedTo: string[];
}

interface Answer {
  status: number;
  body?: unknown;
}

const notFound = { status: 404, body: { code: 'NOT_FOUND', message: 'Job offer not found' } };

const salaryInOrder = (job: Pick<Job, 'salaryMin' | 'salaryMax'>) =>
  job.salaryMin == null || job.salaryMax == null || job.salaryMin <= job.salaryMax;

const badSalary = {
  status: 400,
  body: { code: 'BAD_REQUEST', message: 'Salary from must not be greater than salary to' },
};

const invalid = { status: 400, body: { code: 'INVALID_JOB_OFFER', message: 'Bad job offer' } };

const made = (state: JobsState, body: unknown, companyName: string): Answer => {
  const parsed = CompanyJobInput.safeParse(body);

  if (!parsed.success) return invalid;

  if (!salaryInOrder({ salaryMin: null, salaryMax: null, ...parsed.data })) return badSalary;

  const now = new Date().toISOString();
  const published = parsed.data.status === 'published';

  const job: Job = {
    id: randomUUID(),
    slug: parsed.data.title.toLowerCase().replaceAll(/\W+/g, '-'),
    status: 'draft',
    companyLogo: '',
    location: '',
    employmentType: 'full_time',
    salaryMin: null,
    salaryMax: null,
    salaryCurrency: 'MNT',
    salaryNegotiable: false,
    deadline: null,
    summary: '',
    description: '',
    responsibilities: [],
    requirements: [],
    benefits: [],
    contactEmail: '',
    contactPhone: '',
    ...parsed.data,
    companyName: parsed.data.companyName || companyName,
    publishedAt: published ? now : null,
    createdAt: now,
    updatedAt: now,
  };

  state.jobs.unshift(job);

  return { status: 200, body: job };
};

const changed = (state: JobsState, job: Job, body: unknown): Answer => {
  const parsed = CompanyJobInput.partial().safeParse(body);

  if (!parsed.success) return invalid;

  const next: Job = { ...job, ...parsed.data, updatedAt: new Date().toISOString() };

  if (!salaryInOrder(next)) return badSalary;

  next.publishedAt ??= next.status === 'published' ? next.updatedAt : null;
  state.jobs = state.jobs.map((each) => (each.id === job.id ? next : each));

  return { status: 200, body: next };
};

const applicationsOf = (state: JobsState, id: string) =>
  state.appliedTo.includes(id) ? [{ ...APPLICATION, jobOfferId: id }] : [];

export const jobsAnswer = (
  state: JobsState,
  request: { method: string; path: string; body: unknown },
  companyName: string,
): Answer | undefined => {
  const { method, path, body } = request;

  if (path === '/my-jobs') {
    if (method === 'GET') {
      const items = state.jobs.map((job) => ({
        ...job,
        applicationCount: applicationsOf(state, job.id).length,
      }));

      return { status: 200, body: { items } };
    }

    return method === 'POST' ? made(state, body, companyName) : undefined;
  }

  const [, id, applications] = /^\/my-jobs\/([^/]+)(\/applications)?$/.exec(path) ?? [];

  if (!id) return undefined;

  const job = state.jobs.find((each) => each.id === decodeURIComponent(id));

  if (!job) return notFound;

  if (applications) {
    return method === 'GET'
      ? { status: 200, body: { items: applicationsOf(state, job.id) } }
      : undefined;
  }

  if (method === 'PATCH') return changed(state, job, body);

  if (method !== 'DELETE') return undefined;

  state.jobs = state.jobs.filter((each) => each.id !== job.id);

  return { status: 200, body: { id: job.id } };
};
