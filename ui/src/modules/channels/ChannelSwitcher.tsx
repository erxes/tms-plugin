import { IconSelector, IconSettings, IconShare } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { DropdownMenu, Sidebar } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { orpc } from '~/orpc.ts';
import { useChannel } from './useChannel.ts';

const ALL = 'all';

const Mark = () => (
  <span
    className="grid size-6 shrink-0 place-items-center rounded bg-muted text-muted-foreground group-data-checked:bg-primary/10 group-data-checked:text-primary-text"
    aria-hidden
  >
    <IconShare className="size-4" />
  </span>
);

/** Picks the sales channel the TMS pages show, at the top of the sidebar, as PMS picks a property. */
export const ChannelSwitcher = () => {
  const { t } = useTranslation('tms');
  const [channel, setChannel] = useChannel();
  const { data } = useQuery(orpc.channels.list.queryOptions({ input: { limit: 200 } }));
  const channels = data?.items ?? [];
  const name = channels.find((item) => item.id === channel)?.name ?? t('All channels');

  return (
    <Sidebar.MenuItem className="mb-2">
      <DropdownMenu>
        <DropdownMenu.Trigger render={<Sidebar.MenuButton size="lg" tooltip={name} />}>
          <IconShare className="text-muted-foreground" aria-hidden />
          <span className="min-w-0 flex-1 truncate">{name}</span>
          <span className="sr-only">{t('Switch channel')}</span>
          <IconSelector
            className="text-muted-foreground group-data-[collapsible=icon]:hidden"
            aria-hidden
          />
        </DropdownMenu.Trigger>
        <DropdownMenu.Content
          align="start"
          sideOffset={6}
          className="flex max-h-popup w-(--anchor-width) min-w-48 max-w-sm flex-col overflow-hidden"
        >
          <DropdownMenu.Label className="shrink-0">{t('Sales channels')}</DropdownMenu.Label>
          <div className="styled-scroll min-h-0 overflow-y-auto overscroll-contain">
            <DropdownMenu.RadioGroup
              value={channel ?? ALL}
              onValueChange={(value: string) => void setChannel(value === ALL ? null : value)}
            >
              <DropdownMenu.RadioItem value={ALL} className="group">
                <Mark />
                <span className="min-w-0 truncate">{t('All channels')}</span>
              </DropdownMenu.RadioItem>
              {channels.map((item) => (
                <DropdownMenu.RadioItem key={item.id} value={item.id} className="group">
                  <Mark />
                  <span className="min-w-0 truncate">{item.name}</span>
                </DropdownMenu.RadioItem>
              ))}
            </DropdownMenu.RadioGroup>
          </div>
          <DropdownMenu.Separator className="shrink-0" />
          <DropdownMenu.LinkItem className="shrink-0" render={<Link to="/tms/channels" />}>
            <IconSettings aria-hidden />
            {t('Manage channels')}
          </DropdownMenu.LinkItem>
        </DropdownMenu.Content>
      </DropdownMenu>
    </Sidebar.MenuItem>
  );
};
