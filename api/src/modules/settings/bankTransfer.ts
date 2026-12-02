import { MongolianBankCode, mongolianBank } from '@erxes/core-contract/mongolianBanks';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { channels } from '#/db/schema/catalog.ts';
import { settings } from '#/db/schema/settings.ts';
import type { BankTransferAccount } from '#/db/table.ts';

// The seller's own bank account travellers transfer to: the Tours default on the settings row, or a
// sales channel's own (null: the Tours default). Erxes moves no money: staff record the payment
// once it arrives (`payments.record`).

/** The bank-transfer block as stored: off, or any field empty, and it is offered nowhere. */
export const BankTransferRow = z.object({
  offered: z.boolean(),
  bankCode: z.string().nullable(),
  accountNumber: z.string(),
  recipient: z.string(),
}) satisfies z.ZodType<BankTransferAccount>;

/** The block as a member sets it: the bank from core's list, and every field while it is offered. */
export const BankTransfer = z
  .object({
    offered: z.boolean(),
    bankCode: MongolianBankCode.nullable(),
    accountNumber: z.string().trim().max(30).regex(/^\d*$/, 'digits only'),
    recipient: z.string().trim().max(120),
  })
  .refine(
    (account) =>
      !account.offered || Boolean(account.bankCode && account.accountNumber && account.recipient),
    'Pick the bank and fill in the account number and recipient to offer bank transfer',
  );

type Stored = BankTransferAccount | null;

/** Field by field: Postgres keeps a jsonb object's keys in its own order. */
export const sameAccount = (a: Stored, b: Stored) =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.offered === b.offered &&
    a.bankCode === b.bankCode &&
    a.accountNumber === b.accountNumber &&
    a.recipient === b.recipient);

/** What a traveller transfers to: the bank by its code and both its names, the account and its holder. */
export const BankTransferOption = z.object({
  bankCode: z.string(),
  bankName: z.string(),
  bankNameMn: z.string(),
  accountNumber: z.string(),
  recipient: z.string(),
});

const optionOf = (account: BankTransferAccount | null | undefined) => {
  const bank = account?.bankCode ? mongolianBank(account.bankCode) : undefined;

  if (!account?.offered || !bank || !account.accountNumber || !account.recipient) return null;

  return {
    bankCode: bank.code,
    bankName: bank.name,
    bankNameMn: bank.nameMn,
    accountNumber: account.accountNumber,
    recipient: account.recipient,
  };
};

/**
 * The account a booking on the channel (or with none) is transferred to: the channel's own, else
 * the Tours default; null when that one is off or incomplete.
 */
export const bankTransferFor = async (tx: Tx, channelId: string | null) => {
  const [tours] = await tx.select({ account: settings.bankTransfer }).from(settings);

  const [own] = channelId
    ? await tx
        .select({ account: channels.bankTransfer })
        .from(channels)
        .where(eq(channels.id, channelId))
    : [];

  return optionOf(own?.account ?? tours?.account);
};
