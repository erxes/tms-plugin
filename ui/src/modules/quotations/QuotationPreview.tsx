import { useTranslation } from 'react-i18next';
import { Section } from '~/components/Page.tsx';
import type { Enquiry, Quotation } from '~/lib/api.ts';
import { day, money } from '~/lib/format.ts';

/** `Option 2 · v3 · Premium`. */
export const quotationName = (quotation: Pick<Quotation, 'option' | 'version' | 'label'>) =>
  [`#${quotation.option}`, `v${quotation.version}`, quotation.label].filter(Boolean).join(' · ');

/** The total over every traveller: an average to compare options by, never one person's price. */
export const average = (quotation: Quotation) =>
  money(quotation.averagePerTraveller, quotation.currency);

const Items = ({ title, items }: { title: string; items: string[] }) =>
  items.length > 0 && (
    <div className="flex flex-col gap-1">
      <h4 className="text-xs font-medium text-accent-foreground">{title}</h4>
      <ul className="list-inside list-disc text-sm">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  );

/** What the customer is sent: the programme, the price and its terms. No costs, no internal notes. */
export const QuotationPreview = ({
  quotation,
  enquiry,
}: {
  quotation: Quotation;
  enquiry: Enquiry;
}) => {
  const { t } = useTranslation('tms');

  return (
    <Section title={t('Customer view')}>
      <article className="flex flex-col gap-4 rounded-lg border p-4 text-sm">
        <header className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex flex-col">
            <span className="text-base font-semibold">
              {quotation.label || t('Tailor-made trip')}
            </span>
            <span className="text-xs text-muted-foreground">
              {t('For {{name}} · E-{{number}}', {
                name: enquiry.contactName,
                number: enquiry.number,
              })}
            </span>
          </div>
          <div className="flex flex-col items-end">
            <span className="text-lg font-semibold tabular-nums">
              {money(quotation.sellingTotal, quotation.currency)}
            </span>
            <span className="text-xs text-muted-foreground">
              {t(
                'Total for all travellers: {{travellers}} (adults {{adults}}, children {{children}}, infants {{infants}})',
                {
                  travellers: quotation.travellers,
                  adults: quotation.adults,
                  children: quotation.children,
                  infants: quotation.infants,
                },
              )}
            </span>
          </div>
        </header>
        {quotation.validUntil && (
          <p className="text-xs text-muted-foreground">
            {t('Valid until {{day}}', { day: day(quotation.validUntil) })}
          </p>
        )}
        <ol className="flex flex-col gap-2">
          {quotation.days.map((entry) => (
            <li key={entry.id} className="flex flex-col gap-0.5">
              <span className="font-medium">
                {t('Day {{n}}', { n: entry.dayNumber })} · {entry.title}
              </span>
              {entry.description && <span>{entry.description}</span>}
              <span className="text-xs text-muted-foreground">
                {[entry.location, entry.accommodation, entry.transport, entry.meals.join(', ')]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </li>
          ))}
        </ol>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Items title={t('Included')} items={quotation.included} />
          <Items title={t('Not included')} items={quotation.excluded} />
        </div>
        {quotation.customerNotes && (
          <p className="whitespace-pre-wrap">{quotation.customerNotes}</p>
        )}
      </article>
    </Section>
  );
};
