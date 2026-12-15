import { IconPlus } from '@tabler/icons-react';
import { Button, useOpenRecord } from 'erxes-ui';
import { matchMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type LibraryRow, LibraryList, LibraryPopover } from '~/components/LibraryPicker.tsx';
import type { PlaceKind } from './kinds.ts';
import { PlaceThumb, usePlaces } from './PlacePicks.tsx';

interface PickerProps {
  kind: PlaceKind;
  picked: string[];
  multiple: boolean;
  onApply: (names: string[]) => void;
}

const PlaceList = ({
  kind,
  picked,
  multiple,
  onApply,
  onDone,
}: PickerProps & { onDone: () => void }) => {
  const { t } = useTranslation('tms');
  const { all, named, pending } = usePlaces(kind);
  const [search, setSearch] = useState('');
  // A name picked in another case is the listed one.
  const chosen = picked.map((name) => named(name)?.name ?? name);
  const words = search.trim().toLowerCase();

  const rows: LibraryRow[] = [
    ...all
      .filter((place) => place.active || chosen.includes(place.name))
      .map((place) => ({
        id: place.name,
        name: place.name,
        picture: <PlaceThumb place={place} decorative />,
        detail: t('Tours: {{count}}', { count: place.tours }),
      })),
    // A name the tour has that the list does not yet: the list gets it when the tour is saved.
    ...chosen
      .filter((name) => !named(name))
      .map((name) => ({
        id: name,
        name,
        picture: <span aria-hidden className="size-5 shrink-0 rounded-sm bg-muted" />,
        detail: t('New'),
      })),
  ].filter((row) => row.name.toLowerCase().includes(words));

  return (
    <LibraryList
      rows={rows}
      search={search}
      onSearch={setSearch}
      pending={pending}
      empty={t(kind.emptyTitle)}
      picked={chosen}
      confirm={multiple ? t('Apply selection') : undefined}
      onDone={(names) => {
        onApply(names);
        onDone();
      }}
    />
  );
};

/** Opens a draft of the kind in core's panel; once it is saved, `onMade` hears its name. */
const useNewPlace = (kind: PlaceKind, onMade: (name: string) => void) => {
  const { openNew } = useOpenRecord();
  const client = useQueryClient();
  // Listens for the draft's save until it comes, the next draft opens, or the picker goes.
  const stop = useRef<(() => void) | null>(null);

  useEffect(() => () => stop.current?.(), []);

  return () => {
    stop.current?.();
    const mutationKey = kind.api.create.mutationKey();

    stop.current = client.getMutationCache().subscribe(({ type, mutation }) => {
      if (
        type !== 'updated' ||
        mutation?.state.status !== 'success' ||
        !matchMutation({ mutationKey }, mutation)
      ) {
        return;
      }

      stop.current?.();
      stop.current = null;
      const saved: unknown = mutation.state.data;

      if (typeof saved === 'object' && saved && 'name' in saved && typeof saved.name === 'string') {
        onMade(saved.name);
      }
    });
    openNew(kind.recordType);
  };
};

/** A kind's library as the add-ons have theirs: many ticked and applied, or one picked with a click. */
export const PlacePicker = (props: PickerProps) => {
  const { t } = useTranslation('tms');

  return (
    <LibraryPopover label={props.multiple ? t('Add from library') : t('Pick from library')}>
      {(close) => <PlaceList {...props} onDone={close} />}
    </LibraryPopover>
  );
};

/**
 * Makes a record of the kind in core's panel, with a picture, and hands its name to `onMade` once
 * saved. Not inside a draft: the panel would put the new record in the draft's place.
 */
export const NewPlaceButton = ({
  kind,
  onMade,
}: {
  kind: PlaceKind;
  onMade: (name: string) => void;
}) => {
  const { t } = useTranslation('tms');
  const create = useNewPlace(kind, onMade);

  return (
    <Button type="button" variant="outline" onClick={create}>
      <IconPlus />
      {t(kind.newLabel)}
    </Button>
  );
};
