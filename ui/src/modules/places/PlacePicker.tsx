import { IconCheck, IconPlus } from '@tabler/icons-react';
import { Button, Checkbox, Input, Popover } from 'erxes-ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Place, PlaceKind } from './kinds.ts';
import { PlaceThumb, usePlaces } from './PlacePicks.tsx';

const same = (one: string, other: string) => one.toLowerCase() === other.toLowerCase();

/** A row of the list: a record from the list, or a name typed new that the list gets on save. */
interface Row {
  name: string;
  place?: Place;
}

const RowName = ({ row }: { row: Row }) => {
  const { t } = useTranslation('tms');

  return (
    <>
      {row.place ? (
        <PlaceThumb place={row.place} decorative />
      ) : (
        <span aria-hidden className="size-5 shrink-0 rounded-sm bg-muted" />
      )}
      <span className="flex min-w-0 flex-col text-left">
        <span className="truncate font-medium">{row.name}</span>
        <span className="text-xs text-muted-foreground">
          {row.place ? t('Tours: {{count}}', { count: row.place.tours }) : t('New')}
        </span>
      </span>
    </>
  );
};

const Tick = ({
  row,
  checked,
  onCheck,
}: {
  row: Row;
  checked: boolean;
  onCheck: (checked: boolean) => void;
}) => {
  const id = useId();

  return (
    <div className="flex items-center gap-2 py-1 text-sm">
      <Checkbox id={id} checked={checked} onCheckedChange={(next) => onCheck(next)} />
      <label htmlFor={id} className="flex min-w-0 items-center gap-2">
        <RowName row={row} />
      </label>
    </div>
  );
};

const Choice = ({ row, current, onPick }: { row: Row; current: boolean; onPick: () => void }) => (
  <button
    type="button"
    aria-pressed={current}
    onClick={onPick}
    className="flex items-center gap-2 rounded-md px-1 py-1 text-sm hover:bg-accent"
  >
    <RowName row={row} />
    {current && <IconCheck className="ml-auto size-4" aria-hidden />}
  </button>
);

interface ListProps {
  kind: PlaceKind;
  picked: string[];
  multiple: boolean;
  onDone: (names: string[]) => void;
}

const List = ({ kind, picked, multiple, onDone }: ListProps) => {
  const { t } = useTranslation('tms');
  const { all } = usePlaces(kind);
  const [search, setSearch] = useState('');
  const [ticked, setTicked] = useState(picked);
  const typed = search.trim();

  // The records on offer, those already picked even when switched off, then names typed new.
  const rows: Row[] = [
    ...all
      .filter((place) => place.active || ticked.some((name) => same(name, place.name)))
      .map((place) => ({ name: place.name, place })),
    ...ticked
      .filter((name) => !all.some((place) => same(place.name, name)))
      .map((name) => ({ name })),
  ];

  const shown = rows.filter((row) => row.name.toLowerCase().includes(typed.toLowerCase()));
  const addable = typed !== '' && !rows.some((row) => same(row.name, typed));
  const isTicked = (name: string) => ticked.some((one) => same(one, name));

  const check = (name: string, checked: boolean) =>
    setTicked((now) => (checked ? [...now, name] : now.filter((one) => !same(one, name))));

  const add = () => {
    if (!addable) return;

    if (!multiple) return onDone([typed]);

    check(typed, true);
    setSearch('');
  };

  return (
    <div className="flex flex-col gap-2">
      <Input
        variant="bordered"
        text="sm"
        aria-label={t('Search')}
        placeholder={t('Search')}
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
            event.preventDefault();
            add();
          }
        }}
      />
      <div className="flex max-h-64 flex-col overflow-auto">
        {!shown.length && !addable && (
          <p className="py-2 text-sm text-muted-foreground">
            {typed ? t('Nothing matches') : t(kind.emptyTitle)}
          </p>
        )}
        {shown.map((row) =>
          multiple ? (
            <Tick
              key={row.name}
              row={row}
              checked={isTicked(row.name)}
              onCheck={(checked) => check(row.name, checked)}
            />
          ) : (
            <Choice
              key={row.name}
              row={row}
              current={isTicked(row.name)}
              onPick={() => onDone([row.name])}
            />
          ),
        )}
        {addable && (
          <Button type="button" variant="ghost" className="justify-start" onClick={add}>
            <IconPlus />
            {t('Add “{{name}}”', { name: typed })}
          </Button>
        )}
      </div>
      {multiple && (
        <Button type="button" onClick={() => onDone(ticked)}>
          {t('Apply selection')}
        </Button>
      )}
    </div>
  );
};

/**
 * Picks from a kind's list as the add-on library does: a search, the records with their pictures,
 * and a name the list lacks added new. Many are ticked and applied; one is picked with a click.
 */
export const PlacePicker = ({
  kind,
  label,
  picked,
  multiple,
  onApply,
}: {
  kind: PlaceKind;
  label: string;
  picked: string[];
  multiple: boolean;
  onApply: (names: string[]) => void;
}) => {
  const [open, setOpen] = useState(false);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Popover.Trigger render={<Button type="button" variant="outline" className="self-start" />}>
        <kind.icon />
        {label}
      </Popover.Trigger>
      <Popover.Content align="start" className="w-80" aria-label={label}>
        {/* The search and ticks are no form fields until applied: their events stop here, before
            React carries them through the portal to a form that tracks its changes. */}
        <div
          className="contents"
          onInput={(event) => event.stopPropagation()}
          onChange={(event) => event.stopPropagation()}
        >
          {open && (
            <List
              kind={kind}
              picked={picked}
              multiple={multiple}
              onDone={(names) => {
                onApply(names);
                setOpen(false);
              }}
            />
          )}
        </div>
      </Popover.Content>
    </Popover>
  );
};
