import type { PluginMember } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import type { z } from 'zod';
import { withOrg } from '#/db/client.ts';
import { logger } from '#/logger.ts';
import { MtoError, mtoCalls } from './client.ts';
import { readLink, savedCode } from './link.ts';
import type { MembershipAnswer } from './protocol.ts';

type Membership = z.infer<typeof MembershipAnswer>;

const MEMBERSHIP_TTL = 5 * 60_000;

const NONE: Membership = { active: false, status: null, validUntil: null };

/** MTO's answers that the saved code no longer links the company: not a member. */
const UNLINKED = new Set(['NOT_CONNECTED', 'INVALID_CODE']);

/** Per organisation: MTO's last answer (null before one) and when MTO was last asked. */
const known = new Map<string, { answered: Membership | null; at: number }>();

const asked = async (orgId: string) => {
  const link = await withOrg(orgId, readLink);

  if (!link) return NONE;

  return mtoCalls.membership(await savedCode(orgId, link.secretId)).catch((error: unknown) => {
    if (error instanceof MtoError && UNLINKED.has(error.code)) return NONE;

    throw error;
  });
};

/**
 * The company's MTO membership, asked of MTO at most every five minutes. With no link it is not a
 * member; while MTO does not answer it is MTO's last answer, or not a member before one.
 */
export const membershipOf = async (orgId: string): Promise<Membership> => {
  const last = known.get(orgId);

  if (last && Date.now() - last.at < MEMBERSHIP_TTL) return last.answered ?? NONE;

  try {
    const answered = await asked(orgId);

    known.set(orgId, { answered, at: Date.now() });

    return answered;
  } catch (error) {
    logger.warn({ err: error, orgId }, 'MTO did not answer the membership: using the last answer');
    known.set(orgId, { answered: last?.answered ?? null, at: Date.now() });

    return last?.answered ?? NONE;
  }
};

/** A new or removed code changes the membership: ask MTO again on the next call. */
export const forgetMembership = (orgId: string) => {
  known.delete(orgId);
};

/**
 * On SaaS with TMS on the lowest tier (erxes.io's Free, new.erxes.io's Starter) or none, only an
 * active MTO membership opens TMS.
 */
const lowestOnSaas = (member: PluginMember) =>
  member.saas && (member.tier === 'free' || member.tier === 'starter' || member.tier === null);

/** Whether TMS outside MTO's pages is locked for the member's company. */
export const lockedFor = async (member: PluginMember) =>
  lowestOnSaas(member) && !(await membershipOf(member.orgId)).active;

const MEMBERSHIP_REQUIRED = 'Unlock it with an active MTO membership, or a paid TMS plan';

export const membershipRequired = () =>
  new ORPCError('MEMBERSHIP_REQUIRED', {
    status: 402,
    message: MEMBERSHIP_REQUIRED,
    data: { reason: MEMBERSHIP_REQUIRED, params: {} },
  });
