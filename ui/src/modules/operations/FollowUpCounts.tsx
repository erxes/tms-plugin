import { Badge, cn } from 'erxes-ui';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Section } from '~/components/Page.tsx';
import { day } from '~/lib/format.ts';
import { DEPARTURE, detailPath } from '~/lib/records.ts';
import type { Outputs } from '~/lib/api.ts';

type Counts = Outputs['operations']['dashboard']['summary']['supplierFollowUps'];

const PILL = 'rounded-md border px-2 py-0.5 text-xs tabular-nums';

/** Supplier follow-ups by state, one pill each; `busy` hides the states with none. */
export const FollowUpCounts = ({ counts, busy = false }: { counts: Counts; busy?: boolean }) => {
  const { t } = useTranslation('tms');

  const items = [
    {
      key: 'overdue',
      count: counts.overdue,
      tone: 'border-destructive/30 text-destructive-text',
      text: t('Overdue follow-ups: {{value}}', { value: counts.overdue }),
    },
    {
      key: 'dueSoon',
      count: counts.dueSoon,
      tone: 'border-warning/40 text-warning-text',
      text: t('Follow-ups due soon: {{value}}', { value: counts.dueSoon }),
    },
    {
      key: 'reconfirmation',
      count: counts.reconfirmation,
      tone: 'border-warning/40 text-warning-text',
      text: t('Need reconfirmation: {{value}}', { value: counts.reconfirmation }),
    },
    {
      key: 'scheduled',
      count: counts.scheduled,
      tone: '',
      text: t('Scheduled follow-ups: {{value}}', { value: counts.scheduled }),
    },
    {
      key: 'resolved',
      count: counts.resolved,
      tone: '',
      text: t('Resolved follow-ups: {{value}}', { value: counts.resolved }),
    },
  ].filter((item) => !busy || item.count > 0);

  return (
    <div className="grid min-w-0 gap-1.5 text-sm">
      <h4 className="text-xs font-medium text-muted-foreground">{t('Supplier follow-ups')}</h4>
      <ul className="flex flex-wrap gap-1.5">
        {items.map((item) => (
          <li
            key={item.key}
            className={cn(PILL, item.count > 0 ? item.tone : 'text-muted-foreground')}
          >
            {item.text}
          </li>
        ))}
      </ul>
    </div>
  );
};

type Assigned = Outputs['operations']['dashboard']['assignedSupplierFollowUps'];

export const AssignedFollowUps = ({ items }: { items: Assigned }) => {
  const { t } = useTranslation('tms');

  if (!items.length) return null;

  return (
    <Section title={t('Your supplier follow-ups')}>
      <p className="text-sm text-muted-foreground">
        {t('Your next five follow-ups across departures.')}
      </p>
      <ul className="grid min-w-0 gap-2 text-sm">
        {items.map((item) => (
          <li
            className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1"
            key={`${item.commitmentId}-${item.kind}`}
          >
            <Link
              className="wrap-anywhere underline underline-offset-2"
              to={`${detailPath(DEPARTURE)(item.departureId)}?tab=readiness&commitment=${encodeURIComponent(item.commitmentId)}`}
            >
              {item.departureCode} · {item.supplierName ?? t('Supplier undecided')} ·{' '}
              {item.kind === 'confirmation'
                ? t('Supplier confirmation follow-up')
                : t('Supplier cancellation deadline')}
            </Link>
            <time dateTime={item.day}>{day(item.day)}</time>
            {item.state === 'overdue' && (
              <Badge variant="destructive">{t('Follow-up overdue')}</Badge>
            )}
            {item.state === 'due_soon' && (
              <Badge variant="warning">{t('Follow-up due soon')}</Badge>
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
};
