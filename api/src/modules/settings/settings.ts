import { getTableColumns, sql } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { type Permission, PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { CONTENT_LANGUAGES, PASSENGER_DETAILS } from '#/db/schema/catalog.ts';
import { settings } from '#/db/schema/settings.ts';
import { TimeZone } from '#/lib/days.ts';
import { reads, signedIn, writes } from '#/orpc.ts';
import { FEATURES, missingFeatures } from '../tiers.ts';
import { NoticeRules, rulesOf } from '../notifications/notices.ts';
import {
  CancellationPolicy,
  conflict,
  Currency,
  found,
  Language,
  PaymentTerms,
} from '../shared.ts';

const { orgId, id, createdAt, updatedAt, ...columns } = getTableColumns(settings);

const Lines = z
  .array(z.string().trim().min(1).max(120))
  .max(30)
  .refine(
    (lines) => new Set(lines.map((line) => line.toLowerCase())).size === lines.length,
    'each line once',
  );

const Settings = createSelectSchema(settings, {
  defaultCancellationPolicy: CancellationPolicy,
  notifications: NoticeRules,
  paymentTerms: PaymentTerms,
}).pick({
  bookingPrefix: true,
  nextBookingNumber: true,
  holdMinutes: true,
  salesCloseHours: true,
  paymentTerms: true,
  cancelUnpaidAfterDays: true,
  confirmNeedsDeposit: true,
  infantsTakeSeats: true,
  waitlistAutoOffer: true,
  waitlistOfferHours: true,
  confirmNeedsDetails: true,
  readinessChecklist: true,
  bookingCancelReasons: true,
  departureCancelReasons: true,
  defaultCurrency: true,
  contentLanguage: true,
  timezone: true,
  defaultCancellationPolicy: true,
  notifications: true,
  languages: true,
});

/** The organisation's settings row, made on first use. Row-level security shows only its own. */
export const settingsOf = async (tx: Tx, org: string) => {
  await tx.insert(settings).values({ orgId: org }).onConflictDoNothing();

  return found((await tx.select(columns).from(settings))[0], 'No settings');
};

/** Whether a new infant passenger takes a seat; on until the organisation turns it off. */
export const infantsTakeSeatsOf = async (tx: Tx) =>
  (await tx.select({ on: settings.infantsTakeSeats }).from(settings))[0]?.on ?? true;

/** The language new tours are written in and notifications to the team and travellers read in. */
export const contentLanguageOf = async (tx: Tx) =>
  (await tx.select({ language: settings.contentLanguage }).from(settings))[0]?.language ?? 'mn';

export const timezoneOf = async (tx: Tx) =>
  (await tx.select({ timezone: settings.timezone }).from(settings))[0]?.timezone ?? 'UTC';

/** `TB-000042`: the counter row is locked until the booking commits, so numbers never repeat. */
export const nextBookingNumber = async (tx: Tx, org: string) => {
  await settingsOf(tx, org);

  const [row] = await tx
    .update(settings)
    .set({ nextBookingNumber: sql`${settings.nextBookingNumber} + 1` })
    .returning({
      prefix: settings.bookingPrefix,
      number: sql<number>`${settings.nextBookingNumber} - 1`,
    });

  const counter = found(row, 'No settings');

  return `${counter.prefix}-${String(counter.number).padStart(6, '0')}`;
};

const shown = <T extends { notifications: unknown }>(row: T) => ({
  ...row,
  notifications: rulesOf(row.notifications),
});

const get = reads(PERMISSIONS.view)
  .route({
    summary:
      "Get the organisation's TMS settings: booking numbers, hold minutes, sales-close hours, payment terms, time zone, notices",
  })
  .output(Settings)
  .handler(async ({ context: { tx, member } }) => shown(await settingsOf(tx, member.orgId)));

const update = writes(PERMISSIONS.settingsManage)
  .route({
    summary:
      'Change TMS settings (hold in minutes, sales close in hours, IANA time zone, translation languages); booking numbers only go up; writes audit',
  })
  .input(
    z.object({
      bookingPrefix: z
        .string()
        .trim()
        .regex(/^[A-Z0-9]{1,10}$/, 'up to 10 capital letters or digits')
        .optional(),
      nextBookingNumber: z.int().min(1).max(999_999_999).optional(),
      holdMinutes: z
        .int()
        .min(1)
        .max(60 * 24 * 14)
        .optional(),
      salesCloseHours: z
        .int()
        .min(1)
        .max(24 * 90)
        .nullable()
        .optional(),
      paymentTerms: PaymentTerms.optional(),
      cancelUnpaidAfterDays: z.int().min(1).max(365).nullable().optional(),
      confirmNeedsDeposit: z.boolean().optional(),
      /** New infant passengers take a seat. Turning it off frees no seat already taken. */
      infantsTakeSeats: z.boolean().optional(),
      waitlistAutoOffer: z.boolean().optional(),
      waitlistOfferHours: z
        .int()
        .min(1)
        .max(24 * 14)
        .optional(),
      confirmNeedsDetails: z
        .array(z.enum(PASSENGER_DETAILS))
        .max(PASSENGER_DETAILS.length)
        .optional(),
      readinessChecklist: Lines.optional(),
      bookingCancelReasons: Lines.optional(),
      departureCancelReasons: Lines.optional(),
      defaultCurrency: Currency.nullable().optional(),
      /** The language new tours are written in; existing tours keep theirs. */
      contentLanguage: z.enum(CONTENT_LANGUAGES).optional(),
      timezone: TimeZone.optional(),
      defaultCancellationPolicy: CancellationPolicy.optional(),
      notifications: NoticeRules.optional(),
      /** The languages tours are translated into besides the one they are written in. */
      languages: z
        .array(Language)
        .max(20)
        .refine((codes) => new Set(codes).size === codes.length, 'each language once')
        .optional(),
    }),
  )
  .output(Settings)
  .handler(async ({ input, context: { tx, member } }) => {
    await settingsOf(tx, member.orgId);

    const before = found((await tx.select(columns).from(settings).for('update'))[0], 'No settings');

    if (
      input.nextBookingNumber !== undefined &&
      input.nextBookingNumber < before.nextBookingNumber
    ) {
      throw conflict('Numbers below {{lowest}} may be taken, so the next number can only go up', {
        lowest: before.nextBookingNumber,
      });
    }

    // An edit that sends nothing changes nothing.
    if (!Object.keys(input).length) return shown(before);

    const [saved] = await tx.update(settings).set(input).returning(columns);

    await recordAudit(tx, {
      orgId: member.orgId,
      userId: member.userId,
      action: 'tms.settings.updated',
      targetType: 'settings',
      targetId: 'tms',
      changes: { before, after: input },
    });

    return shown(found(saved, 'No settings'));
  });

/**
 * Who is signed in, which TMS actions they hold and which features their plan lacks (each with the
 * tier that adds it), so the UI hides what the API would refuse.
 */
const me = signedIn([], false)
  .route({
    summary: 'Get the signed-in member, the TMS actions they hold, and whether they are read-only',
  })
  .output(
    z.object({
      userId: z.string(),
      permissions: z.array(z.string()),
      readOnly: z.boolean(),
      outOfPlan: z.partialRecord(z.enum(FEATURES), z.enum(['plus', 'pro'])),
    }),
  )
  .handler(({ context: { member } }) => ({
    userId: member.userId,
    permissions: Object.values(PERMISSIONS).filter((action: Permission) => member.can(action)),
    readOnly: !member.canChange(),
    outOfPlan: missingFeatures(member),
  }));

export const settingsProcedures = { get, update, me };
