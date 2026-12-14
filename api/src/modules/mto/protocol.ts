import { z } from 'zod';
import { MTO_STATUSES } from '#/db/schema/mto.ts';

/**
 * MTO's network protocol (v1), copied from the MTO plugin's `api/src/modules/ingest/protocol.ts`
 * (`docs/network.md` there). MTO, PMS and TMS keep the same shapes: change all three together.
 */
const Member = z.object({
  source: z.enum(['pms', 'tms']),
  sourceOrgId: z.string().trim().min(1).max(100),
  name: z.string().trim().max(200).default(''),
});

export const ConnectBody = z.object({ member: Member });

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

const Country = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^([A-Z]{2})?$/)
    .default(''),
  name: z.string().trim().min(1).max(100),
  count: z.number().int().min(0).max(10_000_000),
});

const MonthCounts = z.object({
  month: z.string().regex(MONTH),
  countries: z.array(Country).max(300),
});

export const Stats = z
  .object({
    sentAt: z.iso.datetime({ offset: true }),
    months: z.array(MonthCounts).max(60),
  })
  .refine(({ months }) => new Set(months.map(({ month }) => month)).size === months.length, {
    message: 'Each month appears once',
    path: ['months'],
  });

export type Stats = z.infer<typeof Stats>;

const NetworkInfo = z.object({ name: z.string(), memberName: z.string() });

export const ConnectAnswer = z.object({ network: NetworkInfo, status: z.enum(MTO_STATUSES) });

export const StatsAnswer = z.object({ status: z.enum(MTO_STATUSES), rows: z.number() });

export const StatusAnswer = z.object({
  network: NetworkInfo,
  status: z.enum(MTO_STATUSES),
  lastSentAt: z.string().nullable(),
  /** The organisation a provisioned code is for; null for one staff made, absent from older MTOs. */
  expectedOrgId: z.string().nullable().optional(),
});

/** The company's MTO membership: `status` is MTO's staff status, null with no registration. */
export const MembershipAnswer = z.object({
  active: z.boolean(),
  status: z.string().max(100).nullable(),
  validUntil: z.string().max(100).nullable(),
});

export const LANGUAGES = ['mn', 'en'] as const;

const Answers = z.record(z.string(), z.unknown());

const Condition = z.object({
  key: z.string(),
  value: z.union([z.string(), z.boolean()]),
  also: z.object({ key: z.string(), value: z.union([z.string(), z.boolean()]) }).optional(),
});

const Field = z.object({
  key: z.string(),
  kind: z.string(),
  label: z.string(),
  required: z.boolean(),
  options: z.array(z.object({ value: z.string(), label: z.string() })).nullish(),
  radio: z.boolean().optional(),
  acknowledgment: z.boolean().nullish(),
  location: z.string().optional(),
  locationPrefix: z.string().optional(),
  legacyKey: z.string().optional(),
  showWhen: Condition.optional(),
  hideWhen: Condition.optional(),
  otherOf: z.string().optional(),
});

const Form = z.object({
  tabs: z.array(
    z.object({
      key: z.string(),
      title: z.string(),
      groups: z.array(
        z.object({
          key: z.string(),
          title: z.string(),
          repeat: z.boolean(),
          fields: z.array(Field),
        }),
      ),
    }),
  ),
});

const Review = z.object({
  status: z.string(),
  paymentStatus: z.string(),
  joiningFee: z.number().nullable(),
  renewalFee: z.number().nullable(),
  membershipValidUntil: z.string().nullable(),
  rejectionReason: z.string().nullable(),
  renewalForm: z.enum(['due', 'sent']).nullable(),
  payment: z
    .object({
      kind: z.string(),
      expiresAt: z.string(),
      paymentUrl: z.string().nullable(),
      qrImage: z.string().nullable(),
    })
    .nullable(),
});

