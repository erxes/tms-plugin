import { IconCalendar, IconRoute } from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Button, Combobox, Command, PanelFormRow, Popover } from 'erxes-ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FormInput } from '~/components/Forms.tsx';
import { ErrorText } from '~/components/Page.tsx';
import type { Outputs } from '~/lib/api.ts';
import { pagesOf, rowsOf } from '~/lib/paging.ts';
import { orpc } from '~/orpc.ts';
import { useChannel } from '@/channels/useChannel.ts';
import { LANGUAGE_NAMES } from './languages.ts';

type Summary = Outputs['itineraryTemplates']['list']['items'][number];

export const useTemplates = (channel: string | null, search = '') =>
  useInfiniteQuery(
    orpc.itineraryTemplates.list.infiniteOptions(
      pagesOf({ channelId: channel ?? undefined, search, limit: 50 }),
    ),
  );

export const useTemplateDetails = () => {
  const { t } = useTranslation('tms');

  return (row: Summary) => {
    const length =
      row.durationDays === 1 ? t('1 day') : t('{{days}} days', { days: row.durationDays });

    return `${length} · ${t(LANGUAGE_NAMES[row.contentLanguage])}`;
  };
};

export const TemplateChoice = () => {
  const [channel] = useChannel();

  return <Picker key={channel} channel={channel} />;
};

const Picker = ({ channel }: { channel: string | null }) => {
  const { t } = useTranslation('tms');
  const details = useTemplateDetails();
  const [days, setDays] = useState('1');
  const [selected, setSelected] = useState<Summary>();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const query = useTemplates(channel, search);
  const rows = rowsOf(query.data);
  const id = useId();

  const pick = (row?: Summary) => {
    setSelected(row);
    setOpen(false);
    setSearch('');
  };

  const label = (row: Summary) => `${row.name} · ${details(row)}`;

  return (
    <>
      <PanelFormRow label={t('Itinerary')} icon={IconRoute} htmlFor={id}>
        <input type="hidden" name="itineraryTemplateId" value={selected?.id ?? ''} />
        <Popover open={open} onOpenChange={setOpen}>
          <Combobox.Trigger id={id} variant="bordered" className="w-full">
            <Combobox.Value
              value={selected ? label(selected) : undefined}
              placeholder={t('No template')}
            />
          </Combobox.Trigger>
          <Combobox.Content>
            <Command shouldFilter={false}>
              <Command.Input placeholder={t('Search')} value={search} onValueChange={setSearch} />
              <Command.List>
                {selected && (
                  <Command.Item value="none" onSelect={() => pick()}>
                    {t('No template')}
                  </Command.Item>
                )}
                {rows.map((row) => (
                  <Command.Item key={row.id} value={row.id} onSelect={() => pick(row)}>
                    {label(row)}
                    <Combobox.Check checked={row.id === selected?.id} />
                  </Command.Item>
                ))}
                {query.hasNextPage && (
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={query.isFetchingNextPage}
                    onClick={() => void query.fetchNextPage()}
                  >
                    {t('Load more')}
                  </Button>
                )}
                <Command.Empty>
                  {query.isPending
                    ? t('Loading…')
                    : search
                      ? t('Nothing matches')
                      : t('Create a template in Settings → Itinerary builder.')}
                </Command.Empty>
              </Command.List>
              <ErrorText error={query.error} />
            </Command>
          </Combobox.Content>
        </Popover>
      </PanelFormRow>
      <FormInput
        label={t('Days')}
        icon={IconCalendar}
        name="durationDays"
        type="number"
        min={1}
        max={365}
        required
        readOnly={Boolean(selected)}
        value={selected?.durationDays ?? days}
        onChange={(event) => setDays(event.target.value)}
      />
    </>
  );
};
