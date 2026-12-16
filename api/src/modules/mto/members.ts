import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { callsCore, readsCore } from '#/orpc.ts';
import { mtoCalls } from './client.ts';
import { askMto, memberErrors } from './errors.ts';
import {
  ApplicationsAnswer,
  CompanyJob,
  CompanyJobInput,
  CompanyJobsAnswer,
  LANGUAGES,
  RegistrationBody,
  RegistrationPage,
  RemovedAnswer,
  SentAnswer,
  UploadAnswer,
} from './protocol.ts';

const MAX_FILE_BYTES = 5 * 1024 * 1024;

const REGISTER = PERMISSIONS.mtoRegister;

const read = readsCore(REGISTER).errors(memberErrors);

const write = callsCore(REGISTER).errors(memberErrors);

const ItemId = z.object({ id: z.string().trim().min(1).max(200) });

const registration = read
  .route({
    summary:
      "Get the company's MTO registration: its answers, review and payment, the fee, MTO's bank account, and the registration and renewal forms in the language asked",
  })
  .input(z.object({ language: z.enum(LANGUAGES).default('mn') }).prefault({}))
  .output(RegistrationPage)
  .handler(async ({ input: { language }, context: { member }, errors }) =>
    askMto(member.orgId, errors, async (code) => mtoCalls.registration(code, language)),
  );

const startRegistration = write
  .route({
    summary:
      "Start the company's MTO registration as a draft when it has none, of the membership type MTO gave the company, and get its page",
  })
  .input(z.object({ language: z.enum(LANGUAGES).default('mn') }).prefault({}))
  .output(RegistrationPage)
  .handler(async ({ input: { language }, context: { member }, errors }) =>
    askMto(member.orgId, errors, async (code) => mtoCalls.startRegistration(code, language)),
  );

const submitRegistration = write
  .route({
    summary:
      'Send the company’s MTO registration answers and up to three branch associations; MTO refuses one already sent',
  })
  .input(RegistrationBody)
  .output(SentAnswer)
  .handler(async ({ input, context: { member }, errors }) =>
    askMto(member.orgId, errors, async (code) => mtoCalls.submitRegistration(code, input)),
  );

const submitRenewal = write
  .route({ summary: 'Send the company’s yearly MTO renewal answers while the renewal is due' })
  .input(RegistrationBody)
  .output(SentAnswer)
  .handler(async ({ input, context: { member }, errors }) =>
    askMto(member.orgId, errors, async (code) => mtoCalls.submitRenewal(code, input)),
  );

const uploadFile = write
  .route({
    summary:
      'Upload a file (PDF or image, at most 5 MB) for an MTO registration answer; the answer holds the key',
  })
  .input(z.object({ file: z.file().max(MAX_FILE_BYTES) }))
  .output(UploadAnswer)
  .handler(async ({ input: { file }, context: { member }, errors }) =>
    askMto(member.orgId, errors, async (code) => mtoCalls.uploadFile(code, file)),
  );

const myJobs = read
  .route({
    summary:
      "List the company's own job offers on MTO, newest first, with how many applied to each, for an active MTO member",
  })
  .output(CompanyJobsAnswer)
  .handler(async ({ context: { member }, errors }) =>
    askMto(member.orgId, errors, async (code) => mtoCalls.myJobs(code)),
  );

const createJob = write
  .route({
    summary:
      "Post a job offer for the company on MTO; a published one shows on MTO's website, a draft does not",
  })
  .input(CompanyJobInput)
  .output(CompanyJob)
  .handler(async ({ input, context: { member }, errors }) =>
    askMto(member.orgId, errors, async (code) => mtoCalls.createJob(code, input)),
  );

const updateJob = write
  .route({ summary: "Change one of the company's job offers on MTO, or publish or unpublish it" })
  .input(CompanyJobInput.partial().extend(ItemId.shape))
  .output(CompanyJob)
  .handler(async ({ input: { id, ...job }, context: { member }, errors }) =>
    askMto(member.orgId, errors, async (code) => mtoCalls.updateJob(code, id, job)),
  );

const removeJob = write
  .route({ summary: "Delete one of the company's job offers on MTO, with its applications" })
  .input(ItemId)
  .output(RemovedAnswer)
  .handler(async ({ input: { id }, context: { member }, errors }) =>
    askMto(member.orgId, errors, async (code) => mtoCalls.removeJob(code, id)),
  );

const jobApplications = read
  .route({
    summary:
      "List who applied to one of the company's job offers on MTO's website, with short-lived links to their files",
  })
  .input(ItemId)
  .output(ApplicationsAnswer)
  .handler(async ({ input: { id }, context: { member }, errors }) =>
    askMto(member.orgId, errors, async (code) => mtoCalls.jobApplications(code, id)),
  );

export const memberProcedures = {
  registration,
  startRegistration,
  submitRegistration,
  submitRenewal,
  uploadFile,
  myJobs,
  createJob,
  updateJob,
  removeJob,
  jobApplications,
};
