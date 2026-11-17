import type { Company } from '@erxes/core-contract';
import { ORPCError } from '@orpc/server';
import { z } from 'zod';
import { core } from '#/core.ts';
import { refuse } from '../shared.ts';

export interface CompanyChoice {
  companyId?: string;
  name?: string;
  email?: string;
  phone?: string;
}

const Taken = z.object({ field: z.string(), id: z.string().optional() });

const refused = (error: unknown): never => {
  if (error instanceof ORPCError && error.status < 500) {
    throw error.code === 'NOT_FOUND'
      ? refuse('BAD_REQUEST', 'No such company in erxes', {}, { cause: error })
      : refuse(
          'BAD_REQUEST',
          'erxes refused this company: {{message}}',
          { message: error.message },
          {
            cause: error,
          },
        );
  }

  throw refuse(
    'SERVICE_UNAVAILABLE',
    'erxes companies could not be reached. Try again shortly.',
    {},
    {
      cause: error,
    },
  );
};

const companiesOf = (orgId: string) => core.forOrg(orgId).companies;

const getCompany = (orgId: string, id: string) => companiesOf(orgId).get({ id }).catch(refused);

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

const byName = async (orgId: string, name: string, error: unknown) => {
  const { data } = await companiesOf(orgId)
    .list({ search: name.trim().slice(0, 100), limit: 100 })
    .catch(refused);

  return data.find((company) => sameName(company.primaryName, name)) ?? refused(error);
};

const takenCompany = async (orgId: string, name: string, error: unknown) => {
  const taken =
    error instanceof ORPCError && error.code === 'TAKEN' ? Taken.safeParse(error.data).data : null;

  if (!taken) return refused(error);

  return taken.id ? getCompany(orgId, taken.id) : byName(orgId, name, error);
};

const createCompany = async (orgId: string, name: string, choice: CompanyChoice) => {
  try {
    return await companiesOf(orgId).create({
      primaryName: name,
      ...(choice.email && { primaryEmail: choice.email }),
      ...(choice.phone && { primaryPhone: choice.phone }),
    });
  } catch (error) {
    return takenCompany(orgId, name, error);
  }
};

export const resolveCompany = (orgId: string, choice: CompanyChoice): Promise<Company> => {
  if (choice.companyId) return getCompany(orgId, choice.companyId);

  const name = choice.name?.trim();

  if (!name) throw refuse('BAD_REQUEST', 'Pick a company or type its name');

  return createCompany(orgId, name, choice);
};

export const companyCopy = (company: Company) => ({
  companyId: company.id,
  name: company.primaryName,
  email: company.primaryEmail ?? '',
  phone: company.primaryPhone ?? '',
  syncedAt: new Date(company.updatedAt),
});
