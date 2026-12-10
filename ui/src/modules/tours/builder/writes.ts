import { useIsMutating } from '@tanstack/react-query';
import { orpc } from '~/orpc.ts';

/** Do not navigate or publish while a Tour Builder write is in flight. */
export const useTourWrites = () => {
  const tours = useIsMutating({ mutationKey: orpc.tours.key() });
  const itineraries = useIsMutating({ mutationKey: orpc.itineraries.key() });
  const dayMedia = useIsMutating({ mutationKey: orpc.dayMedia.key() });
  const media = useIsMutating({ mutationKey: orpc.media.key() });
  const content = useIsMutating({ mutationKey: orpc.tourContent.key() });
  const prices = useIsMutating({ mutationKey: orpc.prices.key() });
  const uploads = useIsMutating({ mutationKey: ['tms', 'uploadImages'] });

  return tours + itineraries + dayMedia + media + content + prices + uploads > 0;
};
