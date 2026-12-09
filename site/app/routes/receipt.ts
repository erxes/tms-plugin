import { ORPCError } from '@orpc/client';
import { signInFirst } from '../account/auth.server.ts';
import { logger } from '../../server/logger.ts';
import { siteContext } from '../context.ts';
import { languageOf } from '../languages.ts';
import type { Route } from './+types/receipt';

/**
 * A receipt the traveller's booking has, as the company's print template renders it in core: a
 * page of its own, sandboxed (no script runs, and it reads nothing of the site), never cached.
 * `?download=1` saves it instead.
 */
const SANDBOX = [
  'sandbox',
  "default-src 'none'",
  "style-src 'unsafe-inline'",
  'img-src data: https:',
  'font-src data:',
].join('; ');

const plain = (status: number, text: string) =>
  new Response(text, {
    status,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'private, no-store' },
  });

export const loader = async ({ context, params, request }: Route.LoaderArgs) => {
  const visit = context.get(siteContext);
  const language = languageOf(visit.site, params.lang);
  const url = new URL(request.url);
  const signIn = signInFirst(visit, language, url.pathname);

  if (signIn) return signIn;

  try {
    const { html } = await visit
      .guest(null)
      .me.bookings.receipt({ number: params.number, id: params.id });

    return new Response(html, {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': SANDBOX,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        ...(url.searchParams.has('download') && {
          'Content-Disposition': `attachment; filename="receipt-${params.number.replaceAll(/[^\w-]/g, '')}.html"`,
        }),
      },
    });
  } catch (error) {
    if (error instanceof ORPCError && (error.status === 404 || error.status === 409)) {
      return plain(
        error.status,
        error.status === 404 ? 'No such receipt' : 'This receipt no longer prints',
      );
    }

    logger.error({ err: error, site: visit.site.id }, 'TMS did not answer: a receipt');

    return plain(503, 'Try again in a moment');
  }
};
