import { describe, expect, it } from 'vite-plus/test';
import { shop, usePortalApi } from './portal.ts';

// The cancellation policy a website shows on a tour: the one its bookings are sold with.

const { call } = usePortalApi();

describe('the cancellation policy', () => {
  it('shows the policy a booking gets: the tour’s own, else the company’s', async () => {
    const { key, client, tour } = await shop();
    const company = [{ daysBefore: 14, refundPercent: 50 }];
    const own = [{ daysBefore: 30, refundPercent: 90 }];

    await client.tours.update({ id: tour.id, cancellationPolicy: [] });
    await client.settings.update({ defaultCancellationPolicy: [] });
    expect((await call(key, 'GET', `/tours/${tour.id}`)).body).toMatchObject({
      cancellationPolicy: [],
    });

    await client.settings.update({ defaultCancellationPolicy: company });
    expect((await call(key, 'GET', `/tours/${tour.id}`)).body).toMatchObject({
      cancellationPolicy: company,
    });

    await client.tours.update({ id: tour.id, cancellationPolicy: own });
    expect((await call(key, 'GET', `/tours/${tour.id}`)).body).toMatchObject({
      cancellationPolicy: own,
    });
  });
});