export const RegistrationPage = z.object({
  registration: z.object({
    id: z.string(),
    membershipTypeId: z.string(),
    companyName: z.string().nullable(),
    status: z.enum(['draft', 'submitted']),
    createdAt: z.string(),
    answers: Answers.nullable(),
    branchIds: z.array(z.string()),
    renewalAnswers: Answers.nullable(),
    renewalSubmittedAt: z.string().nullable(),
    fileNames: z.record(z.string(), z.string()),
  }),
  review: Review.nullable(),
  form: Form.nullable(),
  renewalForm: Form.nullable(),
  branches: z.array(z.object({ id: z.string(), name: z.string() })),
  locations: z.object({
    capital: z.string(),
    aimags: z.array(z.string()),
    districts: z.record(z.string(), z.array(z.string())),
  }),
  fee: z.object({ joining: z.number(), annual: z.number(), oneTime: z.boolean() }).nullable(),
  bank: z.object({
    bank: z.string(),
    accountNumber: z.string(),
    iban: z.string(),
    accountName: z.string(),
  }),
});

export const RegistrationBody = z.object({
  answers: Answers,
  branchIds: z.array(z.string().trim().min(1).max(200)).max(3).optional(),
});

export type RegistrationBody = z.infer<typeof RegistrationBody>;

export const SentAnswer = z.object({
  registration: z.object({ id: z.string(), status: z.enum(['draft', 'submitted']) }),
});

export const UploadAnswer = z.object({ key: z.string(), name: z.string() });

export const JOB_STATUSES = ['draft', 'published'] as const;

export const EMPLOYMENT_TYPES = [
  'full_time',
  'part_time',
  'contract',
  'internship',
  'temporary',
] as const;

const Text = z.string().trim().max(200).optional();

const Amount = z.number().nonnegative().nullable().optional();

const Lines = z.array(z.string().trim().max(2000)).max(100).optional();

export const CompanyJobInput = z.object({
  title: z.string().trim().min(1).max(200),
  status: z.enum(JOB_STATUSES).optional(),
  companyName: Text,
  location: Text,
  employmentType: z.enum(EMPLOYMENT_TYPES).optional(),
  salaryMin: Amount,
  salaryMax: Amount,
  salaryCurrency: z.string().trim().max(12).optional(),
  salaryNegotiable: z.boolean().optional(),
  deadline: z.iso.date().nullable().optional(),
  summary: z.string().trim().max(2000).optional(),
  description: z.string().trim().max(20_000).optional(),
  responsibilities: Lines,
  requirements: Lines,
  benefits: Lines,
  contactEmail: z.union([z.literal(''), z.email().max(254)]).optional(),
  contactPhone: z.string().trim().max(50).optional(),
});

export const CompanyJob = z.object({
  id: z.string(),
  title: z.string(),
  slug: z.string(),
  status: z.enum(JOB_STATUSES),
  companyName: z.string(),
  companyLogo: z.string(),
  location: z.string(),
  employmentType: z.enum(EMPLOYMENT_TYPES),
  salaryMin: z.number().nullable(),
  salaryMax: z.number().nullable(),
  salaryCurrency: z.string(),
  salaryNegotiable: z.boolean(),
  deadline: z.string().nullable(),
  summary: z.string(),
  description: z.string(),
  responsibilities: z.array(z.string()),
  requirements: z.array(z.string()),
  benefits: z.array(z.string()),
  contactEmail: z.string(),
  contactPhone: z.string(),
  publishedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const CompanyJobsAnswer = z.object({
  items: z.array(CompanyJob.extend({ applicationCount: z.number() })),
});

export const RemovedAnswer = z.object({ id: z.string() });

export const ApplicationsAnswer = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      jobOfferId: z.string(),
      name: z.string(),
      email: z.string(),
      phone: z.string(),
      message: z.string(),
      createdAt: z.string(),
      files: z.array(z.object({ id: z.string(), name: z.string(), url: z.string().nullable() })),
    }),
  ),
});
