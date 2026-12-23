import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useAccess } from '~/lib/access.tsx';
import type { Outputs, Tour } from '~/lib/api.ts';
import { notifySuccess, useAfterChange, useChangeEffects } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { useTourWrites } from './builder/writes.ts';
import { useUploads } from './pictures/upload.tsx';

type Version = Outputs['itineraries']['get'];

/** The tour's days that no saved entry covers yet. */
export const unwritten = (version: Version, tour: Tour) => {
  const written = new Set(version.days.map((day) => day.dayNumber));

  return Array.from({ length: tour.durationDays }, (_, index) => index + 1).filter(
    (day) => !written.has(day),
  );
};

/** Every day of the tour is written and none falls after its last: the itinerary can stand. */
export const complete = (version: Version, tour: Tour) =>
  !unwritten(version, tour).length &&
  version.days.every((day) => day.dayNumber <= tour.durationDays);

/**
 * One save for the member: the days are stored, and once they cover the tour the itinerary is
 * finished in the same go, by a member who may publish. The tour's own publishing still decides
 * what travellers see.
 */
export const useSaveItinerary = (id: string, tour: Tour, onSaved: (version: Version) => void) => {
  const client = useQueryClient();
  const writes = useTourWrites();
  const { can } = useAccess();
  const { release } = useUploads();
  const key = orpc.itineraries.get.queryOptions({ input: { id } }).queryKey;

  const finished = useAfterChange([orpc.itineraries.key(), orpc.tours.key()]);

  const finish = useMutation(
    orpc.itineraries.publish.mutationOptions({
      ...finished,
      onError: (error) => {
        finished.onError(error);
        // The answer can be lost after the itinerary was finished: read what the server holds.
        void client.invalidateQueries({ queryKey: orpc.itineraries.key() });
      },
    }),
  );

  const after = useChangeEffects<Outputs['itineraries']['saveDays']>(
    [orpc.itineraries.key(), orpc.dayMedia.key(), orpc.tours.key()],
    (done) => {
      for (const fileId of done.released) release(fileId);
      client.setQueryData(key, done);
      onSaved(done);

      if (complete(done, tour) && can('tms.tour.publish'))
        finish.mutate({ id, reviewToken: done.reviewToken });
      else notifySuccess();
    },
  );

  const save = useMutation(
    orpc.itineraries.saveDays.mutationOptions({
      ...after,
      onError: (error) => {
        after.onError(error);
        // A timeout can occur after commit. Refetch without changing the local inputs.
        void client.invalidateQueries({ queryKey: orpc.itineraries.get.key() });
      },
    }),
  );

  return {
    save,
    writes,
    pending: save.isPending || finish.isPending,
    error: save.error ?? finish.error,
  };
};

/** Leaves an edit that saved nothing: the itinerary goes back to what it was. */
export const useLeaveEdit = (id: string) => {
  const { release } = useUploads();

  return useMutation(
    orpc.itineraries.removeDraft.mutationOptions(
      useChangeEffects(
        [orpc.itineraries.key(), orpc.tours.key()],
        (done: { released: string[] }) => {
          for (const fileId of done.released) release(fileId);
        },
        orpc.itineraries.get.queryOptions({ input: { id } }).queryKey,
      ),
    ),
  );
};
