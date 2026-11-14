import { type DeliveredEvent, verifyCoreEvent } from '@erxes/plugin-sdk';
import express, { type Router } from 'express';
import { z } from 'zod';
import { config, PLUGIN } from '#/config.ts';
import { core } from '#/core.ts';
import { logger } from '#/logger.ts';
import { INVOICE_REFERENCE, syncInvoice } from '#/modules/bookings/payments.ts';

const PaymentPayload = z.object({
  invoiceId: z.string(),
  reference: z.object({ type: z.string(), id: z.string() }),
});

/** A payment event about a booking's invoice: the invoice is read from core, so order and repeats don't matter. */
export const applyEvent = async (event: DeliveredEvent) => {
  if (!event.data.type.startsWith('core.payment.')) return;

  const payload = PaymentPayload.safeParse(event.data.payload);

  if (!payload.success || payload.data.reference.type !== INVOICE_REFERENCE) return;

  const invoice = await core
    .forOrg(event.organizationId)
    .payments.getInvoice({ id: payload.data.invoiceId });

  await syncInvoice(event.organizationId, invoice);
};

/** `POST /api/events`: core delivers the events the manifest subscribes to, signed with its keys. */
export const eventsRouter = (): Router => {
  const router = express.Router();

  router.post('/events', express.text({ type: '*/*', limit: '256kb' }), async (req, res) => {
    const body = typeof req.body === 'string' ? req.body : '';

    const event = await verifyCoreEvent(req.headers.authorization, body, {
      coreUrl: config.coreUrl,
      plugin: PLUGIN,
    }).catch(() => null);

    if (!event) {
      res.sendStatus(401);

      return;
    }

    try {
      await applyEvent(event);
      res.sendStatus(204);
    } catch (error) {
      // Anything but 2xx makes core deliver it again.
      logger.error({ err: error, eventId: event.id, type: event.data.type }, 'event not applied');
      res.sendStatus(500);
    }
  });

  return router;
};
