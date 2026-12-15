import { useMutation, useQuery } from '@tanstack/react-query';
import { useDeferredValue, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LibraryList, LibraryPopover } from '~/components/LibraryPicker.tsx';
import type { Tour } from '~/lib/api.ts';
import { label, money } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';

// The first matches of what the member typed.
const MATCHES = 50;

const Picker = ({ tour, onDone }: { tour: Tour; onDone: () => void }) => {
  const { t } = useTranslation('tms');
  const [search, setSearch] = useState('');
  const term = useDeferredValue(search.trim());

  const library = useQuery(
    orpc.addonLibrary.list.queryOptions({
      input: { search: term || undefined, limit: MATCHES },
    }),
  );

  const add = useMutation(
    orpc.addons.addFromLibrary.mutationOptions(useAfterChange([orpc.addons.key()], onDone)),
  );

  const rows = (library.data?.items ?? [])
    .filter((item) => item.active)
    .map((item) => {
      const other = item.currency !== tour.currency;

      return {
        id: item.id,
        name: item.name,
        disabled: other,
        detail: other
          ? t('In {{currency}}, not the tour’s currency', { currency: item.currency })
          : `${money(item.price, item.currency)} · ${label(item.unit)}`,
      };
    });

  return (
    <LibraryList
      rows={rows}
      search={search}
      onSearch={setSearch}
      pending={library.isPending}
      error={library.error}
      empty={t('No library add-ons on sale')}
      confirm={t('Add to tour')}
      needsPick
      busy={add.isPending}
      onDone={(ids) => add.mutate({ tourId: tour.id, ids })}
    />
  );
};

/** Copies add-ons from the organisation's library into the tour, in the tour's currency only. */
export const AddFromLibrary = ({ tour }: { tour: Tour }) => {
  const { t } = useTranslation('tms');

  return (
    <LibraryPopover label={t('Add from library')} align="end">
      {(close) => <Picker tour={tour} onDone={close} />}
    </LibraryPopover>
  );
};
