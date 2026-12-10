import { type DeliveredEvent, verifyCoreEvent, verifyCoreJob } from '@erxes/plugin-sdk';
import express, { type Router } from 'express';
import { z } from 'zod';
import { config, PLUGIN } from '#/config.ts';
import {
  CANCEL_OVERDUE_JOB,
  WAITLIST_JOB,
  CLOSE_INVOICES_JOB,
  core,
  LINK_JOB,
  MTO_PUSH_JOB,
  NOTIFY_JOB,
  REMIND_JOB,
  unlessGone,
} from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { logger } from '#/logger.ts';
import { closeInvoices } from '#/modules/bookings/close.ts';
import { INVOICE_REFERENCE, syncInvoice } from '#/modules/bookings/payments.ts';
import { dropCustomer, mergeCustomers, refreshCustomer } from '#/modules/customers/sync.ts';
import { linkAll } from '#/modules/link.ts';
import { pushMto } from '#/modules/mto/sync.ts';
import { cancelOverdue } from '#/modules/bookings/overdue.ts';
import { offerWaitlists } from '#/modules/waitlist/offers.ts';
import { sendReminders } from '#/modules/notifications/reminders.ts';
import { sendNotices } from '#/modules/notifications/send.ts';
import {
  dropCompany,
  mergeSuppliers,
  refreshSupplier,
  supplierOfCompany,
} from '#/modules/suppliers/sync.ts';
import { refreshSupplierFollowUps } from '#/modules/suppliers/follow-up-job.ts';
import { refreshTour } from '#/modules/tours/sync.ts';

const PaymentPayload = z.object({
  invoiceId: z.string(),
  referenceType: z.string().nullable(),
});

const MergePayload = z.object({ mergedIds: z.array(z.string()) });

const applyPayment = async (orgId: string, payload: unknown) => {
  const parsed = PaymentPayload.safeParse(payload);

  if (!parsed.success || parsed.data.referenceType !== INVOICE_REFERENCE) return;

  const invoice = await unlessGone(
    core.forOrg(orgId).payments.getInvoice({ id: parsed.data.invoiceId }),
  );

  if (invoice) await syncInvoice(orgId, invoice);
};

const updateSupplier = async (orgId: string, companyId: string) => {
  const company = await unlessGone(core.forOrg(orgId).companies.get({ id: companyId }));

  if (company) await withOrg(orgId, (tx) => refreshSupplier(tx, company));
};

type Data = DeliveredEvent['data'];

type Handler = (orgId: string, data: Data) => Promise<unknown>;

const HANDLERS = new Map<string, Handler>([
  ['core.product.updated', async (orgId, { entityId }) => entityId && refreshTour(orgId, entityId)],
  [
    'core.customer.merged',
    async (orgId, { subjectId, payload }) =>
      subjectId &&
      withOrg(orgId, (tx) => mergeCustomers(tx, subjectId, MergePayload.parse(payload).mergedIds)),
  ],
  [
    'core.customer.updated',
    async (orgId, { subjectId }) => {
      if (!subjectId) return;

      const customer = await unlessGone(core.forOrg(orgId).customers.get({ id: subjectId }));

      if (customer) await withOrg(orgId, (tx) => refreshCustomer(tx, customer));
    },
  ],
  [
    'core.customer.deleted',
    async (orgId, { subjectId }) =>
      subjectId && withOrg(orgId, (tx) => dropCustomer(tx, subjectId)),
  ],
  [
    'core.company.deleted',
    async (orgId, { subjectId }) => subjectId && withOrg(orgId, (tx) => dropCompany(tx, subjectId)),
  ],
  [
    'core.company.merged',
    async (orgId, { subjectId, payload }) => {
      if (!subjectId) return;

      const { mergedIds } = MergePayload.parse(payload);

      if (await withOrg(orgId, (tx) => mergeSuppliers(tx, subjectId, mergedIds))) {
        await updateSupplier(orgId, subjectId);
      }
    },
  ],
  [
    'core.company.updated',
    async (orgId, { subjectId }) => {
      if (subjectId && (await withOrg(orgId, (tx) => supplierOfCompany(tx, subjectId)))) {
        await updateSupplier(orgId, subjectId);
      }
    },
  ],
]);

/**
 * Brings TMS in line with what an event says changed in core; the record is read from core, so
 * order and repeats don't matter, and an event about a record core has since deleted does nothing.
 */
export const applyEvent = async (event: DeliveredEvent) => {
  const orgId = event.organizationId;
  const { type, payload } = event.data;

  if (type.startsWith('core.payment.')) {
    await applyPayment(orgId, payload);

    return;
  }

  await HANDLERS.get(type)?.(orgId, event.data);
};

const options = { coreUrl: config.coreUrl, plugin: PLUGIN };

/** The manifest's jobs: what each does for an organisation, and how many things it did. */
const JOBS: Record<string, (orgId: string, payload: Record<string, unknown>) => Promise<number>> = {
  [LINK_JOB]: linkAll,
  [CLOSE_INVOICES_JOB]: closeInvoices,
  [NOTIFY_JOB]: sendNotices,
  [REMIND_JOB]: async (orgId) =>
    (await sendReminders(orgId)) + (await refreshSupplierFollowUps(orgId)),
  [CANCEL_OVERDUE_JOB]: cancelOverdue,
  [WAITLIST_JOB]: offerWaitlists,
  [MTO_PUSH_JOB]: pushMto,
};

const raw = express.text({ type: '*/*', limit: '256kb' });
const bodyOf = (body: unknown) => (typeof body === 'string' ? body : '');

/** `POST /api/events` and `POST /api/jobs/<name>`: what core delivers, signed with its keys. Anything but 2xx is delivered again. */
export const eventsRouter = (): Router => {
  const router = express.Router();

  router.post('/events', raw, async (req, res) => {
    const event = await verifyCoreEvent(req.headers.authorization, bodyOf(req.body), options).catch(
      () => null,
    );

    if (!event) {
      res.sendStatus(401);

      return;
    }

    try {
      await applyEvent(event);
      res.sendStatus(204);
    } catch (error) {
      logger.error({ err: error, eventId: event.id, type: event.data.type }, 'event not applied');
      res.sendStatus(500);
    }
  });

  for (const [name, run] of Object.entries(JOBS)) {
    router.post(`/jobs/${name}`, raw, async (req, res) => {
      const job = await verifyCoreJob(req.headers.authorization, bodyOf(req.body), options).catch(
        () => null,
      );

      if (!job) {
        res.sendStatus(401);

        return;
      }

      try {
        const done = await run(job.orgId, job.payload);

        if (done) logger.info({ orgId: job.orgId, job: name, done }, 'job done');

        res.sendStatus(204);
      } catch (error) {
        logger.error({ err: error, jobId: job.jobId, orgId: job.orgId, job: name }, 'job failed');
        res.sendStatus(500);
      }
    });
  }

  return router;
};
