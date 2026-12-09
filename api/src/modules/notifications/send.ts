import { and, eq, isNotNull } from 'drizzle-orm';
import { z } from 'zod';
import { PLUGIN } from '#/config.ts';
import { core } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { staffUserOf } from '#/db/outbox.ts';
import { bookings } from '#/db/schema/bookings.ts';
import { assignments, resources } from '#/db/schema/operations.ts';
import { inOrder } from '#/lib/sequence.ts';
import { logger } from '#/logger.ts';
import { type Message, messageOf, NoticeEvent } from './messages.ts';
import {
  type NoticeKey,
  type NoticeRule,
  noticesFor,
  responsibleOf,
  tellsTravellers,
} from './notices.ts';
import { savedRules } from './queue.ts';
import { contentLanguageOf } from '../settings/settings.ts';
import { type NoticeWords, noticeWords } from './words.ts';
import {
  refused,
  type TravellerMessage,
  tellTravellers,
  travellerMessageOf,
} from './travellers.ts';

const MAX_RECIPIENTS = 500;

const PersonFacts = z.object({
  assigneeUserId: z.string().nullable().optional(),
  userId: z.string().nullable().optional(),
});

const crewOf = async (tx: Tx, departureId: string) =>
  (
    await tx
      .selectDistinct({ userId: resources.userId })
      .from(assignments)
      .innerJoin(resources, eq(resources.id, assignments.resourceId))
      .where(and(eq(assignments.departureId, departureId), isNotNull(resources.userId)))
  ).flatMap((row) => (row.userId ? [row.userId] : []));

const bookerOf = async (tx: Tx, bookingId: string) => {
  const [row] = await tx
    .select({ createdBy: bookings.createdBy })
    .from(bookings)
    .where(eq(bookings.id, bookingId));

  const user = staffUserOf(row?.createdBy);

  return user ? [user] : [];
};

const responsiblePeople = async (
  tx: Tx,
  notice: NoticeKey,
  event: NoticeEvent,
  message: Message,
) => {
  const facts = PersonFacts.parse(event.payload);

  switch (responsibleOf(notice)) {
    case 'booker':
      return message.bookingId ? bookerOf(tx, message.bookingId) : [];
    case 'crew':
      return crewOf(tx, message.departureId);
    case 'assignee':
      return facts.assigneeUserId ? [facts.assigneeUserId] : [];
    case 'assigned':
      return facts.userId ? [facts.userId] : [];
    default:
      return [];
  }
};

interface Due {
  notice: NoticeKey;
  rule: NoticeRule;
  message: Message;
  people: string[];
}

interface TravellersDue {
  notice: NoticeKey;
  rule: NoticeRule;
  message: TravellerMessage;
}

const travellersDue = async (tx: Tx, rule: NoticeRule, event: NoticeEvent, words: NoticeWords) => {
  if (!rule.travellerOn || !tellsTravellers(rule.notice)) return [];

  const message = await travellerMessageOf(tx, rule.notice, event, words);

  return message?.recipients.length ? [{ notice: rule.notice, rule, message }] : [];
};

const dueNotices = (orgId: string, event: NoticeEvent, notices: NoticeKey[]) =>
  withOrg(orgId, async (tx) => {
    const rules = await savedRules(tx);
    // Core keeps no language for a member or a customer: everyone gets the organisation's.
    const words = noticeWords(await contentLanguageOf(tx));
    const due: Due[] = [];
    const travellers: TravellersDue[] = [];

    await inOrder(notices, async (notice) => {
      const rule = rules.find((row) => row.notice === notice);

      if (!rule) return;

      travellers.push(...(await travellersDue(tx, rule, event, words)));

      const message = rule.on ? await messageOf(tx, notice, event, words) : null;

      if (!message) return;

      const people = rule.responsible ? await responsiblePeople(tx, notice, event, message) : [];

      due.push({ notice, rule, message, people });
    });

    return { due, travellers };
  });

const PAGE = 100;

const activeMembers = async (
  orgId: string,
  query: { ids?: string; role?: string },
  cursor?: string,
  found: string[] = [],
): Promise<string[]> => {
  const page = await core
    .forOrg(orgId)
    .users.list({ ...query, isActive: true, limit: PAGE, cursor });

  const all = [...found, ...page.data.map((user) => user.id)];
  const next = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;

  return next && all.length < MAX_RECIPIENTS ? activeMembers(orgId, query, next, all) : all;
};

const chunks = (ids: string[]) =>
  Array.from({ length: Math.ceil(ids.length / PAGE) }, (_, index) =>
    ids.slice(index * PAGE, (index + 1) * PAGE),
  );

const recipientsOf = async (orgId: string, { rule, people }: Due) => {
  const named = [...new Set([...rule.userIds, ...people])];

  const groups = await Promise.all([
    ...chunks(named).map((ids) => activeMembers(orgId, { ids: ids.join(',') })),
    ...rule.roles.map((role) => activeMembers(orgId, { role })),
  ]);

  return [...new Set(groups.flat())].slice(0, MAX_RECIPIENTS);
};

const send = async (orgId: string, event: NoticeEvent, due: Due) => {
  const userIds = await recipientsOf(orgId, due);

  if (!userIds.length) return 0;

  const actor = staffUserOf(event.actorUserId);
  const { message } = due;

  const entity = message.bookingId
    ? { entityType: `${PLUGIN}.booking`, entityId: message.bookingId }
    : { entityType: `${PLUGIN}.departure`, entityId: message.departureId };

  const { created } = await core.forOrg(orgId).notifications.create({
    userIds,
    kind: due.notice,
    title: message.title.slice(0, 200),
    body: message.body?.slice(0, 2000),
    link: `/${PLUGIN}/${message.path}`,
    dedupeKey: message.dedupeKey,
    ...entity,
    ...(actor ? { actorUserId: actor } : {}),
  });

  return created;
};

export const sendNotices = async (orgId: string, payload: Record<string, unknown>) => {
  const event = NoticeEvent.parse(payload);
  const notices = noticesFor(event.type, event.payload);

  if (!notices.length) return 0;

  const { due, travellers } = await dueNotices(orgId, event, notices);
  let sent = 0;

  const skipRefused = (notice: NoticeKey) => (error: unknown) => {
    if (!refused(error)) throw error;

    logger.warn({ err: error, orgId, notice }, 'core refused the notification');

    return 0;
  };

  await inOrder(due, async (item) => {
    sent += await send(orgId, event, item).catch(skipRefused(item.notice));
  });
  await inOrder(travellers, async ({ notice, rule, message }) => {
    sent += await tellTravellers(orgId, notice, message, rule.travellerChannels).catch(
      skipRefused(notice),
    );
  });

  return sent;
};
