import { IconBooks, IconCheck } from '@tabler/icons-react';
import { Button, Checkbox, Input, Popover, Spinner } from 'erxes-ui';
import { type ReactNode, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorText } from './Page.tsx';

/** A record a library offers: its name, a muted line under it and, if it has one, its picture. */
export interface LibraryRow {
  id: string;
  name: string;
  detail: string;
  picture?: ReactNode;
  disabled?: boolean;
}

const RowName = ({ row }: { row: LibraryRow }) => (
  <>
    {row.picture}
    <span className="flex min-w-0 flex-col text-left">
      <span className="truncate font-medium">{row.name}</span>
      <span className="text-xs text-muted-foreground">{row.detail}</span>
    </span>
  </>
);

const Tick = ({
  row,
  checked,
  onCheck,
}: {
  row: LibraryRow;
  checked: boolean;
  onCheck: (checked: boolean) => void;
}) => {
  const id = useId();

  return (
    <div className="flex items-center gap-2 py-1 text-sm">
      <Checkbox
        id={id}
        disabled={row.disabled}
        checked={checked}
        onCheckedChange={(next) => onCheck(next)}
      />
      <label htmlFor={id} className="flex min-w-0 items-center gap-2">
        <RowName row={row} />
      </label>
    </div>
  );
};

const Choice = ({
  row,
  current,
  onPick,
}: {
  row: LibraryRow;
  current: boolean;
  onPick: () => void;
}) => (
  <button
    type="button"
    aria-pressed={current}
    disabled={row.disabled}
    onClick={onPick}
    className="flex items-center gap-2 rounded-md p-1 text-sm hover:bg-accent"
  >
    <RowName row={row} />
    {current && <IconCheck className="ml-auto size-4" aria-hidden />}
  </button>
);

interface ListProps {
  rows: LibraryRow[];
  search: string;
  onSearch: (search: string) => void;
  pending?: boolean;
  error?: Error | null;
  empty: string;
  /** The ids ticked when it opens. */
  picked?: string[];
  /** Ticks many and applies them with `confirm`; without it, a click picks one. */
  confirm?: string;
  /** Whether `confirm` needs a tick: adding needs one, replacing a selection does not. */
  needsPick?: boolean;
  busy?: boolean;
  onDone: (ids: string[]) => void;
}

/** A library's search and records, ticked or picked, as every "from library" popover shows them. */
export const LibraryList = ({
  rows,
  search,
  onSearch,
  pending = false,
  error,
  empty,
  picked = [],
  confirm,
  needsPick = false,
  busy = false,
  onDone,
}: ListProps) => {
  const { t } = useTranslation('tms');
  const [ticked, setTicked] = useState(picked);

  const check = (id: string, checked: boolean) =>
    setTicked((now) => (checked ? [...now, id] : now.filter((one) => one !== id)));

  return (
    <div className="flex flex-col gap-2">
      <Input
        variant="bordered"
        text="sm"
        aria-label={t('Search')}
        placeholder={t('Search')}
        value={search}
        onChange={(event) => onSearch(event.target.value)}
      />
      <div className="flex max-h-64 flex-col overflow-auto">
        {pending && <Spinner />}
        {error && <ErrorText error={error} />}
        {!pending && !rows.length && (
          <p className="py-2 text-sm text-muted-foreground">
            {search.trim() ? t('Nothing matches') : empty}
          </p>
        )}
        {rows.map((row) =>
          confirm ? (
            <Tick
              key={row.id}
              row={row}
              checked={ticked.includes(row.id)}
              onCheck={(checked) => check(row.id, checked)}
            />
          ) : (
            <Choice
              key={row.id}
              row={row}
              current={ticked.includes(row.id)}
              onPick={() => onDone([row.id])}
            />
          ),
        )}
      </div>
      {confirm && (
        <Button
          type="button"
          disabled={busy || (needsPick && !ticked.length)}
          onClick={() => onDone(ticked)}
        >
          {confirm}
        </Button>
      )}
    </div>
  );
};

/** The button that opens a library's list beside it; `children` draws the list while open. */
export const LibraryPopover = ({
  label,
  align = 'start',
  children,
}: {
  label: string;
  align?: 'start' | 'end';
  children: (close: () => void) => ReactNode;
}) => {
  const [open, setOpen] = useState(false);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Popover.Trigger render={<Button type="button" variant="outline" />}>
        <IconBooks />
        {label}
      </Popover.Trigger>
      <Popover.Content align={align} className="w-80" aria-label={label}>
        {/* The search and ticks are no form fields until applied: their events stop here, before
            React carries them through the portal to a form that tracks its changes. */}
        <div
          className="contents"
          onInput={(event) => event.stopPropagation()}
          onChange={(event) => event.stopPropagation()}
        >
          {open && children(() => setOpen(false))}
        </div>
      </Popover.Content>
    </Popover>
  );
};
