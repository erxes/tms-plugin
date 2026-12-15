import { IconBooks } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, Checkbox, Input, Popover, Spinner } from 'erxes-ui';
import { useDeferredValue, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorText } from '~/components/Page.tsx';
import type { Outputs, Tour } from '~/lib/api.ts';
import { label, money } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';

type LibraryAddon = Outputs['addonLibrary']['list']['items'][number];

// The first matches of what the member typed.
const MATCHES = 50;

const Item = ({
  item,
  currency,
  checked,
  onCheck,
}: {
  item: LibraryAddon;
  currency: string;
  checked: boolean;
  onCheck: (checked: boolean) => void;
}) => {
  const { t } = useTranslation('tms');
  const other = item.currency !== currency;
  const id = useId();

  return (
    <div className="flex items-start gap-2 py-1 text-sm">
      <Checkbox
        id={id}
        className="mt-0.5"
        disabled={other}
        checked={checked}
        onCheckedChange={(next) => onCheck(next)}
      />
      <label htmlFor={id} className="flex min-w-0 flex-col">
        <span className="truncate font-medium">{item.name}</span>
        <span className="text-xs text-muted-foreground">
          {other
            ? t('In {{currency}}, not the tour’s currency', { currency: item.currency })
            : `${money(item.price, item.currency)} · ${label(item.unit)}`}
        </span>
      </label>
    </div>
  );
};

const Picker = ({ tour, onDone }: { tour: Tour; onDone: () => void }) => {
  const { t } = useTranslation('tms');
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const term = useDeferredValue(search.trim());

  const library = useQuery(
    orpc.addonLibrary.list.queryOptions({
      input: { search: term || undefined, limit: MATCHES },
    }),
  );

  const add = useMutation(
    orpc.addons.addFromLibrary.mutationOptions(useAfterChange([orpc.addons.key()], onDone)),
  );

  const items = (library.data?.items ?? []).filter((item) => item.active);

  const check = (id: string, checked: boolean) =>
    setPicked((now) => (checked ? [...now, id] : now.filter((one) => one !== id)));

  return (
    <div className="flex flex-col gap-2">
      <Input
        variant="bordered"
        text="sm"
        aria-label={t('Search the library')}
        placeholder={t('Search the library')}
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      <div className="flex max-h-64 flex-col overflow-auto">
        {library.isPending && <Spinner />}
        {library.error && <ErrorText error={library.error} />}
        {!library.isPending && !items.length && (
          <p className="py-2 text-sm text-muted-foreground">{t('No library add-ons on sale')}</p>
        )}
        {items.map((item) => (
          <Item
            key={item.id}
            item={item}
            currency={tour.currency}
            checked={picked.includes(item.id)}
            onCheck={(checked) => check(item.id, checked)}
          />
        ))}
      </div>
      <Button
        disabled={!picked.length || add.isPending}
        onClick={() => add.mutate({ tourId: tour.id, ids: picked })}
      >
        {t('Add to tour')}
      </Button>
    </div>
  );
};

/** Copies add-ons from the organisation's library into the tour, in the tour's currency only. */
export const AddFromLibrary = ({ tour }: { tour: Tour }) => {
  const { t } = useTranslation('tms');
  const [open, setOpen] = useState(false);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Popover.Trigger render={<Button variant="outline" />}>
        <IconBooks />
        {t('Add from library')}
      </Popover.Trigger>
      <Popover.Content align="end" className="w-80" aria-label={t('Add from library')}>
        {open && <Picker tour={tour} onDone={() => setOpen(false)} />}
      </Popover.Content>
    </Popover>
  );
};
