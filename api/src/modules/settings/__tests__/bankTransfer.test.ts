import { describe, expect, it } from 'vite-plus/test';
import { auditOf, clientAs, newOrg } from '#/test/helpers.ts';

const KHAN = {
  offered: true,
  bankCode: '050000',
  accountNumber: '5012345678',
  recipient: 'Tal Tours',
};

const NONE = { gatewayIds: [], ebarimtId: null };

describe('the bank-transfer account on Settings › Payments', () => {
  it('saves the Tours default and records the change once', async () => {
    const org = newOrg();
    const client = clientAs(org);

    await client.settings.setPayments({ ...NONE, bankTransfer: KHAN });
    await client.settings.setPayments({ ...NONE, bankTransfer: KHAN });

    await expect(client.settings.payments({})).resolves.toMatchObject({ bankTransfer: KHAN });
    expect(
      (await auditOf(org)).filter((entry) => entry.action === 'tms.settings.payments_changed'),
    ).toHaveLength(1);
  });

  it('refuses a bank not on core’s list, and an account number with letters', async () => {
    const client = clientAs(newOrg());

    await expect(
      client.settings.setPayments({ ...NONE, bankTransfer: { ...KHAN, bankCode: '999999' } }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      client.settings.setPayments({ ...NONE, bankTransfer: { ...KHAN, accountNumber: '50-ab' } }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(client.settings.payments({})).resolves.toMatchObject({ bankTransfer: null });
  });

  it('needs the bank, the account number and the recipient to offer it, and none of them while off', async () => {
    const client = clientAs(newOrg());

    for (const missing of [
      { bankCode: null },
      { accountNumber: '' },
      { recipient: '  ' },
    ] as const) {
      await expect(
        client.settings.setPayments({ ...NONE, bankTransfer: { ...KHAN, ...missing } }),
      ).rejects.toMatchObject({ status: 400 });
    }

    const draft = { offered: false, bankCode: null, accountNumber: '501', recipient: '' };

    await expect(client.settings.setPayments({ ...NONE, bankTransfer: draft })).resolves.toEqual({
      ...NONE,
      bankTransfer: draft,
    });
  });

  it('gives a channel its own account, which wins over the Tours default until it is cleared', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const channel = await client.channels.create({ name: 'Website', kind: 'website' });
    const own = { ...KHAN, bankCode: '150000', recipient: 'Tal Tours online' };

    await client.settings.setPayments({ ...NONE, bankTransfer: KHAN });
    await expect(client.settings.payments({ channelId: channel.id })).resolves.toMatchObject({
      bankTransfer: null,
    });

    await client.settings.setPayments({ channelId: channel.id, ...NONE, bankTransfer: own });
    await expect(client.settings.payments({ channelId: channel.id })).resolves.toMatchObject({
      bankTransfer: own,
    });
    await expect(client.settings.payments({})).resolves.toMatchObject({ bankTransfer: KHAN });
    expect(
      (await auditOf(org)).some(
        (entry) =>
          entry.action === 'tms.channel.payments_changed' && entry.target_id === channel.id,
      ),
    ).toBe(true);

    await client.settings.setPayments({ channelId: channel.id, ...NONE, bankTransfer: null });
    await expect(client.settings.payments({ channelId: channel.id })).resolves.toMatchObject({
      bankTransfer: null,
    });
  });

  it('keeps each organisation’s account to itself', async () => {
    const client = clientAs(newOrg());

    await client.settings.setPayments({ ...NONE, bankTransfer: KHAN });

    await expect(clientAs(newOrg()).settings.payments({})).resolves.toMatchObject({
      bankTransfer: null,
    });
  });
});
