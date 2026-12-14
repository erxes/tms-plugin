import type { Page } from '@playwright/test';
import { expect, expectAccessible, expectRefused, test } from './fixtures.ts';

test('MTO sits under Settings › Integrations and connects only once MTO’s code is pasted', async ({
  page,
  errors,
}) => {
  await page.goto('/settings/integrations/tms.mto');

  await expect(page.getByRole('heading', { name: 'mto.tms', level: 1 })).toBeVisible();
  await expect(
    page.getByText('Сар бүр хэдэн жуулчинд үйлчилснээ улсаар нь МТО-д илгээх'),
  ).toBeVisible();

  const connect = page.getByRole('button', { name: 'Холбох' });

  await expect(connect).toBeDisabled();
  await page.getByRole('textbox', { name: 'Холболтын код' }).fill('mto1_e2e');
  await expect(connect).toBeEnabled();
  await expectAccessible(page);
  expect(errors).toEqual([]);
});

const CONNECT_FIRST = 'Эхлээд МТО-той холбогдоно уу';

const DRAFT = {
  registration: {
    id: 'registration-1',
    membershipTypeId: 'travel_agent',
    companyName: 'Steppe Tours',
    status: 'draft',
    createdAt: '2026-12-01T00:00:00.000Z',
    answers: {},
    branchIds: [],
    renewalAnswers: null,
    renewalSubmittedAt: null,
    fileNames: {},
  },
  review: null,
  form: {
    tabs: [
      {
        key: 'general',
        title: 'Ерөнхий',
        groups: [
          {
            key: 'company',
            title: 'Байгууллага',
            repeat: false,
            fields: [
              { key: 'companyPhone', kind: 'text', label: 'Утас', required: true },
              { key: 'license', kind: 'file', label: 'Тусгай зөвшөөрөл', required: false },
            ],
          },
        ],
      },
    ],
  },
  renewalForm: null,
  branches: [],
  locations: { capital: 'Улаанбаатар', aimags: [], districts: {} },
  fee: { joining: 300_000, annual: 400_000, oneTime: false },
  bank: { bank: 'Хаан банк', accountNumber: '5000000000', iban: '', accountName: 'МТО' },
};

/** The procedures the page called, by name. */
const called = (page: Page) => {
  const names: string[] = [];

  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;

    if (path.includes('/api/rpc/mto/')) names.push(path.split('/').pop() ?? '');
  });

  return names;
};

test('the MTO page asks to connect first, and asks MTO for no form, while Tours is not connected', async ({
  page,
}) => {
  const calls = called(page);

  await page.goto('/tms/mto/registration');

  await expect(page.getByText(CONNECT_FIRST, { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'МТО холболтыг нээх' })).toBeVisible();
  await page.getByRole('button', { name: 'Дахин ачаалах' }).click();
  await expect(page.getByText(CONNECT_FIRST, { exact: true })).toBeVisible();
  expect(calls).toContain('get');
  expect(calls).not.toContain('registration');
});

test('a connected company fills MTO’s registration form in Tours, checked before it is sent', async ({
  page,
  errors,
}) => {
  await page.route('**/api/rpc/mto/get**', (route) =>
    route.fulfill({ json: { json: { memberName: 'Steppe Tours', status: 'active' } } }),
  );
  await page.route('**/api/rpc/mto/registration**', (route) =>
    route.fulfill({ json: { json: DRAFT } }),
  );

  const calls = called(page);

  await page.goto('/tms/mto/registration');

  await expect(page.getByRole('heading', { name: 'Steppe Tours' })).toBeVisible();
  await expect(page.getByText('Илгээгээгүй')).toBeVisible();
  await expect(page.getByText('Банкны шилжүүлгээр төлөх')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '1 Ерөнхий' })).toBeVisible();
  await expect(page.locator('iframe')).toHaveCount(0);

  const phone = page.getByRole('textbox', { name: 'Утас' });

  await phone.fill('123');
  await page.getByRole('button', { name: 'МТО-д илгээх' }).click();
  await expect(page.getByText('8 оронтой утасны дугаар оруулна уу')).toBeVisible();
  expect(calls).not.toContain('submitRegistration');
  await expectAccessible(page);
  expect(errors).toEqual([]);
});

test('after both approvals the status shows the approval steps and MTO’s bank account', async ({
  page,
  errors,
}) => {
  await page.route('**/api/rpc/mto/get**', (route) =>
    route.fulfill({ json: { json: { memberName: 'Steppe Tours', status: 'active' } } }),
  );
  await page.route('**/api/rpc/mto/registration**', (route) =>
    route.fulfill({
      json: {
        json: {
          ...DRAFT,
          registration: { ...DRAFT.registration, status: 'submitted' },
          review: {
            status: 'payment_pending',
            paymentStatus: 'unpaid',
            joiningFee: null,
            renewalFee: null,
            membershipValidUntil: null,
            rejectionReason: null,
            renewalForm: null,
            payment: null,
          },
        },
      },
    }),
  );

  await page.goto('/tms/mto/registration');

  await expect(page.getByText('Зөвшөөрөл', { exact: true })).toBeVisible();
  await expect(page.getByText('Батлагдсан')).toHaveCount(2);
  await expect(page.getByText('Банкны шилжүүлгээр төлөх')).toBeVisible();
  await expect(page.getByText('5000000000')).toBeVisible();
  await expect(page.getByRole('button', { name: 'МТО-д илгээх' })).toHaveCount(0);
  await expectAccessible(page);
  expect(errors).toEqual([]);
});

test('a member who only fills the registration learns from the form’s answer that Tours is not connected', async ({
  page,
  errors,
}) => {
  await page.route('**/api/rpc/settings/me**', (route) =>
    route.fulfill({
      json: {
        json: { userId: 'mto-filler', readOnly: false, permissions: ['tms.mto.register'] },
      },
    }),
  );

  const calls = called(page);

  await page.goto('/tms/mto/registration');

  await expect(page.getByText(CONNECT_FIRST, { exact: true })).toBeVisible();
  await expect(page.getByText('Аяллыг МТО-той холбохыг админаас хүснэ үү.')).toBeVisible();
  expect(calls).toContain('registration');
  expect(calls).not.toContain('get');
  expectRefused(errors, 404);
});
