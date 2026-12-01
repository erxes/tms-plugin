import { passCoreError } from '@erxes/plugin-sdk';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { core, PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { channels } from '#/db/schema/catalog.ts';
import { settings } from '#/db/schema/settings.ts';
import { callsCore, readsCore } from '#/orpc.ts';
import { bookings } from '#/db/schema/bookings.ts';
import { loadChannel } from '../distribution/allocation.ts';
import { found, Id, refuse } from '../shared.ts';
import { BankTransfer, BankTransferRow, sameAccount } from './bankTransfer.ts';
import { settingsOf } from './settings.ts';

// Core keeps the payment accounts (gateways on Settings › Integrations) and the eBarimt configs.
// TMS keeps which ones its bookings use, and the bank account travellers may transfer to: the Tours
// default on the settings row, and a sales channel's own, field by field (no accounts, no config or
// no bank-transfer block: the Tours default).

/** A payment account a traveller can pay through: its name, and the service's (`QPay`). */
const Gateway = z.object({ id: z.string(), name: z.string(), kind: z.string() });

/** The payment accounts a booking offers, in the order to show them. */
export const PaymentGateways = z.array(Gateway);

const EbarimtConfig = z.object({
  id: z.string(),
  name: z.string(),
  isDefault: z.boolean(),
  active: z.boolean(),
});

const Choice = z.object({
  gatewayIds: z.array(z.string()),
  ebarimtId: z.string().nullable(),
  bankTransfer: BankTransferRow.nullable(),
});

type Choice = z.infer<typeof Choice>;

/** What invoices go through: the payment accounts and the eBarimt config. */
type Routing = Pick<Choice, 'gatewayIds' | 'ebarimtId'>;

/** The Tours default, or a sales channel's own with `channelId`. */
const Seller = z.object({ channelId: Id.optional() });

/** Core's active payment accounts, oldest first. A turned-off one takes no payment. */
const activeGateways = async (orgId: string) => {
  const { data } = await core.forOrg(orgId).payments.gateways().catch(passCoreError('payments'));

  return data
    .filter((gateway) => gateway.status === 'active')
    .map((gateway) => ({ id: gateway.id, name: gateway.name, kind: gateway.integrationName }));
};

const ebarimtConfigs = async (orgId: string) => {
  const { data } = await core.forOrg(orgId).ebarimt.configs().catch(passCoreError('ebarimt'));

  return data.map((config) => ({
    id: config.id,
    name: config.name,
    isDefault: config.isDefault,
    active: config.status === 'active',
  }));
};

/** The stored ids core still has, in their order: a removed account or config is passed over. */
const known = <T extends { id: string }>(
  stored: Routing,
  gateways: readonly T[],
  configs: readonly { id: string }[] | null,
) => ({
  gateways: stored.gatewayIds.flatMap((id) => gateways.filter((gateway) => gateway.id === id)),
  ebarimtId:
    stored.ebarimtId && configs?.some((config) => config.id === stored.ebarimtId)
      ? stored.ebarimtId
      : null,
});

/** The seller's stored choice, and the channel's name for its audit entry. */
const storedOf = async (tx: Tx, org: string, channelId: string | undefined) => {
  if (channelId) {
    const channel = await loadChannel(tx, channelId);

    return {
      label: channel.name,
      choice: {
        gatewayIds: channel.paymentGatewayIds,
        ebarimtId: channel.ebarimtId,
        bankTransfer: channel.bankTransfer,
      },
    };
  }

  const row = await settingsOf(tx, org);

  return {
    label: undefined,
    choice: {
      gatewayIds: row.paymentGatewayIds,
      ebarimtId: row.ebarimtId,
      bankTransfer: row.bankTransfer,
    },
  };
};

/** What a booking on the channel (or with none) is paid through: the channel's own, else the Tours default. */
const choiceFor = async (tx: Tx, channelId: string | null): Promise<Routing> => {
  const [tours] = await tx
    .select({ gatewayIds: settings.paymentGatewayIds, ebarimtId: settings.ebarimtId })
    .from(settings);

  const [own] = channelId
    ? await tx
        .select({ gatewayIds: channels.paymentGatewayIds, ebarimtId: channels.ebarimtId })
        .from(channels)
        .where(eq(channels.id, channelId))
    : [];

  return {
    gatewayIds: own?.gatewayIds.length ? own.gatewayIds : (tours?.gatewayIds ?? []),
    ebarimtId: own?.ebarimtId ?? tours?.ebarimtId ?? null,
  };
};

/** The seller's accounts core still has active, in order, else every active one when none is. */
const offeredOf = (stored: Routing, active: z.infer<typeof Gateway>[]) => {
  const { gateways } = known(stored, active, null);

  return { listed: gateways.length > 0, gateways: gateways.length ? gateways : active };
};

/**
 * The payment accounts a booking on the channel (or with none) offers, in order: its seller's that
 * core still has active, or every active one when the seller picked none. Calls core: no
 * transaction open.
 */
export const offeredGateways = async (orgId: string, channelId: string | null) => {
  const [stored, active] = await Promise.all([
    withOrg(orgId, (tx) => choiceFor(tx, channelId)),
    activeGateways(orgId),
  ]);

  return offeredOf(stored, active).gateways;
};

/**
 * The gateway and eBarimt config an invoice for a booking on the channel goes through. `picked` is
 * the account the traveller or member chose, one the booking offers; else the seller's first. Each
 * is left out (core's default) when the seller picked none. Calls core: no transaction open.
 */
export const invoiceRouting = async (
  orgId: string,
  channelId: string | null,
  picked: string | undefined,
) => {
  const stored = await withOrg(orgId, (tx) => choiceFor(tx, channelId));

  const [active, configs] = await Promise.all([
    picked || stored.gatewayIds.length ? activeGateways(orgId) : [],
    stored.ebarimtId ? ebarimtConfigs(orgId) : null,
  ]);

  const offered = offeredOf(stored, active);

  if (picked && !offered.gateways.some((gateway) => gateway.id === picked)) {
    throw refuse('BAD_REQUEST', 'This payment account is not offered for this booking');
  }

  const gatewayId = picked ?? (offered.listed ? offered.gateways[0]?.id : undefined);

  return { gatewayId, ebarimtId: known(stored, [], configs).ebarimtId ?? undefined };
};

/** The organisation's payment accounts and eBarimt configs in core, and which ones the seller uses. */
const payments = readsCore(PERMISSIONS.settingsManage)
  .route({
    summary:
      "List core's active payment accounts and eBarimt configs, and which ones the Tours default or a channel uses",
  })
  .input(Seller)
  .output(
    z.object({
      gateways: z.array(Gateway),
      ebarimtConfigs: z.array(EbarimtConfig),
      ...Choice.shape,
    }),
  )
  .handler(async ({ input, context: { member } }) => {
    const { choice: stored } = await withOrg(member.orgId, (tx) =>
      storedOf(tx, member.orgId, input.channelId),
    );

    const [gateways, configs] = await Promise.all([
      activeGateways(member.orgId),
      ebarimtConfigs(member.orgId),
    ]);

    const shown = known(stored, gateways, configs);

    return {
      gateways,
      ebarimtConfigs: configs,
      gatewayIds: shown.gateways.map((gateway) => gateway.id),
      ebarimtId: shown.ebarimtId,
      bankTransfer: stored.bankTransfer,
    };
  });

const GatewayIds = z
  .array(Id)
  .max(20)
  .refine((ids) => new Set(ids).size === ids.length, 'each payment account once');

/** Refuses an account or config core doesn't have (or has turned off) right now. */
const assertInCore = async (orgId: string, choice: Routing) => {
  const [gateways, configs] = await Promise.all([
    choice.gatewayIds.length ? activeGateways(orgId) : [],
    choice.ebarimtId ? ebarimtConfigs(orgId) : [],
  ]);

  const missing = choice.gatewayIds.find((id) => !gateways.some((gateway) => gateway.id === id));

  if (missing) {
    throw refuse(
      'BAD_REQUEST',
      'That payment account is gone or turned off in Settings › Integrations',
      {},
      { data: { gatewayId: missing } },
    );
  }

  if (choice.ebarimtId && !configs.some((config) => config.id === choice.ebarimtId)) {
    throw refuse('BAD_REQUEST', 'That eBarimt config is gone from Settings › eBarimt');
  }
};

const save = (tx: Tx, channelId: string | undefined, choice: Choice) => {
  const fields = {
    paymentGatewayIds: choice.gatewayIds,
    ebarimtId: choice.ebarimtId,
    bankTransfer: choice.bankTransfer,
  };

  return channelId
    ? tx.update(channels).set(fields).where(eq(channels.id, channelId))
    : tx.update(settings).set(fields);
};

const same = (a: Choice, b: Choice) =>
  a.ebarimtId === b.ebarimtId &&
  a.gatewayIds.join() === b.gatewayIds.join() &&
  sameAccount(a.bankTransfer, b.bankTransfer);

/**
 * Sets the payment accounts (in the order travellers see them), the eBarimt config and the bank
 * account travellers may transfer to, of the Tours default or of a sales channel with `channelId`:
 * none for a channel means the Tours default.
 * Core is asked first, outside the transaction that writes the audit entry.
 */
const setPayments = callsCore(PERMISSIONS.settingsManage)
  .route({
    summary:
      'Set the payment accounts in order, eBarimt config and bank account of the Tours default or a channel; writes audit',
  })
  .input(
    Seller.extend({
      gatewayIds: GatewayIds,
      ebarimtId: Id.nullable(),
      bankTransfer: BankTransfer.nullable(),
    }),
  )
  .output(Choice)
  .handler(async ({ input: { channelId, ...choice }, context: { member } }) => {
    await assertInCore(member.orgId, choice);

    return withOrg(member.orgId, async (tx) => {
      const { choice: before, label } = await storedOf(tx, member.orgId, channelId);

      if (same(before, choice)) return choice;

      await save(tx, channelId, choice);
      await recordAudit(tx, {
        orgId: member.orgId,
        userId: member.userId,
        action: channelId ? 'tms.channel.payments_changed' : 'tms.settings.payments_changed',
        targetType: channelId ? 'channel' : 'settings',
        targetId: channelId ?? 'tms',
        targetLabel: label,
        changes: { before, after: choice },
      });

      return choice;
    });
  });

/** The payment accounts the booking can be paid through, in order: its channel's or the Tours default. */
export const bookingGateways = readsCore(PERMISSIONS.paymentManage)
  .route({
    summary:
      "List the active payment accounts a booking can be paid through, in order: its channel's or the Tours default",
  })
  .input(z.object({ bookingId: Id }))
  .output(PaymentGateways)
  .handler(async ({ input, context: { member } }) => {
    const booking = await withOrg(member.orgId, async (tx) =>
      found(
        (
          await tx
            .select({ channelId: bookings.channelId })
            .from(bookings)
            .where(eq(bookings.id, input.bookingId))
        )[0],
        'No such booking',
      ),
    );

    return offeredGateways(member.orgId, booking.channelId);
  });

export const paymentSettingsProcedures = { payments, setPayments };
