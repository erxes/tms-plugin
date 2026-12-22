import { useChannel } from '@/channels/useChannel.ts';
import { IconPhoto } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { fileUrl } from '@/tours/pictures/upload.tsx';
import type { Place, PlaceKind } from './kinds.ts';

/** A record's picture, small; a blank tile when it has none. Beside its name, it says nothing. */
export const PlaceThumb = ({
  place,
  decorative = false,
}: {
  place: Place;
  decorative?: boolean;
}) => {
  const { t } = useTranslation('tms');

  return place.imageId ? (
    <img
      src={fileUrl(place.imageId)}
      alt={decorative ? '' : t('Picture of {{name}}', { name: place.name })}
      className="size-5 shrink-0 rounded-sm object-cover"
    />
  ) : (
    <span
      aria-hidden
      className="flex size-5 shrink-0 items-center justify-center rounded-sm bg-muted"
    >
      <IconPhoto className="size-3 text-muted-foreground" />
    </span>
  );
};

/** The organisation's records of one kind, each found by its name in any case. */
export const usePlaces = (kind: PlaceKind) => {
  const [channel] = useChannel();

  const list = useQuery(
    kind.api.list.queryOptions({ input: { channelId: channel ?? undefined, limit: 200 } }),
  );

  const all = list.data?.items ?? [];

  return {
    all,
    pending: list.isPending,
    error: list.error,
    named: (name: string) => all.find((place) => place.name.toLowerCase() === name.toLowerCase()),
  };
};
