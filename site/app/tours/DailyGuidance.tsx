import { useTranslation } from 'react-i18next';
import type { Day } from './Itinerary.tsx';

export const DailyGuidance = ({ day }: { day: Day }) => {
  const { t } = useTranslation();

  const items = [
    { label: t('Meeting point'), text: day.meetingPoint },
    { label: t('Meeting time'), text: day.meetingTime },
    { label: t('What to bring and wear'), text: day.preparation },
    { label: t('Safety and accessibility'), text: day.safety },
    { label: t('Optional activities'), text: day.optionalActivities },
  ].filter((item) => item.text);

  return (
    items.length > 0 && (
      <dl className="flex flex-col gap-3 text-sm">
        {items.map(({ label, text }) => (
          <div key={label}>
            <dt className="font-semibold">{label}</dt>
            <dd className="break-words whitespace-pre-wrap">{text}</dd>
          </div>
        ))}
      </dl>
    )
  );
};
