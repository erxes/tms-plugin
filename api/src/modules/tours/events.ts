import type { PluginMember } from '@erxes/plugin-sdk';
import type { Tx } from '#/db/client.ts';
import { publishEvent } from '#/db/outbox.ts';
import { say, sayChanged } from '#/sentences.ts';
import { fitTitle } from './private-content.ts';
import type { TourRow } from './tours.ts';

/** Says on the tour's timeline that it was created or changed, and which fields changed. */
export const announce = (
  tx: Tx,
  member: PluginMember,
  type: 'tms.tour.created' | 'tms.tour.updated',
  tour: TourRow,
  changed: string[] = [],
) => {
  const title = tour.kind === 'private' ? fitTitle(tour.id) : tour.name;

  return publishEvent(tx, {
    orgId: member.orgId,
    type,
    entityType: 'tour',
    entityId: tour.id,
    payload: { tourId: tour.id, code: tour.code, name: title, status: tour.status, changed },
    summary:
      type === 'tms.tour.created'
        ? say('tourCreated', { tour: title })
        : sayChanged(changed, title),
    actorUserId: member.userId,
  });
};
