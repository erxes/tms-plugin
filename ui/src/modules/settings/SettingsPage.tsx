import { IconAlertTriangle, IconRefresh, IconSettings } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, cn, Empty, Form, Skeleton } from 'erxes-ui';
import { useForm, useFormState } from 'react-hook-form';
import { useChannel, useChannelLink } from '@/channels/useChannel.ts';
import { useTranslation } from 'react-i18next';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { LeaveGuard } from '~/components/LeaveGuard.tsx';
import { Page } from '~/components/Page.tsx';
import { PlanGuard, useAccess } from '~/lib/access.tsx';
import { reasonsOf, notifyInvalid, notifySuccess, useChangeEffects } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { GeneralSection } from './GeneralSection.tsx';
import { ChecklistSection, DetailsSection, ReasonsSection } from './OperationsSections.tsx';
import { NotificationsSection } from './NotificationsSection.tsx';
import { ItineraryLibrary } from './ItineraryLibrary.tsx';
import { PaymentsPage } from './payments/PaymentsPage.tsx';
import { ReceiptsSection } from './ReceiptsSection.tsx';
import { ChannelSales } from './ChannelSales.tsx';
import { SalesSection } from './SalesSection.tsx';
import { SETTINGS_HOME, sectionOf, settingsByGroup } from './sections.ts';
import { BookingsSection, HoldsSection, RefundsSection } from './SettingsSections.tsx';
import { WaitlistSection } from './WaitlistSection.tsx';
import { changesOf, type Settings, type Values, valuesOf } from './values.ts';
import { SiteSettings } from './site/SiteSettings.tsx';
import { AddonLibraryPage } from '@/addonLibrary/AddonLibraryPage.tsx';
import { DestinationsPage, TourCategoriesPage } from '@/places/PlacesPage.tsx';
import { PromotionsPage } from '@/promotions/PromotionsPage.tsx';
import { WebsiteApi } from './website/WebsiteApi.tsx';

/** Asks before leaving settings with changes; moving between settings pages keeps them. */
const Guard = () => {
  const { isDirty } = useFormState<Values>();

  return <LeaveGuard dirty={isDirty} within={SETTINGS_HOME} />;
};

/**
 * Save, on the pages the form saves. A page that saves at once shows it only while another page
 * has a change waiting, so that change can still be saved from here.
 */
const SaveBar = ({ saving }: { saving: boolean }) => {
  const { t } = useTranslation('tms');
  const { isDirty } = useFormState<Values>();
  const section = sectionOf(useParams().section);
  const [channel] = useChannel();

  if (section?.id === 'sales' && channel) return null;

  const ofForm = section?.saves === 'form';

  if (!ofForm && !isDirty) return null;

  return <Form.SaveBar saving={saving} saveLabel={t('Save settings')} />;
};

/** Every form page at once, all but the open one hidden, so one Save sends what each changed. */
const SettingsForm = ({ settings, readOnly }: { settings: Settings; readOnly: boolean }) => {
  const { t } = useTranslation('tms');
  const navigate = useNavigate();
  const [channel] = useChannel();
  const link = useChannelLink();
  const form = useForm<Values>({ defaultValues: valuesOf(settings), disabled: readOnly });

  const update = useMutation(
    orpc.settings.update.mutationOptions(
      useChangeEffects([orpc.settings.key()], (saved: Settings) => {
        form.reset(valuesOf(saved));
        notifySuccess(t('Settings saved'));
      }),
    ),
  );

  // A wrong value may be on another page: Save opens the page it is on, and its field takes the focus.
  const showInvalid = () => {
    notifyInvalid();
    requestAnimationFrame(() => {
      const page = document
        .querySelector('[data-settings-section] [aria-invalid="true"]')
        ?.closest('[data-settings-section]')
        ?.getAttribute('data-settings-section');

      if (!page) return;

      const path = `${SETTINGS_HOME}/${page}`;

      void navigate(page === 'sales' ? path : link(path));
    });
  };

  const submit = form.handleSubmit(
    (values) =>
      update.mutate(changesOf(values, Boolean(form.formState.dirtyFields.nextBookingNumber))),
    showInvalid,
  );

  return (
    <Form {...form}>
      <form
        className="flex min-w-0 flex-col gap-4"
        noValidate
        onSubmit={(event) => void submit(event)}
      >
        <GeneralSection />
        <BookingsSection lowestNext={settings.nextBookingNumber} />
        <HoldsSection />
        <DetailsSection />
        <ReasonsSection />
        <WaitlistSection />
        <div hidden={Boolean(channel)} className={channel ? undefined : 'contents'}>
          <SalesSection />
        </div>
        <RefundsSection />
        <ChecklistSection />
        <NotificationsSection />
        {!readOnly && <SaveBar saving={update.isPending} />}
        <Guard />
      </form>
    </Form>
  );
};

