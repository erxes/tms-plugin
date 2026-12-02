import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { Outputs } from '~/lib/api.ts';
import { label } from '~/lib/format.ts';
import { ROOM_TYPES } from '~/lib/options.ts';
import { orpc } from '~/orpc.ts';

type Counts = Outputs['rooming']['counts'];

/** `Twin 3 · Single 1`: the room types the departure needs, the empty ones left out. */
const roomsNeeded = (counts: Counts) =>
  ROOM_TYPES.filter((roomType) => counts[roomType])
    .map((roomType) => `${label(roomType)} ${counts[roomType]}`)
    .join(' · ');

/**
 * The rooms to book with the hotel: the saved list's, or what the passengers asked for
 * while there is none.
 */
export const RoomsNeededText = ({ departureId }: { departureId: string }) => {
  const { t } = useTranslation('tms');
  const counts = useQuery(orpc.rooming.counts.queryOptions({ input: { departureId } }));

  if (!counts.data) return null;

  const needed = roomsNeeded(counts.data);

  if (!needed) return t('No rooms yet');

  return [
    needed,
    counts.data.unplannedSingles > 0 &&
      t('{{count}} unplanned single', { count: counts.data.unplannedSingles }),
    !counts.data.saved && t('from the preferences'),
  ]
    .filter(Boolean)
    .join(' · ');
};
