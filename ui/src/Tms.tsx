import { IconSettings } from '@tabler/icons-react';
import { addPluginStyles, AppLayout, AppLayoutFooterLink, RecordPage, Spinner } from 'erxes-ui';
import { type ComponentType, lazy, type ReactNode, Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, Route, Routes, useParams } from 'react-router-dom';
import { type Action, AccessFailed, AccessGuard, useAccess, type WayOut } from '~/lib/access.tsx';
import {
  ADDON_LIBRARY,
  BOOKING,
  DESTINATION,
  CHANNEL,
  ENQUIRY,
  DEPARTURE,
  LIST_PATHS,
  MTO_JOB,
  HOLD,
  PAYMENT,
  PRICE,
  PROMOTION,
  QUOTATION,
  RESOURCE,
  type RecordType,
  SUPPLIER,
  TOUR,
  TOUR_ADDON,
  TOUR_CATEGORY,
  WAITLIST,
} from '~/lib/records.ts';
import { inMto, MTO_REGISTRATION, NAV } from '~/lib/nav.ts';
import { PLUGIN } from '~/orpc.ts';
import { registerTranslations } from '~/i18n/i18n.ts';
import { SETTINGS_HOME, settingsAction } from '@/settings/sections.ts';
import { SettingsLayout } from '@/settings/SettingsLayout.tsx';
import { useLocks } from '@/mto/membership.ts';
import { TmsSidebar } from '~/components/TmsSidebar.tsx';
import css from './styles.css?inline';

addPluginStyles(PLUGIN, css);

registerTranslations();

/** Loads a page's named export on first visit, so each page ships as its own chunk. */
const page = <K extends string>(loader: () => Promise<Record<K, ComponentType>>, name: K) =>
  lazy(async () => ({ default: (await loader())[name] }));

/** A record's own page; `list` is the page it goes back to when it has no list of its own. */
const RecordAt = ({
  contentType,
  list = LIST_PATHS[contentType],
}: {
  contentType: RecordType;
  list?: string;
}) => (
  <RecordPage
    contentType={contentType}
    contentId={useParams().id ?? ''}
    listPath={`/${PLUGIN}/${list}`}
  />
);

const recordPage = (contentType: RecordType, name: string, action: Action, list?: string) => ({
  path: `${LIST_PATHS[contentType]}/:id`,
  name,
  action,
  Component: () => <RecordAt contentType={contentType} list={list} />,
});

/** Records kept in Tour settings, each opened at `/tms/settings/<page>/<id>`. */
const SETTINGS_RECORDS = [ADDON_LIBRARY, DESTINATION, TOUR_CATEGORY] as const;

const SettingsRecord = ({ contentType }: { contentType: RecordType }) => {
  const { t } = useTranslation('tms');

  return (
    <AccessGuard action="tms.tour.manage" page={t('Settings')}>
      <RecordAt contentType={contentType} />
    </AccessGuard>
  );
};

