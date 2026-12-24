import { IconBooks, IconPlus } from '@tabler/icons-react';
import { matchMutation, useQueryClient } from '@tanstack/react-query';
import { Button, Combobox, EntityPicker, Popover, useOpenRecord } from 'erxes-ui';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Place, PlaceKind } from './kinds.ts';
import { PlaceThumb, usePlaces } from './PlacePicks.tsx';

/** A row of a picker: a record of the list, or a name the tour has that the list lacks. */
interface Row {
  name: string;
  place?: Place;
}

const RowName = ({ row }: { row: Row }) => {
  const { t } = useTranslation('tms');

  return (
    <span className="flex min-w-0 items-center gap-2">
      {row.place ? (
        <PlaceThumb place={row.place} decorative />
      ) : (
        <span aria-hidden className="size-5 shrink-0 rounded-sm bg-muted" />
      )}
      <span className="truncate">{row.name}</span>
      {row.place && (
        <span className="text-muted-foreground">
          {t('Tours: {{count}}', { count: row.place.tours })}
        </span>
      )}
    </span>
  );
};

interface ListProps {
  kind: PlaceKind;
  picked: string[];
  onChange: (names: string[]) => void;
}

/**
 * Core's record picker over a kind's library: a search, each record with its picture, a check on
 * each pick. One pick replaces the other unless `multiple`; a single pick has "None" first.
 */
export const PlaceList = ({
  kind,
  picked,
  multiple,
  onChange,
}: ListProps & { multiple: boolean }) => {
  const { t } = useTranslation('tms');
  const { all, named, pending, error } = usePlaces(kind);
  // A name picked in another case is the listed one.
  const chosen = picked.map((name) => named(name)?.name ?? name);

  const rows: Row[] = [
    ...all
      .filter((place) => place.active || chosen.includes(place.name))
      .map((place) => ({ name: place.name, place })),
    // A name the tour has that the list lacks: the list gets it when the tour is saved.
    ...chosen.filter((name) => !named(name)).map((name) => ({ name })),
  ];

  return (
    <EntityPicker
      items={rows}
      itemKey={(row) => ({ id: row.name, label: row.name })}
      renderItem={(row) => <RowName row={row} />}
      value={chosen}
      onValueChange={onChange}
      multiple={multiple}
      loading={pending}
      error={error}
      searchPlaceholder={t(kind.search)}
      noneLabel={multiple ? undefined : t(kind.none)}
    />
  );
};

/** The library's records ticked on and off, each change applied at once, as core picks tags. */
export const PlaceLibrary = ({ kind, picked, onChange }: ListProps) => {
  const { t } = useTranslation('tms');

  return (
    <Popover>
      <Popover.Trigger render={<Button type="button" variant="outline" />}>
        <IconBooks />
        {t('Add from library')}
      </Popover.Trigger>
      <Combobox.Content align="end" aria-label={t(kind.search)}>
        <PlaceList kind={kind} picked={picked} multiple onChange={onChange} />
      </Combobox.Content>
    </Popover>
  );
};

/**
 * One record of the kind, picked as core picks a product's category: the trigger shows it with
 * its picture. `id` is for its form row's `htmlFor`.
 */
export const PlaceCombobox = ({
  kind,
  id,
  labelledBy,
  value,
  onChange,
}: {
  kind: PlaceKind;
  id?: string;
  /** Names the picker where no form row does. */
  labelledBy?: string;
  value: string;
  onChange: (name: string) => void;
}) => {
  const { t } = useTranslation('tms');
  const [open, setOpen] = useState(false);
  const { named } = usePlaces(kind);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Combobox.Trigger id={id} aria-labelledby={labelledBy} variant="bordered" className="w-full">
        <Combobox.Value
          value={value ? <RowName row={{ name: value, place: named(value) }} /> : undefined}
          placeholder={t(kind.none)}
        />
      </Combobox.Trigger>
      <Combobox.Content>
        <PlaceList
          kind={kind}
          picked={value ? [value] : []}
          multiple={false}
          onChange={([name]) => {
            onChange(name ?? '');
            setOpen(false);
          }}
        />
      </Combobox.Content>
    </Popover>
  );
};

/**
 * Many records of the kind in a form row's trigger, ticked in core's picker; the trigger names
 * them in order. `id` is for the row's `htmlFor`.
 */
export const PlacesCombobox = ({
  kind,
  id,
  value,
  onChange,
}: {
  kind: PlaceKind;
  id?: string;
  value: string[];
  onChange: (names: string[]) => void;
}) => {
  const { t } = useTranslation('tms');

  return (
    <Popover>
      <Combobox.Trigger id={id} variant="bordered" className="w-full">
        <Combobox.Value value={value.join(', ') || undefined} placeholder={t(kind.search)} />
      </Combobox.Trigger>
      <Combobox.Content>
        <PlaceList kind={kind} picked={value} multiple onChange={onChange} />
      </Combobox.Content>
    </Popover>
  );
};

/** Opens a draft of the kind in core's panel; once it is saved, `onMade` hears its name. */
const useNewPlace = (kind: PlaceKind, onMade: (name: string) => void) => {
  const { openNew } = useOpenRecord();
  const client = useQueryClient();
  // Listens for the draft's save until it comes, the next draft opens, or the button goes.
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
