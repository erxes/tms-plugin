import {
  IconBuildingStore,
  IconCalendarEvent,
  IconCalendarMonth,
  IconChartBar,
  IconLayoutDashboard,
  IconMap2,
  IconSettings,
  IconShare,
  IconTicket,
  IconUsersGroup,
} from '@tabler/icons-react';
import {
  addPluginStyles,
  AppLayout,
  AppLayoutFooterLink,
  NavigationMenuLinkItem,
  RecordPage,
  Sidebar,
  Spinner,
} from 'erxes-ui';
import { type ComponentType, lazy, type ReactNode, Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, Route, Routes, useParams } from 'react-router-dom';
import { type Action, AccessFailed, AccessGuard, useAccess, type WayOut } from '~/lib/access.tsx';
import {
  BOOKING,
  CHANNEL,
  DEPARTURE,
  LIST_PATHS,
  RESOURCE,
  type RecordType,
  SUPPLIER,
  TOUR,
} from '~/lib/records.ts';
import { PLUGIN } from '~/orpc.ts';
import { registerTranslations } from '~/i18n/i18n.ts';
import { SETTINGS_HOME, settingsAction } from '@/settings/sections.ts';
import { SettingsLayout } from '@/settings/SettingsLayout.tsx';
import css from './styles.css?inline';

addPluginStyles(PLUGIN, css);

registerTranslations();

/** Loads a page's named export on first visit, so each page ships as its own chunk. */
const page = <K extends string>(loader: () => Promise<Record<K, ComponentType>>, name: K) =>
  lazy(async () => ({ default: (await loader())[name] }));

const NAV = [
  { name: 'Overview', path: 'overview', icon: IconLayoutDashboard, action: 'tms.tour.view' },
  { name: 'Tours', path: 'tours', icon: IconMap2, action: 'tms.tour.view' },
  { name: 'Departures', path: 'departures', icon: IconCalendarEvent, action: 'tms.tour.view' },
  {
    name: 'Departure calendar',
    path: 'calendar',
    icon: IconCalendarMonth,
    action: 'tms.tour.view',
  },
  { name: 'Bookings', path: 'bookings', icon: IconTicket, action: 'tms.booking.view' },
  { name: 'Resources', path: 'resources', icon: IconUsersGroup, action: 'tms.tour.view' },
  { name: 'Suppliers', path: 'suppliers', icon: IconBuildingStore, action: 'tms.tour.view' },
  { name: 'Channels', path: 'channels', icon: IconShare, action: 'tms.tour.view' },
  { name: 'Reports', path: 'reports', icon: IconChartBar, action: 'tms.cost.view' },
] as const satisfies { name: string; path: string; icon: ComponentType; action: Action }[];

const recordPage = (contentType: RecordType, name: string, action: Action) => {
  const Component = () => (
    <RecordPage
      contentType={contentType}
      contentId={useParams().id ?? ''}
      listPath={`/${PLUGIN}/${LIST_PATHS[contentType]}`}
    />
  );

  return { path: `${LIST_PATHS[contentType]}/:id`, name, action, Component };
};

const ROUTES: { path: string; name: string; action: Action; Component: ComponentType }[] = [
  recordPage(BOOKING, 'Bookings', 'tms.booking.view'),
  recordPage(DEPARTURE, 'Departures', 'tms.tour.view'),
  recordPage(TOUR, 'Tours', 'tms.tour.view'),
  recordPage(SUPPLIER, 'Suppliers', 'tms.tour.view'),
  recordPage(RESOURCE, 'Resources', 'tms.tour.view'),
  recordPage(CHANNEL, 'Channels', 'tms.tour.view'),
  {
    path: 'overview',
    name: 'Overview',
    action: 'tms.tour.view',
    Component: page(() => import('@/overview/OverviewPage.tsx'), 'OverviewPage'),
  },
  {
    path: 'tours',
    name: 'Tours',
    action: 'tms.tour.view',
    Component: page(() => import('@/tours/ToursPage.tsx'), 'ToursPage'),
  },
  {
    path: 'departures',
    name: 'Departures',
    action: 'tms.tour.view',
    Component: page(() => import('@/departures/DeparturesPage.tsx'), 'DeparturesPage'),
  },
  {
    path: 'calendar',
    name: 'Departure calendar',
    action: 'tms.tour.view',
    Component: page(() => import('@/departures/DepartureCalendar.tsx'), 'DepartureCalendar'),
  },
  {
    path: 'bookings',
    name: 'Bookings',
    action: 'tms.booking.view',
    Component: page(() => import('@/bookings/BookingsPage.tsx'), 'BookingsPage'),
  },
  {
    path: 'resources',
    name: 'Resources',
    action: 'tms.tour.view',
    Component: page(() => import('@/resources/ResourcesPage.tsx'), 'ResourcesPage'),
  },
  {
    path: 'suppliers',
    name: 'Suppliers',
    action: 'tms.tour.view',
    Component: page(() => import('@/suppliers/SuppliersPage.tsx'), 'SuppliersPage'),
  },
  {
    path: 'channels',
    name: 'Channels',
    action: 'tms.tour.view',
    Component: page(() => import('@/channels/ChannelsPage.tsx'), 'ChannelsPage'),
  },
  {
    path: 'reports',
    name: 'Reports',
    action: 'tms.cost.view',
    Component: page(() => import('@/reports/ReportsPage.tsx'), 'ReportsPage'),
  },
];

