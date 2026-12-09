import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { minifyContractRouter } from '@orpc/contract';
import { OpenAPIGenerator } from '@orpc/openapi';
import { ZodToJsonSchemaConverter } from '@orpc/zod/zod4';

// Importing the routers builds a pool but never connects. Generation needs no running services.
process.env.DATA_URL ??= 'postgres://localhost/contract_generation';

process.env.CORE_URL ??= 'http://localhost:9';

process.env.PLUGIN_SECRET ??= 'contract-generation'.padEnd(32, 'x');

const { router } = await import('../src/router.ts');
const { portalDoc, publicRouter } = await import('../src/public/router.ts');
const { PLUGIN } = await import('../src/config.ts');
const { pool } = await import('../src/db/client.ts');

const target = process.argv[2] ?? resolve(import.meta.dirname, '..');

try {
  const generator = new OpenAPIGenerator({ schemaConverters: [new ZodToJsonSchemaConverter()] });

  const documents = {
    'openapi.json': await generator.generate(router, { info: { title: PLUGIN, version: 'v1' } }),
    'openapi.v1.json': await portalDoc('v1', '/'),
    // The portal API's routes without their handlers, for typed clients such as site/.
    'portal.contract.json': minifyContractRouter(publicRouter),
  };

  await mkdir(target, { recursive: true });

  await Promise.all(
    Object.entries(documents).map(async ([name, document]) =>
      writeFile(join(target, name), `${JSON.stringify(document, null, 2)}\n`),
    ),
  );
} finally {
  await pool.end();
}
