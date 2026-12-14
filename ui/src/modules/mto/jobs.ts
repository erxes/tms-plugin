import { useQuery } from '@tanstack/react-query';
import type { Outputs } from '~/lib/api.ts';
import { orpc } from '~/orpc.ts';

export type Job = Outputs['mto']['myJobs']['items'][number];

export const useJobs = () => useQuery(orpc.mto.myJobs.queryOptions());

export const useJob = (id: string) =>
  useQuery(
    orpc.mto.myJobs.queryOptions({
      select: ({ items }) => items.find((job) => job.id === id) ?? null,
    }),
  );
