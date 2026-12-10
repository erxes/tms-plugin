import { Badge } from 'erxes-ui';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Section } from '~/components/Page.tsx';
import { day } from '~/lib/format.ts';
import { DEPARTURE, detailPath } from '~/lib/records.ts';
import type { Outputs } from '~/lib/api.ts';

type Counts = Outputs['operations']['dashboard']['summary']['supplierFollowUps'];

export const FollowUpCounts = ({ counts }: { counts: Counts }) => {
  const { t } = useTranslation('tms');

  return (
    <div className="grid min-w-0 gap-1 text-sm">
      <h4 className="font-medium">{t('Supplier follow-ups')}</h4>
      <ul className="flex flex-wrap gap-x-4 gap-y-1">
        <li>{t('Scheduled follow-ups: {{value}}', { value: counts.scheduled })}</li>
        <li>{t('Follow-ups due soon: {{value}}', { value: counts.dueSoon })}</li>
        <li>{t('Overdue follow-ups: {{value}}', { value: counts.overdue })}</li>
        <li>{t('Need reconfirmation: {{value}}', { value: counts.reconfirmation })}</li>
        <li>{t('Resolved follow-ups: {{value}}', { value: counts.resolved })}</li>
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
