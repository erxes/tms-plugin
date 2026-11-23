import {
  IconAlertTriangle,
  IconCash,
  IconCircleX,
  IconListCheck,
  IconBell,
  IconClockPause,
  IconHash,
  IconReceipt,
  IconReceiptRefund,
  IconRefresh,
  IconSettings,
  IconUserCheck,
  IconWorld,
} from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, Empty, Form, Skeleton, toast } from 'erxes-ui';
import { type ElementType, useEffect, useRef, useState } from 'react';
import { useForm, useFormState } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { LeaveGuard } from '~/components/LeaveGuard.tsx';
import { Page } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import { reasonsOf, useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { GeneralSection } from './GeneralSection.tsx';
import { ChecklistSection, DetailsSection, ReasonsSection } from './OperationsSections.tsx';
import { NotificationsSection } from './NotificationsSection.tsx';
import { ReceiptsSection } from './ReceiptsSection.tsx';
import { SalesSection } from './SalesSection.tsx';
import { BookingsSection, HoldsSection, RefundsSection } from './SettingsSections.tsx';
import { changesOf, type Settings, type Values, valuesOf } from './values.ts';

const SECTIONS: { id: string; label: string; icon: ElementType }[] = [
  { id: 'general', label: 'General', icon: IconWorld },
  { id: 'bookings', label: 'Booking numbers', icon: IconHash },
  { id: 'holds', label: 'Seat holds', icon: IconClockPause },
  { id: 'sales', label: 'Sales and deposits', icon: IconCash },
  { id: 'details', label: 'Passenger details', icon: IconUserCheck },
  { id: 'refunds', label: 'Refunds', icon: IconReceiptRefund },
  { id: 'reasons', label: 'Cancel reasons', icon: IconCircleX },
  { id: 'checklist', label: 'Readiness checklist', icon: IconListCheck },
  { id: 'notifications', label: 'Notifications', icon: IconBell },
  { id: 'receipts', label: 'Receipts', icon: IconReceipt },
];

const scrollerOf = (element: HTMLElement | null) => {
  let node = element?.parentElement ?? null;

  while (node && !/(auto|scroll)/.test(getComputedStyle(node).overflowY)) node = node.parentElement;

  return node;
};

const sectionAt = (scroller: HTMLElement) => {
  if (scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 4) {
    return SECTIONS.at(-1)?.id;
  }

  const line = scroller.getBoundingClientRect().top + 120;

  return SECTIONS.findLast(
    (section) => (document.getElementById(section.id)?.getBoundingClientRect().top ?? line) <= line,
  )?.id;
};

const useVisibleSection = () => {
  const [visible, setVisible] = useState(SECTIONS[0]?.id ?? '');
  const pickedAt = useRef(0);

  useEffect(() => {
    const scroller = scrollerOf(document.getElementById(SECTIONS[0]?.id ?? ''));

    if (!scroller) return undefined;

    const follow = () => {
      if (Date.now() - pickedAt.current < 1000) return;

      const id = sectionAt(scroller);

      if (id) setVisible(id);
    };

    scroller.addEventListener('scroll', follow, { passive: true });

    return () => scroller.removeEventListener('scroll', follow);
  }, []);

  const pick = (id: string) => {
    pickedAt.current = Date.now();
    setVisible(id);
  };

  return [visible, pick] as const;
};

const SectionNav = () => {
  const { t } = useTranslation('tms');
  const [visible, pick] = useVisibleSection();

  useEffect(() => {
    const link = document.querySelector<HTMLElement>(`[data-section-link="${visible}"]`);
    const nav = link?.closest('nav');

    if (link && nav && nav.scrollWidth > nav.clientWidth) {
      nav.scrollTo({ left: link.offsetLeft - (nav.clientWidth - link.offsetWidth) / 2 });
    }
  }, [visible]);

  return (
    <nav
      aria-label={t('Settings sections')}
      className="sticky top-0 z-10 -mx-4 w-auto shrink-0 self-stretch overflow-x-auto bg-background px-4 py-2 sm:-mx-6 sm:px-6 lg:top-6 lg:mx-0 lg:w-48 lg:self-start lg:bg-transparent lg:px-0 lg:py-0"
    >
      <ul className="flex gap-1 lg:flex-col">
        {SECTIONS.map(({ id, label, icon: Icon }) => (
          <li key={id} className="shrink-0">
            <Button
              type="button"
              variant="nav"
              data-section-link={id}
              className="justify-start lg:w-full"
              aria-current={visible === id ? 'page' : undefined}
              onClick={() => {
                pick(id);
                document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }}
            >
              <Icon />
              {t(label)}
            </Button>
          </li>
        ))}
      </ul>
    </nav>
  );
};

const Guard = () => {
  const { isDirty } = useFormState<Values>();

  return <LeaveGuard dirty={isDirty} />;
};

const SettingsForm = ({ settings, readOnly }: { settings: Settings; readOnly: boolean }) => {
  const { t } = useTranslation('tms');
  const form = useForm<Values>({ defaultValues: valuesOf(settings), disabled: readOnly });

  const update = useMutation(
    orpc.settings.update.mutationOptions(
      useAfterChange([orpc.settings.key()], (saved: Settings) => {
        form.reset(valuesOf(saved));
        toast({ title: t('Settings saved') });
      }),
    ),
  );

  // A wrong value is marked under its field, which takes the focus.
  const submit = form.handleSubmit((values) =>
    update.mutate(changesOf(values, Boolean(form.formState.dirtyFields.nextBookingNumber))),
  );

  return (
    <Form {...form}>
      <form
        className="flex min-w-0 flex-1 flex-col gap-4"
        noValidate
        onSubmit={(event) => void submit(event)}
      >
        <div className="flex flex-col gap-1">
          <h1 className="text-xl font-semibold">{t('Tour settings')}</h1>
          <p className="text-sm text-muted-foreground">
            {t('How bookings are numbered, held, sold and refunded across all tours.')}
          </p>
        </div>
        {readOnly && (
          <p className="rounded-md border bg-muted px-3 py-2 text-sm text-muted-foreground">
            {t('You can see these settings but not change them.')}
          </p>
        )}
        <GeneralSection />
        <BookingsSection lowestNext={settings.nextBookingNumber} />
        <HoldsSection />
        <SalesSection />
        <DetailsSection />
        <RefundsSection />
        <ReasonsSection />
        <ChecklistSection />
        <NotificationsSection />
        {!readOnly && <Form.SaveBar saving={update.isPending} saveLabel={t('Save settings')} />}
        <Guard />
      </form>
    </Form>
  );
};

const Loading = () => (
  <div className="flex min-w-0 flex-1 flex-col gap-4" aria-busy="true">
    {SECTIONS.map((section) => (
      <div key={section.id} className="flex flex-col gap-3 rounded-lg border p-5">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-3 w-64" />
        <Skeleton className="h-9 w-full" />
      </div>
    ))}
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

export const SettingsPage = () => {
  const { t } = useTranslation('tms');
  const settings = useQuery(orpc.settings.get.queryOptions());
  const { readOnly } = useAccess();

  return (
    <Page icon={IconSettings} crumbs={[{ label: t('Settings') }]}>
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-4 py-6 sm:px-6 lg:flex-row lg:gap-8">
        {settings.data ? (
          <>
            <SectionNav />
            <div className="flex min-w-0 flex-1 flex-col gap-4">
              <SettingsForm settings={settings.data} readOnly={readOnly} />
              <ReceiptsSection />
            </div>
          </>
        ) : settings.error ? (
          <Failed error={settings.error} retry={() => void settings.refetch()} />
        ) : (
          <Loading />
        )}
      </div>
    </Page>
  );
};
