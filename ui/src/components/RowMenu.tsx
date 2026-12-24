import { Combobox, Command, Popover, RecordTable } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { MenuItem } from './MoreMenu.tsx';

/** A row's actions behind "…" at its start, as core's lists have them; none, no menu. */
export const RowMenu = ({ items }: { items: MenuItem[] }) => {
  const { t } = useTranslation('tms');
  const [open, setOpen] = useState(false);
  const shown = items.filter((item) => item.shown);

  if (!shown.length) return null;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        render={<RecordTable.MoreButton aria-label={t('Actions')} className="h-full w-full" />}
      />
      <Combobox.Content>
        <Command shouldFilter={false}>
          <Command.List>
            {shown.map((item) => (
              <Command.Item
                key={item.label}
                value={item.label}
                variant={item.destructive ? 'destructive' : 'default'}
                onSelect={() => {
                  setOpen(false);
                  item.run();
                }}
              >
                <item.icon />
                {item.label}
              </Command.Item>
            ))}
          </Command.List>
        </Command>
      </Combobox.Content>
    </Popover>
  );
};

/** The same menu at the start of a card or a list item, which has no cell to size it. */
export const CardMenu = ({ items }: { items: MenuItem[] }) =>
  items.some((item) => item.shown) && (
    <div className="-my-1 -ml-1 size-8 shrink-0">
      <RowMenu items={items} />
    </div>
  );
