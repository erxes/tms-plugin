import { IconCalendar, IconRoute } from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Button, Combobox, Command, Label, PanelFormRow, Popover } from 'erxes-ui';
import { type ReactNode, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FormInput } from '~/components/Forms.tsx';
import { ErrorText } from '~/components/Page.tsx';
import type { Outputs } from '~/lib/api.ts';
import { pagesOf, rowsOf } from '~/lib/paging.ts';
import { orpc } from '~/orpc.ts';
import { useChannel } from '@/channels/useChannel.ts';
import { LANGUAGE_NAMES } from './languages.ts';

export type Summary = Outputs['itineraryTemplates']['list']['items'][number];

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
  const [days, setDays] = useState('1');
  const [selected, setSelected] = useState<Summary>();

  return (
    <>
      <input type="hidden" name="itineraryTemplateId" value={selected?.id ?? ''} />
      <TemplatePicker
        channel={channel}
        selected={selected}
        onPick={setSelected}
        onClear={() => setSelected(undefined)}
      />
      <FormInput
        label={t('Days')}
        icon={IconCalendar}
        name="durationDays"
        type="number"
        min={1}
        max={365}
        required
        readOnly={Boolean(selected)}
        hint={
          selected
            ? t('Days and language come from the template ({{language}}).', {
                language: t(LANGUAGE_NAMES[selected.contentLanguage]),
              })
            : undefined
        }
        value={selected?.durationDays ?? days}
        onChange={(event) => setDays(event.target.value)}
      />
    </>
  );
};

interface PickerProps {
  channel: string | null;
  selected?: Summary;
  onPick: (row: Summary) => void;
  onClear?: () => void;
  disabled?: boolean;
}

const PickerRow = ({
  id,
  creating,
  children,
}: {
  id: string;
  creating: boolean;
  children: ReactNode;
}) => {
  const { t } = useTranslation('tms');

  if (creating)
    return (
      <PanelFormRow label={t('Itinerary')} icon={IconRoute} htmlFor={id}>
        {children}
      </PanelFormRow>
    );

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-3 px-3">
      <Label htmlFor={id} variant="muted">
        <span className="flex items-center gap-2">
          <IconRoute className="size-4" aria-hidden />
          {t('Itinerary template')}
        </span>
      </Label>
      <div className="min-w-0 flex-1 basis-48">{children}</div>
    </div>
  );
};

export const TemplatePicker = ({ channel, selected, onPick, onClear, disabled }: PickerProps) => {
  const { t } = useTranslation('tms');
  const details = useTemplateDetails();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const query = useTemplates(channel, search);
  const rows = rowsOf(query.data);
  const id = useId();

  const choose = (row?: Summary) => {
    if (row) onPick(row);
    else onClear?.();
    setOpen(false);
    setSearch('');
  };

  const label = (row: Summary) => `${row.name} · ${details(row)}`;

  return (
    <PickerRow id={id} creating={!!onClear}>
      <Popover open={open} onOpenChange={setOpen}>
        <Combobox.Trigger disabled={disabled} id={id} variant="bordered" className="w-full">
          <Combobox.Value
            value={selected ? (onClear ? selected.name : label(selected)) : undefined}
            placeholder={onClear ? t('Choose a template or start blank') : t('Choose a template')}
          />
        </Combobox.Trigger>
        <Combobox.Content>
          <Command shouldFilter={false}>
            <Command.Input placeholder={t('Search')} value={search} onValueChange={setSearch} />
            <Command.List>
              {selected && onClear && (
                <Command.Item value="none" onSelect={() => choose()}>
                  {t('No template')}
                </Command.Item>
              )}
              {rows.map((row) => (
                <Command.Item key={row.id} value={row.id} onSelect={() => choose(row)}>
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
    </PickerRow>
  );
};
