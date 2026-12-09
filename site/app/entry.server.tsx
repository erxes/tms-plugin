import { PassThrough } from 'node:stream';
import { createReadableStreamFromReadable } from '@react-router/node';
import { isbot } from 'isbot';
import { renderToPipeableStream } from 'react-dom/server';
import { type EntryContext, type RouterContextProvider, ServerRouter } from 'react-router';
import { logger } from '../server/logger.ts';
import { siteContext } from './context.ts';

// React Router's Node entry, with the response's CSP nonce on every script React writes.

export const streamTimeout = 5000;

export default function handleRequest(
  request: Request,
  status: number,
  headers: Headers,
  routerContext: EntryContext,
  loadContext: RouterContextProvider,
) {
  if (request.method.toUpperCase() === 'HEAD') return new Response(null, { status, headers });

  const { nonce } = loadContext.get(siteContext);
  const agent = request.headers.get('user-agent');
  // Search engines get the whole page at once; people get it as it renders.
  const whole = Boolean(agent && isbot(agent)) || routerContext.isSpaMode;

  return new Promise<Response>((resolve, reject) => {
    let code = status;
    let shellRendered = false;
    let timeout: ReturnType<typeof setTimeout> | undefined;

    const ready = () => {
      shellRendered = true;

      const body = new PassThrough({
        final(callback) {
          clearTimeout(timeout);
          timeout = undefined;
          callback();
        },
      });

      headers.set('Content-Type', 'text/html; charset=utf-8');
      pipe(body);
      resolve(new Response(createReadableStreamFromReadable(body), { headers, status: code }));
    };

    const { pipe, abort } = renderToPipeableStream(
      <ServerRouter context={routerContext} url={request.url} nonce={nonce} />,
      {
        nonce,
        ...(whole ? { onAllReady: ready } : { onShellReady: ready }),
        onShellError: reject,
        onError(error: unknown) {
          code = 500;

          // An error before the shell rejects above, and React Router logs it.
          if (shellRendered)
            logger.error({ err: error, url: request.url }, 'a page failed while streaming');
        },
      },
    );

    timeout = setTimeout(() => abort(), streamTimeout + 1000);
  });
}