const Loading = () => (
  <div className="flex flex-col gap-3 rounded-lg border p-5" aria-busy="true">
    <Skeleton className="h-4 w-32" />
    <Skeleton className="h-3 w-64" />
    <Skeleton className="h-9 w-full" />
  </div>
);

const Failed = ({ error, retry }: { error: Error; retry: () => void }) => {
  const { t } = useTranslation('tms');

  return (
    <Empty className="flex-1">
      <Empty.Header>
        <Empty.Media variant="icon">
          <IconAlertTriangle />
        </Empty.Media>
        <Empty.Title>{t('Settings did not load')}</Empty.Title>
        <Empty.Description>{reasonsOf(error).join(' ')}</Empty.Description>
      </Empty.Header>
      <Empty.Content>
        <Button type="button" variant="outline" onClick={retry}>
          <IconRefresh />
          {t('Try again')}
        </Button>
      </Empty.Content>
    </Empty>
  );
};

/** The root opens the first page the member may access, in sidebar order. */
export const SettingsPage = () => {
  const { t } = useTranslation('tms');
  const { can, readOnly } = useAccess();
  const settings = useQuery(orpc.settings.get.queryOptions());
  const { section: id } = useParams();
  const [channel] = useChannel();
  const link = useChannelLink();
  const section = sectionOf(id);
  const ofForm = can('tms.settings.manage');

  if (id === undefined) {
    const first = settingsByGroup(can)[0]?.sections[0];

    return first ? <Navigate to={link(`${SETTINGS_HOME}/${first.id}`)} replace /> : null;
  }

  if (!section || !can(section.action)) return <Navigate to={link(SETTINGS_HOME)} replace />;

  const crumbs = [{ label: t('Settings'), to: link(SETTINGS_HOME) }, { label: t(section.name) }];

  // A list page brings its own header; the form stays mounted, so a change waiting elsewhere is kept.
  if (section.recordType) {
    return (
      <>
        {section.id === 'addons' && (
          <PlanGuard feature="addons">
            <AddonLibraryPage />
          </PlanGuard>
        )}
        {section.id === 'destinations' && <DestinationsPage />}
        {section.id === 'categories' && <TourCategoriesPage />}
        {section.id === 'promotions' && <PromotionsPage />}
        {ofForm && settings.data && <SettingsForm settings={settings.data} readOnly={readOnly} />}
      </>
    );
  }

  // The form pages need the settings; the pages that save at once don't.
  const failure = section?.saves === 'instant' || settings.data ? null : settings.error;

  return (
    <Page icon={IconSettings} crumbs={crumbs} bodyClassName="scrollbar-gutter-stable">
      <div
        className={cn(
          'mx-auto w-full px-4 pt-4 pb-6 sm:px-6 lg:pt-6',
          section?.wide ? 'max-w-5xl' : 'max-w-3xl',
          section.id === 'itineraries' && 'flex min-h-full max-w-6xl flex-col',
        )}
      >
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          {failure ? (
            <Failed error={failure} retry={() => void settings.refetch()} />
          ) : (
            <>
              {channel &&
                section.id !== 'general' &&
                section.id !== 'sales' &&
                (section.saves === 'form' || section.id === 'receipts') && (
                  <p className="text-sm text-muted-foreground">
                    {t('These settings apply to all channels.')}
                  </p>
                )}
              {readOnly && section?.saves === 'form' && (
                <p className="rounded-md border bg-muted px-3 py-2 text-sm text-muted-foreground">
                  {t('You can see these settings but not change them.')}
                </p>
              )}
              {/* The pages that save at once, each drawn only while it is open. */}
              {section.id === 'sales' && channel && settings.data && (
                <ChannelSales settings={settings.data} />
              )}
              {section.id === 'itineraries' && <ItineraryLibrary key={channel} channel={channel} />}
              {section?.id === 'payments' && <PaymentsPage />}
              {section?.id === 'receipts' && <ReceiptsSection />}
              {section?.id === 'site' && <SiteSettings />}
              {section?.id === 'website' && <WebsiteApi />}
              {/* Kept on every page: what another page changed stays in the form until saved. */}
              {ofForm && settings.data ? (
                <SettingsForm settings={settings.data} readOnly={readOnly} />
              ) : (
                section?.saves === 'form' && <Loading />
              )}
            </>
          )}
        </div>
      </div>
    </Page>
  );
};
