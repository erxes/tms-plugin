import { IconChevronRight } from '@tabler/icons-react';
import { Skeleton } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useAccess } from '~/lib/access.tsx';
import { type SectionId, SETTINGS_HOME, settingsByGroup } from './sections.ts';
import { bookingNumber, type Settings, valuesOf } from './values.ts';

/** One line per page: what it is set to now, or what it is for when it saves on its own. */
const useSummaries = (settings: Settings | undefined): Record<SectionId, string | undefined> => {
  const { t } = useTranslation('tms');
  const payments = t('payments-summary', 'Payment accounts and eBarimt, per channel');
  const receipts = t('receipts-summary', 'How e-barimt receipts print');
  const website = t('website-summary', 'What each channel’s website may do, and its portal');

  if (!settings) {
    return {
      general: undefined,
      bookings: undefined,
      holds: undefined,
      details: undefined,
      reasons: undefined,
      sales: undefined,
      refunds: undefined,
      payments,
      receipts,
      checklist: undefined,
      notifications: undefined,
      website,
    };
  }

  const { holdAmount, holdUnit } = valuesOf(settings);
  const details = settings.confirmNeedsDetails.length;
  const checks = settings.readinessChecklist.length;
  const tiers = settings.defaultCancellationPolicy.length;

  return {
    general: [settings.timezone, settings.defaultCurrency].filter(Boolean).join(' · '),
    bookings: t('bookings-summary', 'Next booking {{number}}', {
      number: bookingNumber(settings.bookingPrefix, String(settings.nextBookingNumber)),
    }),
    holds: t('holds-summary', 'Seats held for {{amount}} {{unit}}', {
      amount: holdAmount,
      unit: t(holdUnit),
    }),
    details: details
      ? t('details-summary', '{{count}} details before confirming', { count: details })
      : t('details-none', 'Names only'),
    reasons: t('reasons-summary', '{{bookings}} for bookings · {{departures}} for departures', {
      bookings: settings.bookingCancelReasons.length,
      departures: settings.departureCancelReasons.length,
    }),
    sales: settings.depositPercent
      ? t('sales-summary', '{{percent}}% deposit', { percent: settings.depositPercent })
      : t('sales-no-deposit', 'No deposit'),
    refunds: tiers
      ? t('refunds-summary', '{{count}} refund steps', { count: tiers })
      : t('refunds-none', 'No refund rules'),
    payments,
    receipts,
    checklist: checks
      ? t('checklist-summary', '{{count}} checks before each departure', { count: checks })
      : t('checklist-none', 'No checks'),
    notifications: t('notifications-summary', '{{on}} of {{all}} alerts on', {
      on: settings.notifications.filter((rule) => rule.on).length,
      all: settings.notifications.length,
    }),
    website,
  };
};

/** `/tms/settings`: every settings page the member may open, by group, with what it is set to. */
export const SettingsHome = ({ settings }: { settings: Settings | undefined }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const summaries = useSummaries(settings);

  return (
    <div className="flex flex-col gap-6">
      {settingsByGroup(can).map(({ group, sections }) => (
        <section key={group} className="flex flex-col gap-2" aria-label={t(group)}>
          <h2 className="text-sm font-medium text-muted-foreground">{t(group)}</h2>
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {sections.map(({ id, name, icon: Icon }) => {
              const summary = summaries[id];

              return (
                <li key={id}>
                  <Link
                    to={`${SETTINGS_HOME}/${id}`}
                    className="group flex h-full items-center gap-3 rounded-lg border bg-background p-3 transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    <span
                      className="grid size-9 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground group-hover:bg-primary/10 group-hover:text-primary-text"
                      aria-hidden
                    >
                      <Icon className="size-4" />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="truncate text-sm font-medium">{t(name)}</span>
                      {summary === undefined ? (
                        <Skeleton className="h-4 w-32" />
                      ) : (
                        <span className="truncate text-xs text-muted-foreground">{summary}</span>
                      )}
                    </span>
                    <IconChevronRight
                      className="size-4 shrink-0 text-muted-foreground"
                      aria-hidden
                    />
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
};
