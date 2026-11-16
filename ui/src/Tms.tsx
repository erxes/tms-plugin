import {
  IconBuildingStore,
  IconCalendarEvent,
  IconChartBar,
  IconLayoutDashboard,
  IconMap2,
  IconSettings,
  IconShare,
  IconTicket,
  IconUsersGroup,
} from '@tabler/icons-react';
import {
  AppLayout,
  AppLayoutFooterLink,
  NavigationMenuLinkItem,
  RecordPage,
  Sidebar,
  Spinner,
} from 'erxes-ui';
import { type ComponentType, lazy, Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, Route, Routes, useParams } from 'react-router-dom';
import { type Action, AccessGuard, useAccess } from './lib/access.tsx';
import {
  BOOKING,
  CHANNEL,
  DEPARTURE,
  LIST_PATHS,
  RESOURCE,
  type RecordType,
  SUPPLIER,
  TOUR,
} from './lib/records.ts';

/** Loads a page's named export on first visit, so each page ships as its own chunk. */
const page = <K extends string>(loader: () => Promise<Record<K, ComponentType>>, name: K) =>
  lazy(async () => ({ default: (await loader())[name] }));

const NAV = [
  { name: 'Overview', path: 'overview', icon: IconLayoutDashboard, action: 'tms.tour.view' },
  { name: 'Tours', path: 'tours', icon: IconMap2, action: 'tms.tour.view' },
  { name: 'Departures', path: 'departures', icon: IconCalendarEvent, action: 'tms.tour.view' },
  { name: 'Bookings', path: 'bookings', icon: IconTicket, action: 'tms.booking.view' },
  { name: 'Resources', path: 'resources', icon: IconUsersGroup, action: 'tms.tour.view' },
  { name: 'Suppliers', path: 'suppliers', icon: IconBuildingStore, action: 'tms.tour.view' },
  { name: 'Channels', path: 'channels', icon: IconShare, action: 'tms.tour.view' },
  { name: 'Reports', path: 'reports', icon: IconChartBar, action: 'tms.cost.view' },
] as const satisfies { name: string; path: string; icon: ComponentType; action: Action }[];

/** A record's own page, where the panel's expand button leads (`detailPath`). */
const recordPage = (contentType: RecordType, action: Action) => {
  const Component = () => <RecordPage contentType={contentType} contentId={useParams().id ?? ''} />;

  return { path: `${LIST_PATHS[contentType]}/:id`, action, Component };
};

const ROUTES: { path: string; action: Action; Component: ComponentType }[] = [
  recordPage(BOOKING, 'tms.booking.view'),
  recordPage(DEPARTURE, 'tms.tour.view'),
  recordPage(TOUR, 'tms.tour.view'),
  recordPage(SUPPLIER, 'tms.tour.view'),
  recordPage(RESOURCE, 'tms.tour.view'),
  recordPage(CHANNEL, 'tms.tour.view'),
  {
    path: 'overview',
    action: 'tms.tour.view',
    Component: page(() => import('./overview/OverviewPage.tsx'), 'OverviewPage'),
  },
  {
    path: 'tours',
    action: 'tms.tour.view',
    Component: page(() => import('./tours/ToursPage.tsx'), 'ToursPage'),
  },
  {
    path: 'departures',
    action: 'tms.tour.view',
    Component: page(() => import('./departures/DeparturesPage.tsx'), 'DeparturesPage'),
  },
  {
    path: 'bookings',
    action: 'tms.booking.view',
    Component: page(() => import('./bookings/BookingsPage.tsx'), 'BookingsPage'),
  },
  {
    path: 'resources',
    action: 'tms.tour.view',
    Component: page(() => import('./resources/ResourcesPage.tsx'), 'ResourcesPage'),
  },
  {
    path: 'suppliers',
    action: 'tms.tour.view',
    Component: page(() => import('./suppliers/SuppliersPage.tsx'), 'SuppliersPage'),
  },
  {
    path: 'channels',
    action: 'tms.tour.view',
    Component: page(() => import('./channels/ChannelsPage.tsx'), 'ChannelsPage'),
  },
  {
    path: 'reports',
    action: 'tms.cost.view',
    Component: page(() => import('./reports/ReportsPage.tsx'), 'ReportsPage'),
  },
  {
    path: 'settings',
    action: 'tms.settings.manage',
    Component: page(() => import('./settings/SettingsPage.tsx'), 'SettingsPage'),
  },
];

const Loading = () => (
  <div className="flex h-full items-center justify-center">
    <Spinner />
  </div>
);

const TmsSidebar = () => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();

  return (
    <Sidebar.Group>
      <Sidebar.GroupContent>
        <Sidebar.Menu>
          {NAV.filter((item) => can(item.action)).map(({ path, name, icon }) => (
            <NavigationMenuLinkItem key={path} to={`/tms/${path}`} icon={icon} name={t(name)} />
          ))}
        </Sidebar.Menu>
      </Sidebar.GroupContent>
    </Sidebar.Group>
  );
};

/** The page module web renders under `/tms/*` (loaded as `tms_ui/tms`). */
export const Tms = () => {
  const { t } = useTranslation('tms');
  const { can, loading } = useAccess();
  const home = NAV.find((item) => can(item.action))?.path ?? 'overview';

  return (
    <AppLayout
      id="tms"
      title={t('Tours')}
      sidebar={<TmsSidebar />}
      footer={
        can('tms.settings.manage') && (
          <AppLayoutFooterLink to="/tms/settings" name={t('Settings')} icon={IconSettings} />
        )
      }
    >
      {loading ? (
        <Loading />
      ) : (
        <Suspense fallback={<Loading />}>
          <Routes>
            {ROUTES.map(({ path, action, Component }) => (
              <Route
                key={path}
                path={path}
                element={
                  <AccessGuard action={action}>
                    <Component />
                  </AccessGuard>
                }
              />
            ))}
            <Route path="*" element={<Navigate to={`/tms/${home}`} replace />} />
          </Routes>
        </Suspense>
      )}
    </AppLayout>
  );
};
