import { createServer, type Server } from 'node:http';

// The tax office's PosAPI 3.0 as core calls it for eBarimt receipts, standing in on this machine so
// the isolated core issues real receipts in the tests: it takes every receipt and numbers it.

export const POSAPI_PORT = 4190;

export const POSAPI_URL = `http://127.0.0.1:${POSAPI_PORT}`;

let issued = 0;

/** A bill number shaped like the tax office's (33 digits), unique in the run. */
const billId = () => `${Date.now()}${String((issued += 1)).padStart(6, '0')}`.padEnd(33, '0');

const stamp = () => new Date().toISOString().replace('T', ' ').slice(0, 19);

export const startPosApi = async (): Promise<Server> => {
  const server = createServer((req, res) => {
    // Every receipt the stand-in takes, read whole before it answers.
    req.resume();
    req.on('end', () => {
      res.setHeader('content-type', 'application/json');

      if (req.method === 'POST' && req.url === '/rest/receipt') {
        res.end(
          JSON.stringify({
            status: 'SUCCESS',
            id: billId(),
            date: stamp(),
            lottery: 'TE 12345678',
            qrData: 'stand-in',
          }),
        );

        return;
      }

      res.end(JSON.stringify(req.method === 'GET' ? { version: 'stand-in', merchants: [] } : {}));
    });
  });

  await new Promise<void>((done) => server.listen(POSAPI_PORT, '127.0.0.1', done));

  return server;
};
