import { NavigationMenuLinkItem, Sidebar } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import { ChannelSwitcher } from '@/channels/ChannelSwitcher.tsx';
import { CHANNEL_PARAM, useChannel } from '@/channels/useChannel.ts';
import { useLocks } from '@/mto/membership.ts';
import { useAccess } from '~/lib/access.tsx';
import { featureAt, inMto, NAV_GROUPS, type NavLink, OVERVIEW } from '~/lib/nav.ts';
import { NavLabel } from './NavLabel.tsx';
import { SavedViewLinks } from './SavedViewLinks.tsx';

const Links = ({ links }: { links: NavLink[] }) => {
  const { t } = useTranslation('tms');
  const { pathname } = useLocation();
  const [channel] = useChannel();
  const keep = channel ? `?${new URLSearchParams({ [CHANNEL_PARAM]: channel }).toString()}` : '';

  return links.map(({ path, name, icon, recordType }) => {
    const to = `/tms/${path}`;

    return (
      <NavigationMenuLinkItem
        key={path}
        to={`${to}${keep}`}
        isActive={pathname === to || pathname.startsWith(`${to}/`)}
        icon={icon}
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
  const { can, failed, needs } = useAccess();
  const { mtoConnected } = useLocks();

  const shown = (link: NavLink) =>
    (failed !== null || can(link.action)) &&
    !needs(featureAt(link.path)) &&
    (!inMto(link.path) || mtoConnected);

  const groups = NAV_GROUPS.map((group) => ({ ...group, links: group.links.filter(shown) }));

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
                <Links links={group.links} />
              </Sidebar.Menu>
            </Sidebar.GroupContent>
          </Sidebar.Group>
        ))}
    </>
  );
};
