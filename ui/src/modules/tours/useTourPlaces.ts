import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Tour } from '~/lib/api.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';

export const useTourPlaces = (tour: Tour) => {
  const client = useQueryClient();
  const scope = `places-${tour.id}`;
  const tourKey = orpc.tours.get.queryKey({ input: { id: tour.id } });

  const after = useAfterChange([
    orpc.tours.key(),
    orpc.destinations.key(),
    orpc.tourCategories.key(),
  ]);

  const update = useMutation(
    orpc.tours.update.mutationOptions({
      scope: { id: scope },
      // A later pick still on its way keeps what the step shows; the last save refreshes it.
      onSuccess: (...args) => {
        if (
          client.isMutating({
            predicate: (mutation) => mutation.options.scope?.id === scope,
          }) === 1
        ) {
          after.onSuccess(...args);
        }
      },
      onError: (error) => {
        after.onError(error);
        void client.invalidateQueries({ queryKey: tourKey });
      },
    }),
  );

  // Shown at once, then saved: each pick sends the whole list.
  const change = (fields: { destinations: string[] } | { category: string }) => {
    void client.cancelQueries({ queryKey: tourKey });
    client.setQueryData(tourKey, (old) => old && { ...old, ...fields });
    update.mutate({ id: tour.id, ...fields });
  };

  const setPlaces = (destinations: string[]) => change({ destinations });
  const setCategory = (category: string) => change({ category });

  const addPlace = (name: string) =>
    setPlaces([...(client.getQueryData(tourKey)?.destinations ?? tour.destinations), name]);

  return { setPlaces, setCategory, addPlace, error: update.error };
};
