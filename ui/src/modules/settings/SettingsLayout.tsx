import { IconChevronLeft, IconLayoutGrid } from '@tabler/icons-react';
import { AppLayout, NavigationMenuLinkItem, Sidebar } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router-dom';
import { useAccess } from '~/lib/access.tsx';
import { SETTINGS_HOME, settingsByGroup } from './sections.ts';

/** Settings have the sidebar to themselves: a way back, the summary page, then each group's pages. */
export const SettingsLayout = ({ back, children }: { back: string; children: ReactNode }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const { pathname } = useLocation();
  const onHome = pathname === SETTINGS_HOME || pathname === `${SETTINGS_HOME}/`;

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
          <Sidebar.Group variant="compact">
            <Sidebar.Menu>
              <Sidebar.MenuItem>
                <Sidebar.MenuButton
                  isActive={onHome}
                  aria-current={onHome ? 'page' : undefined}
                  render={<Link to={SETTINGS_HOME} />}
                >
                  <IconLayoutGrid className="text-accent-foreground" />
                  <span>{t('All settings')}</span>
                </Sidebar.MenuButton>
              </Sidebar.MenuItem>
            </Sidebar.Menu>
          </Sidebar.Group>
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