const SettingsPage = page(() => import('@/settings/SettingsPage.tsx'), 'SettingsPage');

const Loading = () => (
  <div className="flex h-full items-center justify-center">
    <Spinner />
  </div>
);

const TmsSidebar = () => {
  const { t } = useTranslation('tms');
  const { can, failed } = useAccess();

  return (
    <Sidebar.Group>
      <Sidebar.GroupContent>
        <Sidebar.Menu>
          {NAV.filter((item) => failed !== null || can(item.action)).map(({ path, name, icon }) => (
            <NavigationMenuLinkItem key={path} to={`/tms/${path}`} icon={icon} name={t(name)} />
          ))}
        </Sidebar.Menu>
      </Sidebar.GroupContent>
    </Sidebar.Group>
  );
};

const Gate = ({ children }: { children: ReactNode }) => {
  const { failed, loading, retry } = useAccess();

  if (loading) return <Loading />;

  if (failed) return <AccessFailed error={failed} retry={retry} />;

  return <Suspense fallback={<Loading />}>{children}</Suspense>;
};

/** Settings, each on its own page: `/tms/settings/<section>`, with the sidebar to themselves. */
const SettingsPages = ({ home, wayOut }: { home: string; wayOut?: WayOut }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();

  return (
    <SettingsLayout back={home}>
      <Gate>
        <AccessGuard action={settingsAction(can)} page={t('Settings')} wayOut={wayOut}>
          <Routes>
            <Route path=":section?" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to={SETTINGS_HOME} replace />} />
          </Routes>
        </AccessGuard>
      </Gate>
    </SettingsLayout>
  );
};

const Pages = ({ home, wayOut }: { home: string; wayOut?: WayOut }) => {
  const { t } = useTranslation('tms');
  const { can, failed } = useAccess();

  return (
    <AppLayout
      id="tms"
      title={t('Tours')}
      sidebar={<TmsSidebar />}
      footer={
        (failed !== null || can(settingsAction(can))) && (
          <AppLayoutFooterLink to={SETTINGS_HOME} name={t('Settings')} icon={IconSettings} />
        )
      }
    >
      <Gate>
        <Routes>
          {ROUTES.map(({ path, name, action, Component }) => (
            <Route
              key={path}
              path={path}
              element={
                <AccessGuard action={action} page={t(name)} wayOut={wayOut}>
                  <Component />
                </AccessGuard>
              }
            />
          ))}
          <Route path="*" element={<Navigate to={home} replace />} />
        </Routes>
      </Gate>
    </AppLayout>
  );
};

/** The page module web renders under `/tms/*` (loaded as `tms_ui/tms`). */
export const Tms = () => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const settings = { name: 'Settings', path: 'settings', action: settingsAction(can) };
  const first = [...NAV, settings].find((item) => can(item.action));
  const home = `/tms/${first?.path ?? 'overview'}`;
  const wayOut = first && { to: home, name: t(first.name) };

  return (
    <Routes>
      <Route path="settings/*" element={<SettingsPages home={home} wayOut={wayOut} />} />
      <Route path="*" element={<Pages home={home} wayOut={wayOut} />} />
    </Routes>
  );
};
