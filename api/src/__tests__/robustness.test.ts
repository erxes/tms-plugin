import type { PluginMember } from '@erxes/plugin-sdk';
import {
  type AnyProcedure,
  call,
  isProcedure,
  ORPCError,
  resolveContractProcedures,
} from '@orpc/server';
import { describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Plan } from '#/public/caller.ts';
import { publicRouter } from '#/public/router.ts';
import { router } from '#/router.ts';
import { newOrg } from '#/test/helpers.ts';

const member = (): PluginMember => ({
  userId: 'walker',
  orgId: newOrg(),
  role: 'member',
  permissions: Object.values(PERMISSIONS),
  can: () => true,
  tier: 'pro',
  access: 'full',
  canChange: () => true,
  saas: false,
  bundles: [],
});

const PLAN: Plan = { tier: 'pro', access: 'full', saas: false, bundles: [] };

/** Each API's procedures, with the context a caller of it brings, in an organisation of its own. */
const APIS = {
  member: { router, context: () => ({ member: member() }) },
  portal: {
    router: publicRouter,
    context: () => ({
      caller: {
        orgId: newOrg(),
        channelId: 'walker',
        portalId: 'walker',
        server: true,
        scopes: [
          'catalog:read',
          'bookings:read',
          'bookings:write',
          'bookings:confirm',
          'enquiries:write',
        ] as const,
      },
      plan: PLAN,
      customer: null,
    }),
  },
  me: {
    router: publicRouter.me,
    context: () => {
      const orgId = newOrg();

      return {
        caller: { orgId, channelId: 'walker', portalId: 'walker', scopes: [] },
        customer: { orgId, customerId: 'walker', portalId: 'walker', agentId: null },
        plan: PLAN,
      };
    },
  },
};

const procedures: [string, AnyProcedure, () => object][] = [];

await Promise.all(
  Object.entries(APIS).map(async ([api, { router: walked, context }]) =>
    resolveContractProcedures({ router: walked, path: [] }, ({ contract, path }) => {
      if (isProcedure(contract)) procedures.push([`${api} ${path.join('.')}`, contract, context]);
    }),
  ),
);

type Json = Record<string, unknown>;

const isJson = (value: unknown): value is Json => typeof value === 'object' && value !== null;

/** A value the schema accepts, the smallest one: required fields only, ids of no record. */
const sample = (schema: Json): unknown => {
  const options = [schema.anyOf, schema.oneOf].find(Array.isArray);

  if (options) return sample(options.find(isJson) ?? {});

  if (Array.isArray(schema.enum)) return schema.enum[0];

  if ('const' in schema) return schema.const;

  if (schema.type === 'object') {
    const properties = isJson(schema.properties) ? schema.properties : {};
    const required = Array.isArray(schema.required) ? schema.required.map(String) : [];

    return Object.fromEntries(
      required.map((key) => [key, sample(isJson(properties[key]) ? properties[key] : {})]),
    );
  }

  if (schema.type === 'array') {
    const items = isJson(schema.items) ? sample(schema.items) : 'x';
    const fewest = typeof schema.minItems === 'number' ? schema.minItems : 0;

    return Array.from({ length: fewest }, () => items);
  }

  if (schema.type === 'integer' || schema.type === 'number') {
    return typeof schema.minimum === 'number' ? Math.max(schema.minimum, 1) : 1;
  }

  if (schema.type === 'boolean') return true;

  if (schema.format === 'date') return '2026-06-15';

  if (schema.format === 'date-time') return '2026-06-15T09:00:00.000Z';

  if (schema.format === 'email') return 'nobody@example.mn';

  if (typeof schema.pattern === 'string' && schema.pattern.includes(':')) return '09:00';

  if (schema.type === 'string') return 'missing-0000';

  return null;
};

const inputOf = (procedure: AnyProcedure) => {
  const schema: unknown = procedure['~orpc'].inputSchema;

  if (!(schema instanceof z.ZodType)) return undefined;

  const json = z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' });

  return isJson(json) ? sample(json) : undefined;
};

/** `answered` when the procedure answered or refused with a 4xx; otherwise what went wrong. */
const verdict = async (procedure: AnyProcedure, context: () => object, input: unknown) =>
  call(procedure, input, { context: context() }).then(
    () => 'answered',
    (error: unknown) =>
      error instanceof ORPCError
        ? error.status < 500
          ? 'answered'
          : `${error.status}: ${error.message}`
        : `crash: ${String(error)}`,
  );

describe('every procedure', () => {
  for (const [path, procedure, context] of procedures) {
    it(`${path} answers input about records that don't exist with a 4xx, never a 5xx`, async () => {
      await expect(verdict(procedure, context, inputOf(procedure))).resolves.toBe('answered');
    });

    it(`${path} refuses missing and wrongly typed input with a 4xx`, async () => {
      const verdicts = await Promise.all(
        [{}, { id: 42, limit: 'many', from: 'yesterday' }].map(async (input) =>
          verdict(procedure, context, input),
        ),
      );

      expect(verdicts).toEqual(['answered', 'answered']);
    });
  }
});
