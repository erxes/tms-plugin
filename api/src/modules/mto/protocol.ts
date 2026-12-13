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

/** Where the member's workspace shows its MTO registration form, for `expiresIn` seconds. */
export const FormSessionAnswer = z.object({ url: z.url(), expiresIn: z.number().int() });

/** MTO's pages a workspace frames: the registration, and the rest for active members only. */
export const MTO_PAGES = [
  'registration',
  'guides',
  'teachers',
  'drivers',
  'chefs',
  'jobs',
  'news',
] as const;

export type MtoPage = (typeof MTO_PAGES)[number];

/** The company's MTO membership: `status` is MTO's staff status, null with no registration. */
export const MembershipAnswer = z.object({
  active: z.boolean(),
  status: z.string().max(100).nullable(),
  validUntil: z.string().max(100).nullable(),
});
