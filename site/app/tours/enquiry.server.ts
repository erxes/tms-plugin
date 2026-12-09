import { ORPCError } from '@orpc/client';
import { z } from 'zod';
import type { SiteRequest } from '../context.ts';

const FormLimit = 16_384;

/** Only ordinary browser form posts, with a size limit even on a chunked request. */
const formOf = async (request: Request) => {
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/x-www-form-urlencoded') {
    return new Response(null, { status: 415 });
  }

  let size = 0;

  const bounded = request.body?.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        size += chunk.byteLength;

        if (size > FormLimit) controller.error(new RangeError('Enquiry body too large'));
        else controller.enqueue(chunk);
      },
    }),
  );

  try {
    return new URLSearchParams(await new Response(bounded).text());
  } catch (error) {
    if (size > FormLimit) return new Response(null, { status: 413 });

    throw error;
  }
};

const RequestId = z.uuid();

const fields = (form: URLSearchParams) => {
  const get = (name: string) => form.get(name)?.trim() ?? '';

  return {
    name: get('name'),
    email: get('email') || undefined,
    phone: get('phone') || undefined,
    travelDate: get('travelDate') || undefined,
    travellers: Number(get('travellers')),
    message: get('message'),
  };
};

type EnquiryProblem = 'invalid' | 'limited' | 'duplicate' | 'unavailable' | 'offline';

const problemOf = (error: unknown): EnquiryProblem => {
  if (!(error instanceof ORPCError)) return 'offline';

  if (error.status === 400 || error.status === 422) return 'invalid';

  if (error.status === 429) return 'limited';

  if (error.status === 409) return 'duplicate';

  if (error.status === 403 || error.status === 404) return 'unavailable';

  return 'offline';
};

export const sendEnquiry = async (visit: SiteRequest, request: Request, tourId: string) => {
  if (visit.site.preview || request.headers.get('origin') !== visit.site.origin) {
    return new Response(null, { status: 403 });
  }

  const form = await formOf(request);

  if (form instanceof Response) return form;

  const id = RequestId.safeParse(form.get('requestId'));

  if (!id.success) return new Response(null, { status: 400 });

  const requestId = id.data;

  // A bot filling the hidden field gets no signal that it was discarded.
  if (form.get('website')) return { received: true as const };

  try {
    await visit.tms.enquiries.create({ tourId, requestId, ...fields(form) });

    return { received: true as const };
  } catch (error) {
    return { received: false as const, problem: problemOf(error), requestId };
  }
};
