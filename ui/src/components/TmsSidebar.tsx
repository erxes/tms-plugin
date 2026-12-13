import { IconLock } from '@tabler/icons-react';
import { NavigationMenuLinkItem, Sidebar } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import { ChannelSwitcher } from '@/channels/ChannelSwitcher.tsx';
import { CHANNEL_PARAM, useChannel } from '@/channels/useChannel.ts';
import { useMtoMembership } from '@/mto/membership.ts';
import { useAccess } from '~/lib/access.tsx';
import { NAV_GROUPS, type NavLink, OVERVIEW } from '~/lib/nav.ts';
import { NavLabel } from './NavLabel.tsx';
import { SavedViewLinks } from './SavedViewLinks.tsx';

/** `locked`: MTO's members' pages show a lock until the company's MTO membership is active. */
const Links = ({ links, locked = false }: { links: NavLink[]; locked?: boolean }) => {
  const { t } = useTranslation('tms');
  const { pathname } = useLocation();
  const [channel] = useChannel();
  const keep = channel ? `?${new URLSearchParams({ [CHANNEL_PARAM]: channel }).toString()}` : '';

  return links.map(({ path, name, icon, recordType, mtoPage }) => {
    const to = `/tms/${path}`;

    return (
      <NavigationMenuLinkItem
        key={path}
        to={`${to}${keep}`}
        isActive={pathname === to || pathname.startsWith(`${to}/`)}
        icon={locked && mtoPage ? IconLock : icon}
        name={t(name)}
        label={<NavLabel>{t(name)}</NavLabel>}
        action={
          recordType && <SavedViewLinks recordType={recordType} path={to} channel={channel} />
        }
      />
    );
  });
};

/** The channel switcher and Overview on top, then the pages in labelled groups, as eCommerce does. */
export const TmsSidebar = () => {
  const { t } = useTranslation('tms');
  const { can, failed } = useAccess();
  const shown = (link: NavLink) => failed !== null || can(link.action);
  const groups = NAV_GROUPS.map((group) => ({ ...group, links: group.links.filter(shown) }));
  const membership = useMtoMembership(can('tms.mto.register'));
  const locked = membership.data?.active !== true;

  return (
    <>
      <Sidebar.Group variant="flush">
        <Sidebar.GroupContent>
          <Sidebar.Menu>
            {shown(OVERVIEW) && <ChannelSwitcher />}
            <Links links={[OVERVIEW].filter(shown)} />
          </Sidebar.Menu>
        </Sidebar.GroupContent>
      </Sidebar.Group>
      {groups
        .filter((group) => group.links.length)
        .map((group) => (
          <Sidebar.Group key={group.name} variant="compact">
            <Sidebar.GroupLabel>{t(group.name)}</Sidebar.GroupLabel>
            <Sidebar.GroupContent>
              <Sidebar.Menu>
                <Links links={group.links} locked={locked} />
              </Sidebar.Menu>
            </Sidebar.GroupContent>
          </Sidebar.Group>
        ))}
    </>
  );
};
