import { type DeliveredEvent, verifyCoreEvent, verifyCoreJob } from '@erxes/plugin-sdk';
import express, { type Router } from 'express';
import { z } from 'zod';
import { config, PLUGIN } from '#/config.ts';
import { core, LINK_JOB } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { logger } from '#/logger.ts';
import { INVOICE_REFERENCE, syncInvoice } from '#/modules/bookings/payments.ts';
import { mergeCustomers, refreshCustomer } from '#/modules/customers/sync.ts';
import { linkTyped } from '#/modules/customers/typed.ts';

const PaymentPayload = z.object({
  invoiceId: z.string(),
  referenceType: z.string().nullable(),
});

const MergePayload = z.object({ mergedIds: z.array(z.string()) });

const applyPayment = async (orgId: string, payload: unknown) => {
  const parsed = PaymentPayload.safeParse(payload);

  if (!parsed.success || parsed.data.referenceType !== INVOICE_REFERENCE) return;

  const invoice = await core.forOrg(orgId).payments.getInvoice({ id: parsed.data.invoiceId });

  await syncInvoice(orgId, invoice);
};

/** Brings TMS in line with what an event says changed in core; the record is read from core, so order and repeats don't matter. */
export const applyEvent = async (event: DeliveredEvent) => {
  const orgId = event.organizationId;
  const { type, payload, subjectType, subjectId } = event.data;

  if (type.startsWith('core.payment.')) {
    await applyPayment(orgId, payload);

    return;
  }

  if (subjectType !== 'customer' || !subjectId) return;

  if (type === 'core.customer.merged') {
    const { mergedIds } = MergePayload.parse(payload);

    await withOrg(orgId, (tx) => mergeCustomers(tx, subjectId, mergedIds));

    return;
  }

  if (type === 'core.customer.updated') {
    const customer = await core.forOrg(orgId).customers.get({ id: subjectId });

    await withOrg(orgId, (tx) => refreshCustomer(tx, customer));
  }
};

const options = { coreUrl: config.coreUrl, plugin: PLUGIN };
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

  router.post(`/jobs/${LINK_JOB}`, raw, async (req, res) => {
    const job = await verifyCoreJob(req.headers.authorization, bodyOf(req.body), options).catch(
      () => null,
    );

    if (!job) {
      res.sendStatus(401);

      return;
    }

    try {
      const linked = await linkTyped(job.orgId);

      if (linked) logger.info({ orgId: job.orgId, linked }, 'typed contacts linked to core');

      res.sendStatus(204);
    } catch (error) {
      logger.error({ err: error, jobId: job.jobId, orgId: job.orgId }, 'typed contacts not linked');
      res.sendStatus(500);
    }
  });

  return router;
};
