import { type AnyContractRouter, ContractProcedure } from '@orpc/contract';
import minified from '@tms/api/portal.contract.json' with { type: 'json' };
import { z } from 'zod';

// The portal API's routes as `pnpm openapi` writes them (api/portal.contract.json), read back
// into oRPC's contract: each procedure keeps what an OpenAPI client needs to call it.

const Route = z.object({
  method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD']).optional(),
  path: z.templateLiteral(['/', z.string()]).optional(),
  inputStructure: z.enum(['compact', 'detailed']).optional(),
  outputStructure: z.enum(['compact', 'detailed']).optional(),
  successStatus: z.int().optional(),
});

const Procedure = z.object({ '~orpc': z.object({ route: Route }) });

const Router = z.record(z.string(), z.unknown());

const contractOf = (node: unknown): AnyContractRouter => {
  const procedure = Procedure.safeParse(node);

  if (procedure.success) {
    return new ContractProcedure({ route: procedure.data['~orpc'].route, errorMap: {}, meta: {} });
  }

  return Object.fromEntries(
    Object.entries(Router.parse(node)).map(([name, child]) => [name, contractOf(child)]),
  );
};

export const portalContract = contractOf(minified);
