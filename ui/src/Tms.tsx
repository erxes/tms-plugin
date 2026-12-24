import { IconSettings } from '@tabler/icons-react';
import { addPluginStyles, AppLayout, AppLayoutFooterLink, RecordPage, Spinner } from 'erxes-ui';
import { type ComponentType, lazy, type ReactNode, Suspense } from 'react';
import { useChannelLink } from '@/channels/useChannel.ts';
import { useTranslation } from 'react-i18next';
import { Navigate, Route, Routes, useParams } from 'react-router-dom';
import { type Action, AccessFailed, AccessGuard, useAccess, type WayOut } from '~/lib/access.tsx';
import {
  BOOKING,
  CHANNEL,
  ENQUIRY,
  DEPARTURE,
  LIST_PATHS,
  MTO_JOB,
  HOLD,
  PAYMENT,
  PRICE,
  QUOTATION,
  RESOURCE,
  type RecordType,
  SUPPLIER,
  SUPPLIER_SERVICE,
  TOUR,
  TOUR_ADDON,
  WAITLIST,
} from '~/lib/records.ts';
import { NAV } from '~/lib/nav.ts';
import { useMtoFirstVisit } from '@/mto/firstVisit.ts';
import { PLUGIN } from '~/orpc.ts';
import { registerTranslations } from '~/i18n/i18n.ts';
import { SETTINGS_HOME, SETTINGS_RECORDS, settingsAction } from '@/settings/sections.ts';
import { SettingsLayout } from '@/settings/SettingsLayout.tsx';
import { RecordBodyHost } from '~/components/RecordBody.tsx';
import { TmsSidebar } from '~/components/TmsSidebar.tsx';
import css from './styles.css?inline';

addPluginStyles(PLUGIN, css);

registerTranslations();

/** Loads a page's named export on first visit, so each page ships as its own chunk. */
const page = <K extends string>(loader: () => Promise<Record<K, ComponentType>>, name: K) =>
  lazy(async () => ({ default: (await loader())[name] }));

const SingleRecordPage = lazy(async () => ({
  default: (await import('~/components/SingleRecordPage.tsx')).SingleRecordPage,
}));

/** A record's own page; `list` is its parent's list, for a record that has none of its own. */
const RecordAt = ({ contentType, list }: { contentType: RecordType; list?: string }) => {
  const link = useChannelLink();
  const contentId = useParams().id ?? '';
  const listPath = link(`/${PLUGIN}/${list ?? LIST_PATHS[contentType]}`);
  const parent = NAV.find((item) => item.path === list);
  const section = SETTINGS_RECORDS.find((item) => item.recordType === contentType);

  const single = parent ?? section;

  if (single) {
    return (
      <SingleRecordPage
        key={contentId}
        contentType={contentType}
        contentId={contentId}
        listPath={listPath}
        listName={single.name}
        listIcon={parent?.icon}
      />
    );
  }

  return <RecordPage contentType={contentType} contentId={contentId} listPath={listPath} />;
};

const recordPage = (contentType: RecordType, name: string, action: Action, list?: string) => ({
  path: `${LIST_PATHS[contentType]}/:id`,
  name,
  action,
  Component: () => <RecordAt contentType={contentType} list={list} />,
});

const ROUTES: { path: string; name: string; action: Action; Component: ComponentType }[] = [
  recordPage(BOOKING, 'Bookings', 'tms.booking.view'),
  recordPage(DEPARTURE, 'Departures', 'tms.tour.view'),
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
  recordPage(SUPPLIER_SERVICE, 'Suppliers', 'tms.tour.view', LIST_PATHS[SUPPLIER]),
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
  const link = useChannelLink();

  return (
    <SettingsLayout back={home}>
      <Gate>
        <AccessGuard action={settingsAction(can)} page={t('Settings')} wayOut={wayOut}>
          <Routes>
            <Route path=":section?" element={<SettingsPage />} />
            {SETTINGS_RECORDS.map(({ id, name, action, recordType }) => (
              <Route
                key={id}
                path={`${id}/:id`}
                element={
                  <AccessGuard action={action} page={t(name)} wayOut={wayOut}>
                    <RecordAt contentType={recordType} />
                  </AccessGuard>
                }
              />
            ))}
            <Route path="*" element={<Navigate to={link(SETTINGS_HOME)} replace />} />
          </Routes>
        </AccessGuard>
      </Gate>
    </SettingsLayout>
  );
};

const Pages = ({ home, wayOut }: { home: string; wayOut?: WayOut }) => {
  const { t } = useTranslation('tms');
  const { can, failed } = useAccess();
  const link = useChannelLink();

  return (
    <AppLayout
      id="tms"
      title={t('Tour management')}
      sidebar={<TmsSidebar />}
      footer={
        (failed !== null || can(settingsAction(can))) && (
          <AppLayoutFooterLink to={link(SETTINGS_HOME)} name={t('Settings')} icon={IconSettings} />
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
                <AccessGuard action={action} page={t(name)} wayOut={wayOut} path={path}>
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
  const { t, i18n } = useTranslation('tms');
  const { can } = useAccess();
  const settings = { name: 'Settings', path: 'settings', action: settingsAction(can) };
  const first = [...NAV, settings].find((item) => can(item.action));

  const link = useChannelLink();
  const home = link(`/tms/${first?.path ?? 'overview'}`);
  const wayOut = first && { to: home, name: t(first.name) };

  useMtoFirstVisit(home);

  return (
    // Statuses, dates and amounts are worded outside `t`: another language starts the pages afresh.
    <RecordBodyHost key={i18n.language}>
      <Routes>
        <Route path="settings/*" element={<SettingsPages home={home} wayOut={wayOut} />} />
        <Route path="*" element={<Pages home={home} wayOut={wayOut} />} />
      </Routes>
    </RecordBodyHost>
  );
};
