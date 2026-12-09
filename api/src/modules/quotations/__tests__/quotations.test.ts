import { DrizzleQueryError, eq } from 'drizzle-orm';
import { DatabaseError } from 'pg';
import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { quotationLines, quotations } from '#/db/schema/sales.ts';
import { runLinkJob, serveApi } from '#/test/core-http.ts';
import { auditOf, clientAs, daysFromNow, newOrg } from '#/test/helpers.ts';
import { enquiryFor, pricedDraft } from '#/test/sales.ts';

serveApi();

/** The constraint a failed write broke, or the error when it wasn't a constraint. */
const brokenRule = async (write: () => Promise<unknown>) => {
  const error: unknown = await write().then(
    () => null,
    (failure: unknown) => failure,
  );

  const cause = error instanceof DrizzleQueryError ? error.cause : error;

  return cause instanceof DatabaseError ? cause.constraint : error;
};

// ₮450,000.00 of camp nights and $30.00 of permits at 3450 ₮ per dollar, then 20% on top.
const COST = 45_000_000 + 10_350_000;
const PRICE = 66_420_000;

describe('preparing a quotation', () => {
  it('prices the lines exactly in the selling currency and adds the markup', async () => {
    const client = clientAs(newOrg());
    const enquiry = await enquiryFor(client);
    const { draft } = await pricedDraft(client, enquiry.id);

    expect(draft).toMatchObject({
      option: 1,
      version: 1,
      status: 'draft',
      currency: 'MNT',
      adults: 2,
      children: 1,
      costTotal: COST,
      sellingTotal: PRICE,
      marginPercent: '16.67',
      costsHidden: false,
    });
    expect(draft.lines.map((line) => [line.kind, line.exchangeRate, line.costInSelling])).toEqual([
      ['supplier', '1.00000000', 45_000_000],
      ['additional', '3450.00000000', 10_350_000],
    ]);
    expect(draft.days).toHaveLength(4);
    await expect(client.enquiries.get({ id: enquiry.id })).resolves.toMatchObject({
      status: 'in_progress',
    });
  });

  it('keeps a line in another currency waiting for its rate, and never looks one up', async () => {
    const client = clientAs(newOrg());
    const enquiry = await enquiryFor(client);
    const draft = await client.quotations.create({ enquiryId: enquiry.id });

    const saved = await client.quotations.saveLines({
      id: draft.id,
      lines: [{ kind: 'additional', quantity: '1', unitCost: 100, currency: 'EUR' }],
    });

    expect(saved).toMatchObject({ missingRates: 1, costTotal: 0 });
    expect(saved.lines).toMatchObject([{ exchangeRate: null, costInSelling: null, unitCost: 100 }]);
    await expect(
      client.quotations.saveLines({
        id: draft.id,
        lines: [{ kind: 'supplier', quantity: '1', unitCost: 100, currency: 'MNT' }],
      }),
    ).rejects.toThrow('Line 1: a supplier line names its supplier');
  });

  it('changes the selling currency keeping every line’s own amount, and issues once each has a rate', async () => {
    const client = clientAs(newOrg());
    const enquiry = await enquiryFor(client);
    const { draft } = await pricedDraft(client, enquiry.id);

    await client.quotations.issue({ id: draft.id });

    const v2 = await client.quotations.revise({ id: draft.id });
    const inDollars = await client.quotations.update({ id: v2.id, currency: 'USD' });

    // The camp nights stay ₮150,000.00 each and wait for a rate; the permits are dollars already.
    expect(
      inDollars.lines.map((line) => [
        line.currency,
        line.unitCost,
        line.exchangeRate,
        line.costInSelling,
      ]),
    ).toEqual([
      ['MNT', 15_000_000, null, null],
      ['USD', 1_000, '1.00000000', 3_000],
    ]);
    expect(inDollars).toMatchObject({ missingRates: 1, costTotal: 3_000 });
    await expect(client.quotations.issue({ id: v2.id })).rejects.toThrow(
      'Give lines 1 their rate into USD before issuing: no rate is looked up',
    );

    // 1 ₮ = 0.00029 $: ₮450,000.00 is $130.50.
    const rated = await client.quotations.saveLines({
      id: v2.id,
      lines: inDollars.lines.map((line) => ({
        kind: line.kind,
        supplierId: line.supplierId,
        serviceId: line.serviceId,
        quantity: line.quantity,
        unitCost: line.unitCost,
        currency: line.currency,
        exchangeRate: line.currency === 'MNT' ? '0.00029' : (line.exchangeRate ?? undefined),
      })),
    });

    expect(rated).toMatchObject({
      missingRates: 0,
      costTotal: 13_050 + 3_000,
      sellingTotal: 19_260,
    });
    await expect(client.quotations.issue({ id: v2.id })).resolves.toMatchObject({
      status: 'issued',
    });

    // The first version keeps the currency and rates it was issued with.
    await expect(client.quotations.get({ id: draft.id })).resolves.toMatchObject({
      status: 'superseded',
      currency: 'MNT',
      sellingTotal: PRICE,
      lines: [{ exchangeRate: '1.00000000' }, { exchangeRate: '3450.00000000' }],
    });
  });

  it('counts the travellers and shows an average, not a price per person', async () => {
    const client = clientAs(newOrg());
    const enquiry = await enquiryFor(client, { infants: 1 });
    const { draft } = await pricedDraft(client, enquiry.id);

    // ₮664,200.00 over 2 adults, a child and an infant.
    expect(draft).toMatchObject({
      adults: 2,
      children: 1,
      infants: 1,
      travellers: 4,
      seats: 4,
      sellingTotal: PRICE,
      averagePerTraveller: 16_605_000,
    });
  });

  it('shows the selling price but no costs to a member who neither prepares quotes nor sees costs', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const enquiry = await enquiryFor(client);
    const { draft } = await pricedDraft(client, enquiry.id);
    const seller = clientAs(org, [PERMISSIONS.view, PERMISSIONS.enquiryView]);

    await expect(seller.quotations.get({ id: draft.id })).resolves.toMatchObject({
      sellingTotal: PRICE,
      costTotal: null,
      marginPercent: null,
      lines: [],
      costsHidden: true,
    });
    await expect(
      seller.quotations.update({ id: draft.id, markupPercent: '50' }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(clientAs(newOrg()).quotations.get({ id: draft.id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('starts a first option from the base tour’s programme, and copies another option', async () => {
    const client = clientAs(newOrg());
    const tour = await client.tours.create({ name: 'Gobi', durationDays: 2, currency: 'MNT' });
    const draft = await client.itineraries.createDraft({ tourId: tour.id });

    await client.itineraries.saveDays({
      id: draft.id,
      days: [
        { dayNumber: 1, title: 'Fly south' },
        { dayNumber: 2, title: 'Dunes' },
      ],
    });
    await client.itineraries.publish({ id: draft.id });

    const enquiry = await enquiryFor(client, { tourId: tour.id });
    const first = await client.quotations.create({ enquiryId: enquiry.id });
    const second = await client.quotations.create({ enquiryId: enquiry.id, copyOf: first.id });

    expect(first.days.map((day) => day.title)).toEqual(['Fly south', 'Dunes']);
    expect(second).toMatchObject({ option: 2, version: 1 });
    expect(second.days.map((day) => day.title)).toEqual(['Fly south', 'Dunes']);
  });
});

describe('the quotation lifecycle', () => {
  it('issues only a complete quotation, and an issued one never changes', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const enquiry = await enquiryFor(client);
    const empty = await client.quotations.create({ enquiryId: enquiry.id });

    await expect(client.quotations.issue({ id: empty.id })).rejects.toThrow(
      'Add the programme before issuing the quotation',
    );

    const { draft } = await pricedDraft(client, enquiry.id);
    const issued = await client.quotations.issue({ id: draft.id });

    expect(issued).toMatchObject({ status: 'issued', sellingTotal: PRICE });
    await expect(client.enquiries.get({ id: enquiry.id })).resolves.toMatchObject({
      status: 'quoted',
    });
    await expect(client.quotations.update({ id: draft.id, markupPercent: '1' })).rejects.toThrow(
      'An issued quotation never changes',
    );

    // Writes that skip the API, as a future bug or a script would: the database refuses them.
    expect(
      await brokenRule(() =>
        withOrg(org, (tx) =>
          tx.update(quotations).set({ sellingTotal: 1 }).where(eq(quotations.id, draft.id)),
        ),
      ),
    ).toBe('tms_quotations_frozen');
    expect(
      await brokenRule(() =>
        withOrg(org, (tx) =>
          tx.delete(quotationLines).where(eq(quotationLines.quotationId, draft.id)),
        ),
      ),
    ).toBe('tms_quotations_frozen');
    expect(await auditOf(org)).toContainEqual(
      expect.objectContaining({ action: 'tms.quotation.issued', target_id: draft.id }),
    );
  });

  it('revises without overwriting: the new version supersedes the issued one once issued', async () => {
    const client = clientAs(newOrg());
    const enquiry = await enquiryFor(client);
    const { draft } = await pricedDraft(client, enquiry.id);

    await client.quotations.issue({ id: draft.id });

    const v2 = await client.quotations.revise({ id: draft.id });

    expect(v2).toMatchObject({ option: 1, version: 2, status: 'draft', sellingTotal: PRICE });
    await client.quotations.update({ id: v2.id, markupPercent: '25' });
    await client.quotations.issue({ id: v2.id });

    const versions = await client.quotations.list({ enquiryId: enquiry.id });

    expect(versions.map((row) => [row.version, row.status, row.sellingTotal])).toEqual([
      [2, 'issued', 69_187_500],
      [1, 'superseded', PRICE],
    ]);
    await expect(client.quotations.revise({ id: draft.id })).rejects.toThrow(
      'Only an issued, declined or expired quotation is revised',
    );
  });

  it('accepts one option, leaves the others not selected (not declined), and keeps it forever', async () => {
    const client = clientAs(newOrg());
    const enquiry = await enquiryFor(client);
    const { draft: classic } = await pricedDraft(client, enquiry.id);
    const premium = await client.quotations.create({ enquiryId: enquiry.id, copyOf: classic.id });

    await client.quotations.issue({ id: classic.id });
    await client.quotations.issue({ id: premium.id });

    await expect(client.quotations.accept({ id: premium.id })).resolves.toMatchObject({
      status: 'accepted',
    });
    await expect(client.quotations.get({ id: classic.id })).resolves.toMatchObject({
      status: 'not_selected',
      declineReason: '',
    });
    await expect(client.enquiries.get({ id: enquiry.id })).resolves.toMatchObject({
      status: 'accepted',
    });
    await expect(client.quotations.decline({ id: premium.id, reason: 'x' })).rejects.toThrow(
      'This quotation is accepted, not waiting for an answer',
    );
    await expect(client.quotations.revise({ id: premium.id })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });

  it('expires an issued quotation past its date, and refuses accepting it', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const enquiry = await enquiryFor(client);
    const { draft } = await pricedDraft(client, enquiry.id);
    const issued = await client.quotations.issue({ id: draft.id });

    // A quotation issued earlier, whose date has passed since: written as such.
    const [stale] = await withOrg(org, (tx) =>
      tx
        .insert(quotations)
        .values({
          orgId: org,
          enquiryId: enquiry.id,
          option: 9,
          version: 1,
          status: 'issued',
          currency: 'MNT',
          adults: 1,
          sellingTotal: 100,
          validUntil: daysFromNow(-2),
          createdBy: 'user',
        })
        .returning({ id: quotations.id }),
    );

    await expect(client.quotations.accept({ id: stale?.id ?? '' })).rejects.toThrow('expired on');
    expect((await runLinkJob(org)).status).toBe(204);
    await expect(client.quotations.get({ id: stale?.id ?? '' })).resolves.toMatchObject({
      status: 'expired',
    });
    await expect(client.quotations.get({ id: issued.id })).resolves.toMatchObject({
      status: 'issued',
    });
  });

  it('needs its own permission to issue or answer', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const enquiry = await enquiryFor(client);
    const { draft } = await pricedDraft(client, enquiry.id);

    const preparer = clientAs(org, [
      PERMISSIONS.view,
      PERMISSIONS.enquiryView,
      PERMISSIONS.quotationManage,
    ]);

    await expect(preparer.quotations.issue({ id: draft.id })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });
});
