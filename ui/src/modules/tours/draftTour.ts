import { useQuery } from '@tanstack/react-query';
import { orpc } from '~/orpc.ts';

/** The tour a new record of it was opened from: `openNew(type, { tourId })`. */
export const useDraftTour = (defaults: Record<string, unknown>) =>
  useQuery(
    orpc.tours.get.queryOptions({
      input: { id: typeof defaults.tourId === 'string' ? defaults.tourId : '' },
    }),
  );
