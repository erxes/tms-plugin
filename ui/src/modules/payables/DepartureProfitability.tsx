import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ProfitabilityCsv } from '@/reports/Profitability.tsx';
import { ErrorText, Section } from '~/components/Page.tsx';
import type { Departure } from '~/lib/api.ts';
import { money } from '~/lib/format.ts';
import { orpc } from '~/orpc.ts';

export const DepartureProfitability = ({ departure }: { departure: Departure }) => {
  const { t } = useTranslation('tms');

  const query = useQuery(
    orpc.reports.departureProfitability.queryOptions({ input: { departureId: departure.id } }),
  );

  const row = query.data;

  const values = row
    ? [
        { label: t('Confirmed booking value'), amount: row.revenue },
        { label: t('Issued invoice value'), amount: row.invoiced },
        { label: t('Cash received'), amount: row.cashReceived },
        { label: t('Cash refunds'), amount: row.cashRefunded },
        { label: t('Net cash received'), amount: row.paid },
        { label: t('Planned cost'), amount: row.plannedCost },
        { label: t('Actual so far'), amount: row.actualCost },
        ...(row.outstandingPayables === null
          ? []
          : [{ label: t('Outstanding supplier payables'), amount: row.outstandingPayables }]),
        { label: t('Planned margin'), amount: row.plannedMargin },
        { label: t('Actual margin'), amount: row.actualMargin },
        { label: t('Cost variance'), amount: row.costVariance },
      ]
    : [];

  return (
    <Section
      title={t('Departure profitability')}
      actions={row && <ProfitabilityCsv rows={[row]} name={row.code} />}
    >
      <ErrorText error={query.error} />
      {query.isPending && <output>{t('Loading…')}</output>}
      {row && (
        <>
          <dl className="grid grid-cols-2 gap-2 md:grid-cols-3">
            {values.map(({ label, amount }) => (
              <div className="grid min-w-0 gap-1 rounded-md border p-2" key={label}>
                <dt className="text-sm text-muted-foreground wrap-anywhere">{label}</dt>
                <dd className="font-medium wrap-anywhere">
                  {amount === null ? '—' : money(amount, row.currency)}
                </dd>
              </div>
            ))}
          </dl>
          <p className="text-sm text-muted-foreground">
            {t(
              'Margins use departure cost lines. Supplier payable balances are reported separately.',
            )}
          </p>
          {row.unrecordedCosts > 0 && (
            <p className="text-sm text-warning-text">
              {t('Record all actual costs to see an actual margin.')}
            </p>
          )}
          {row.fxReviewCosts > 0 && (
            <p className="text-sm text-warning-text">
              {t('Some totals use legacy exchange rates that need review.')}
            </p>
          )}
        </>
      )}
    </Section>
  );
};