const ROUTES: { path: string; name: string; action: Action; Component: ComponentType }[] = [
  recordPage(BOOKING, 'Bookings', 'tms.booking.view'),
  recordPage(DEPARTURE, 'Departures', 'tms.tour.view'),
  recordPage(PROMOTION, 'Promo codes', 'tms.tour.view'),
  recordPage(QUOTATION, 'Quotations', 'tms.enquiry.view'),
  recordPage(WAITLIST, 'Waitlist', 'tms.booking.view'),
  recordPage(HOLD, 'Seat holds', 'tms.booking.view'),
  recordPage(PAYMENT, 'Payments', 'tms.booking.view'),
  {
    path: 'tours/:id/builder',
    name: 'Tours',
    action: 'tms.tour.view',
    Component: page(() => import('@/tours/builder/TourBuilder.tsx'), 'TourBuilder'),
  },
  recordPage(TOUR, 'Tours', 'tms.tour.view'),
  recordPage(PRICE, 'Tours', 'tms.tour.view', LIST_PATHS[TOUR]),
  recordPage(TOUR_ADDON, 'Tours', 'tms.tour.view', LIST_PATHS[TOUR]),
  recordPage(SUPPLIER, 'Suppliers', 'tms.tour.view'),
  recordPage(RESOURCE, 'Resources', 'tms.tour.view'),
  recordPage(CHANNEL, 'Channels', 'tms.tour.view'),
  recordPage(ENQUIRY, 'Enquiries', 'tms.enquiry.view'),
  recordPage(MTO_JOB, 'Job offers', 'tms.mto.register'),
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
    path: 'enquiries',
    name: 'Enquiries',
    action: 'tms.enquiry.view',
    Component: page(() => import('@/enquiries/EnquiriesPage.tsx'), 'EnquiriesPage'),
  },
  {
    path: 'quotations',
    name: 'Quotations',
    action: 'tms.enquiry.view',
    Component: page(() => import('@/quotations/QuotationsPage.tsx'), 'QuotationsPage'),
  },
  {
    path: 'bookings',
    name: 'Bookings',
    action: 'tms.booking.view',
    Component: page(() => import('@/bookings/BookingsPage.tsx'), 'BookingsPage'),
  },
  {
    path: 'waitlist',
    name: 'Waitlist',
    action: 'tms.booking.view',
    Component: page(() => import('@/waitlist/WaitlistPage.tsx'), 'WaitlistPage'),
  },
  {
    path: 'holds',
    name: 'Seat holds',
    action: 'tms.booking.view',
    Component: page(() => import('@/holds/SeatHoldsPage.tsx'), 'SeatHoldsPage'),
  },
  {
    path: 'promotions',
    name: 'Promo codes',
    action: 'tms.tour.view',
    Component: page(() => import('@/promotions/PromotionsPage.tsx'), 'PromotionsPage'),
  },
  {
    path: 'payments',
    name: 'Payments',
    action: 'tms.booking.view',
    Component: page(() => import('@/payments/PaymentsPage.tsx'), 'PaymentsPage'),
  },
  {
    path: 'operations',
    name: 'Departure operations',
    action: 'tms.tour.view',
    Component: page(() => import('@/operations/OperationsDashboard.tsx'), 'OperationsDashboard'),
  },
  {
    path: 'resources',
    name: 'Resources',
    action: 'tms.tour.view',
    Component: page(() => import('@/resources/ResourcesPage.tsx'), 'ResourcesPage'),
  },
  {
    path: 'resources/schedule',
    name: 'Weekly schedule',
    action: 'tms.tour.view',
    Component: page(() => import('@/resources/ResourceSchedule.tsx'), 'ResourceSchedule'),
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
  {
    path: 'mto/registration',
    name: 'Membership registration',
    action: 'tms.mto.register',
    Component: page(() => import('@/mto/MtoRegistration.tsx'), 'MtoRegistrationPage'),
  },
  {
    path: 'mto/jobs',
    name: 'Job offers',
    action: 'tms.mto.register',
    Component: page(() => import('@/mto/MtoJobsPage.tsx'), 'MtoJobsPage'),
  },
];

const SettingsPage = page(() => import('@/settings/SettingsPage.tsx'), 'SettingsPage');

const AppLocked = page(() => import('@/mto/AppLocked.tsx'), 'AppLocked');

const Loading = () => (
  <div className="flex h-full items-center justify-center">
    <Spinner />
  </div>
);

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
  const { appLocked } = useLocks();

  return (
    <SettingsLayout back={home}>
      <Gate>
        <AccessGuard action={settingsAction(can)} page={t('Settings')} wayOut={wayOut}>
          {appLocked ? (
            <AppLocked />
          ) : (
            <Routes>
              <Route path=":section?" element={<SettingsPage />} />
              {SETTINGS_RECORDS.map((contentType) => (
                <Route
                  key={contentType}
                  path={`${LIST_PATHS[contentType].replace('settings/', '')}/:id`}
                  element={<SettingsRecord contentType={contentType} />}
                />
              ))}
              <Route path="*" element={<Navigate to={SETTINGS_HOME} replace />} />
            </Routes>
          )}
        </AccessGuard>
      </Gate>
    </SettingsLayout>
  );
};

const Pages = ({ home, wayOut }: { home: string; wayOut?: WayOut }) => {
  const { t } = useTranslation('tms');
  const { can, failed } = useAccess();
  const { appLocked, checking } = useLocks();

  return (
    <AppLayout
      id="tms"
      title={t('Tour management')}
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
                  {appLocked && !inMto(path) ? <AppLocked /> : <Component />}
                </AccessGuard>
              }
            />
          ))}
          <Route path="*" element={checking ? <Loading /> : <Navigate to={home} replace />} />
        </Routes>
      </Gate>
    </AppLayout>
  );
};

/** The page module web renders under `/tms/*` (loaded as `tms_ui/tms`). */
export const Tms = () => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const { appLocked } = useLocks();
  const settings = { name: 'Settings', path: 'settings', action: settingsAction(can) };

  // Locked: the МТО registration, the way to unlock, rather than a locked page.
  const first = (appLocked ? [MTO_REGISTRATION] : [...NAV, settings]).find((item) =>
    can(item.action),
  );

  const home = `/tms/${first?.path ?? 'overview'}`;
  const wayOut = first && { to: home, name: t(first.name) };

  return (
    <Routes>
      <Route path="settings/*" element={<SettingsPages home={home} wayOut={wayOut} />} />
      <Route path="*" element={<Pages home={home} wayOut={wayOut} />} />
    </Routes>
  );
};
