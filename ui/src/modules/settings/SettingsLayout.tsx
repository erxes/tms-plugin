import { IconChevronLeft } from '@tabler/icons-react';
import { AppLayout, NavigationMenuLinkItem, Sidebar } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { NavLabel } from '~/components/NavLabel.tsx';
import { useAccess } from '~/lib/access.tsx';
import { SETTINGS_HOME, settingsByGroup } from './sections.ts';

/** Settings have the sidebar to themselves: a way back, then each group's pages. */
export const SettingsLayout = ({ back, children }: { back: string; children: ReactNode }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();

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
                      to={`${SETTINGS_HOME}/${id}`}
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
      {children}
    </AppLayout>
  );
};
