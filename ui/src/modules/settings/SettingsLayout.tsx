import { IconChevronLeft } from '@tabler/icons-react';
import { AppLayout, NavigationMenuLinkItem, Sidebar } from 'erxes-ui';
import { createContext, useContext, useEffect, type ReactNode, useState } from 'react';
import { useChannelLink } from '@/channels/useChannel.ts';
import { useTranslation } from 'react-i18next';
import { ChannelSwitcher } from '@/channels/ChannelSwitcher.tsx';
import { Link, useLocation } from 'react-router-dom';
import { NavLabel } from '~/components/NavLabel.tsx';
import { useAccess } from '~/lib/access.tsx';
import { SETTINGS_HOME, settingsByGroup } from './sections.ts';

const ChannelDirty = createContext<((dirty: boolean) => void) | null>(null);

export const useChannelDirty = (dirty: boolean) => {
  const setDirty = useContext(ChannelDirty);

  useEffect(() => {
    setDirty?.(dirty);

    return () => setDirty?.(false);
  }, [dirty, setDirty]);
};

/** Settings have the sidebar to themselves: a way back, then each group's pages. */
export const SettingsLayout = ({ back, children }: { back: string; children: ReactNode }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const link = useChannelLink();
  const { pathname } = useLocation();

  const [dirty, setDirty] = useState(false);

  return (
    <AppLayout
      id="tms:settings"
      title={t('Tour settings')}
      sidebar={
        <>
          {/* As core's own Settings: the way back pinned on top, then each group's pages. */}
          <Sidebar.Header variant="sticky">
            <Sidebar.Menu>
              <Sidebar.MenuItem>
                <Sidebar.MenuButton render={<Link to={back} />}>
                  <IconChevronLeft />
                  <span>{t('Back to Tours')}</span>
                </Sidebar.MenuButton>
              </Sidebar.MenuItem>
              {can('tms.tour.view') && <ChannelSwitcher dirty={dirty} />}
            </Sidebar.Menu>
          </Sidebar.Header>
          {settingsByGroup(can).map(({ group, sections }) => (
            <Sidebar.Group key={group} variant="compact">
              <Sidebar.GroupLabel>{t(group)}</Sidebar.GroupLabel>
              <Sidebar.GroupContent>
                <Sidebar.Menu>
                  {sections.map(({ id, name, icon }) => (
                    <NavigationMenuLinkItem
                      key={id}
                      to={link(`${SETTINGS_HOME}/${id}`)}
                      isActive={
                        pathname === `${SETTINGS_HOME}/${id}` ||
                        pathname.startsWith(`${SETTINGS_HOME}/${id}/`)
                      }
                      icon={icon}
                      name={t(name)}
                      label={<NavLabel>{t(name)}</NavLabel>}
                    />
                  ))}
                </Sidebar.Menu>
              </Sidebar.GroupContent>
            </Sidebar.Group>
          ))}
        </>
      }
    >
      <ChannelDirty value={setDirty}>{children}</ChannelDirty>
    </AppLayout>
  );
};
