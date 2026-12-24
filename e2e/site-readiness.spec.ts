import { expect, expectAccessible, test, unique } from './fixtures.ts';
import { openDeparture } from './tours.ts';

const BANK = {
  offered: true,
  bankCode: '050000',
  accountNumber: '5012345678',
  recipient: 'Тал Турс ХХК',
};

test('the Website page warns of a tour sold with no cancellation policy, a portal no one can sign in to or get a code from, and no way to pay', async ({
  page,
  api,
  tms,
}) => {
  const departure = await openDeparture(tms, 4);
  const tour = await tms.tours.get({ id: departure.tourId });

  const portal = await api.portals.create({
    name: `Портал ${unique()}`,
    emailSignIn: false,
    phoneSignIn: false,
  });

  const channel = await tms.channels.create({
    name: `Сайт ${unique()}`,
    portal: { kind: 'existing', portalId: portal.id },
  });

  await tms.listings.save({ channelId: channel.id, tourId: tour.id });

  const gaps = page.getByRole('alert').filter({ hasText: 'Аялагчдад дутуу харагдах зүйлс' });
  const gap = (text: string | RegExp) => gaps.getByRole('listitem').filter({ hasText: text });
  const noPolicy = gap(new RegExp(`Цуцлалтын нөхцөлгүй зарагдаж байна: .*${tour.name}`));
  const noSignIn = gap('Порталд нэвтрэх арга идэвхгүй байна');
  const viaOrgEmail = gap('Имэйл код байгууллагын имэйлээр явна');
  const noPhoneCode = gap('утасны код хэнд ч хүрэхгүй');
  const noWayToPay = gap('Вэбсайтад төлөх арга алга');

  // The tour has no policy of its own and the company none for it; no one can sign in.
  await page.goto(`/tms/settings/site?channel=${channel.id}`);
  await expect(noPolicy).toBeVisible();
  await expect(noSignIn).toBeVisible();
  await expect(viaOrgEmail).toHaveCount(0);

  // Sign-in on, codes by email through Organization email, and phones with no way to get a code.
  await api.portals.update({
    id: portal.id,
    emailSignIn: true,
    phoneSignIn: true,
    phoneTexts: false,
    phoneConnectionId: null,
  });
  await page.reload();
  await expect(viaOrgEmail).toBeVisible();
  await expect(noPhoneCode).toBeVisible();
  await expect(noSignIn).toHaveCount(0);

  // The light and dark projects check contrast in both themes.
  await expectAccessible(page);

  // A policy on the tour and a bank account for the channel clear their warnings.
  await tms.tours.update({
    id: tour.id,
    cancellationPolicy: [{ daysBefore: 14, refundPercent: 50 }],
  });
  await tms.settings.setPayments({
    channelId: channel.id,
    gatewayIds: [],
    ebarimtId: null,
    bankTransfer: BANK,
  });
  await page.reload();
  await expect(viaOrgEmail).toBeVisible();
  await expect(noPolicy).toHaveCount(0);
  await expect(noWayToPay).toHaveCount(0);

  // Warnings never hold the website back: a draft saves and can be published.
  await page
    .getByRole('group', { name: 'Гарчиг', exact: true })
    .getByRole('textbox', { name: /^Гарчиг/ })
    .first()
    .fill(`Говь руу ${unique()}`);
  await page.getByRole('button', { name: 'Ноорог хадгалах' }).click();
  await expect(
    page.getByText('Вэбсайтын ноорог хадгалагдлаа. Урьдчилан хараад нийтлээрэй.'),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Нийтлэх' })).toBeEnabled();
});
