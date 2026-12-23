import { IconSelector, IconSettings, IconShare } from '@tabler/icons-react';
import { DropdownMenu, Sidebar } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useConfirmDiscard } from '~/components/LeaveGuard.tsx';
import { ALL_CHANNELS, useChannelOptions, useChannelLink } from './useChannel.ts';

const Mark = () => (
  <span
    className="grid size-6 shrink-0 place-items-center rounded bg-muted text-muted-foreground group-data-checked:bg-primary/10 group-data-checked:text-primary-text"
    aria-hidden
  >
    <IconShare className="size-4" />
  </span>
);

/** Picks the sales channel the TMS pages show, at the top of the sidebar, as PMS picks a property. */
export const ChannelSwitcher = ({ dirty = false }: { dirty?: boolean }) => {
  const { t } = useTranslation('tms');
  const { channel, channels, picked, pick, error } = useChannelOptions();
  const link = useChannelLink();
  const confirm = useConfirmDiscard();

  const switchTo = async (id: string) => {
    if (id !== (picked ?? ALL_CHANNELS) && (!dirty || (await confirm()))) pick(id);
  };

  const name =
    channel?.name ?? (picked ? (error ? t('No such channel') : t('Loading…')) : t('All channels'));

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
              value={picked ?? ALL_CHANNELS}
              onValueChange={(id: string) => void switchTo(id)}
            >
              <DropdownMenu.RadioItem value={ALL_CHANNELS} className="group">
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
          <DropdownMenu.LinkItem className="shrink-0" render={<Link to={link('/tms/channels')} />}>
            <IconSettings aria-hidden />
            {t('Manage channels')}
          </DropdownMenu.LinkItem>
        </DropdownMenu.Content>
      </DropdownMenu>
    </Sidebar.MenuItem>
  );
};
