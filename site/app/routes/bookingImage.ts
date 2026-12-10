import { keptBooking } from '../checkout/booking.server.ts';
import { siteContext } from '../context.ts';
import type { Route } from './+types/bookingImage';

const headers = {
  'Cache-Control': 'private, no-store',
  'Content-Security-Policy': "sandbox; default-src 'none'",
  'X-Content-Type-Options': 'nosniff',
};

const unavailable = (status = 404) => new Response(null, { status, headers });

/** Browsers use their site session or checkout cookie. The server keeps all portal credentials. */
export const loader = async ({ context, params, request }: Route.LoaderArgs) => {
  const visit = context.get(siteContext);
  const kept = params.access === 'guest' ? keptBooking(visit, request, params.number) : null;

  const booking =
    params.access === 'account' && visit.customer
      ? { kind: 'account' as const, number: params.number }
      : kept
        ? { kind: 'guest' as const, id: kept.id, key: kept.key }
        : null;

  if (!booking) return unavailable();

  try {
    const image = await visit.bookingImage(booking, params.id, request.signal);
    const type = image.headers.get('Content-Type');

    if (!image.ok || !image.body || !type?.startsWith('image/')) {
      await image.body?.cancel();

      return unavailable(image.status >= 500 ? 503 : 404);
    }

    return new Response(image.body, { headers: { ...headers, 'Content-Type': type } });
  } catch {
    return unavailable(503);
  }
};
