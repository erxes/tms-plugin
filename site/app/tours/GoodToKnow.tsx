import { useTranslation } from 'react-i18next';
import type { TourDetail } from '../catalogue.server.ts';
import { Tabs } from '../ui/tabs.tsx';
import { Paragraphs, Section } from './Content.tsx';

/** Important information, the cancellation rules and the terms, as far as the tour has them. */
export const GoodToKnow = ({ tour }: { tour: TourDetail }) => {
  const { t } = useTranslation();

  const tabs = [
    ...(tour.importantInfo
      ? [
          {
            id: 'important',
            label: t('Important information'),
            content: <Paragraphs text={tour.importantInfo} />,
          },
        ]
      : []),
    ...(tour.cancellationPolicy.length
      ? [
          {
            id: 'cancellation',
            label: t('Cancellation policy'),
            content: (
              <ul className="flex flex-col gap-2">
                {tour.cancellationPolicy.map((tier) => (
                  <li
                    key={tier.daysBefore}
                    className="flex justify-between gap-4 rounded-xl bg-sunken px-4 py-3 text-sm"
                  >
                    <span>
                      {t('Cancelled {{days}} or more days before the start', {
                        days: tier.daysBefore,
                      })}
                    </span>
                    <span className="font-semibold">
                      {t('{{percent}}% refunded', { percent: tier.refundPercent })}
                    </span>
                  </li>
                ))}
              </ul>
            ),
          },
        ]
      : []),
    ...(tour.terms
      ? [{ id: 'terms', label: t('Terms'), content: <Paragraphs text={tour.terms} /> }]
      : []),
  ];

  if (!tabs.length) return null;

  return (
    <Section id="practical" title={t('Good to know')}>
      <Tabs label={t('Good to know')} tabs={tabs} />
    </Section>
  );
};
