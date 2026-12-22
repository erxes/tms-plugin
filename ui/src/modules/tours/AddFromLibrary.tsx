import { useChannel } from '@/channels/useChannel.ts';
import { IconBooks } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, Combobox, EntityPicker, Popover } from 'erxes-ui';
import { useDeferredValue, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Outputs, Tour } from '~/lib/api.ts';
import { label, money } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';

type LibraryAddon = Outputs['addonLibrary']['list']['items'][number];

// The first matches of what the member typed.
const MATCHES = 50;

const Item = ({ item, currency }: { item: LibraryAddon; currency: string }) => {
  const { t } = useTranslation('tms');
  const other = item.currency !== currency;

  return (
    <span className="flex min-w-0 flex-col">
      <span className={other ? 'truncate text-muted-foreground' : 'truncate'}>{item.name}</span>
      <span className="text-xs text-muted-foreground">
        {other
          ? t('In {{currency}}, not the tour’s currency', { currency: item.currency })
          : `${money(item.price, item.currency)} · ${label(item.unit)}`}
      </span>
    </span>
  );
};

const Picker = ({
  tour,
  channel,
  onDone,
}: {
  tour: Tour;
  channel: string | null;
  onDone: () => void;
}) => {
  const { t } = useTranslation('tms');
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const term = useDeferredValue(search.trim());

  const library = useQuery(
    orpc.addonLibrary.list.queryOptions({
      input: { channelId: channel ?? undefined, search: term || undefined, limit: MATCHES },
    }),
  );

  const add = useMutation(
    orpc.addons.addFromLibrary.mutationOptions(useAfterChange([orpc.addons.key()], onDone)),
  );

  const items = (library.data?.items ?? []).filter((item) => item.active);

  // One in another currency is shown, saying so, and can't be ticked.
  const sellable = (id: string) =>
    items.some((item) => item.id === id && item.currency === tour.currency);

  return (
    <>
      <EntityPicker
        items={items}
        itemKey={(item) => ({ id: item.id, label: item.name })}
        renderItem={(item) => <Item item={item} currency={tour.currency} />}
        value={picked}
        onValueChange={(ids) => setPicked(ids.filter(sellable))}
        multiple
        keepOrder
        loading={library.isPending}
        error={library.error}
        onSearchChange={setSearch}
        searchPlaceholder={t('Search the library')}
      />
      <div className="border-t p-2">
        <Button
          className="w-full"
          disabled={!picked.length || add.isPending}
          onClick={() => add.mutate({ tourId: tour.id, ids: picked })}
        >
          {picked.length ? t('Add {{count}} to tour', { count: picked.length }) : t('Add to tour')}
        </Button>
      </div>
    </>
  );
};

/** Copies add-ons from the organisation's library into the tour, in the tour's currency only. */
export const AddFromLibrary = ({ tour }: { tour: Tour }) => {
  const { t } = useTranslation('tms');
  const [channel] = useChannel();
  const [open, setOpen] = useState(false);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Popover.Trigger render={<Button variant="outline" />}>
        <IconBooks />
        {t('Add from library')}
      </Popover.Trigger>
      <Combobox.Content align="end" aria-label={t('Add from library')}>
        {open && (
          <Picker key={channel} channel={channel} tour={tour} onDone={() => setOpen(false)} />
        )}
      </Combobox.Content>
    </Popover>
  );
};
