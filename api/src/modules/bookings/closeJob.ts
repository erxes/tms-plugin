import { enqueueJob } from '@erxes/plugin-sdk';
import { CLOSE_INVOICES_JOB } from '#/core.ts';
import type { Tx } from '#/db/client.ts';

/** Core closes the booking's open invoices once this transaction commits. */
export const queueClosing = (tx: Tx, orgId: string, bookingId: string, key = bookingId) =>
  enqueueJob(tx, {
    orgId,
    name: CLOSE_INVOICES_JOB,
    payload: { bookingId },
    dedupeKey: `${CLOSE_INVOICES_JOB}:${key}`,
  });
