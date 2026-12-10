import { useTranslation } from 'react-i18next';
import type { Outputs } from '~/lib/api.ts';

type Day = Outputs['tours']['preview']['days'][number];

export const PreviewGuidance = ({ day }: { day: Day }) => {
  const { t } = useTranslation('tms');

  const details = [
    {
      label: t('Meeting point'),
      text: [day.meetingPoint, day.meetingTime].filter(Boolean).join(' · '),
    },
    { label: t('What to bring and wear'), text: day.preparation },
    { label: t('Safety and accessibility'), text: day.safety },
    { label: t('Optional activities'), text: day.optionalActivities },
  ].filter((item) => item.text);

  return (
    details.length > 0 && (
      <dl className="flex min-w-0 flex-col gap-2 text-sm">
        {details.map(({ label, text }) => (
          <div key={label}>
            <dt className="font-medium">{label}</dt>
            <dd className="break-words whitespace-pre-wrap">{text}</dd>
          </div>
        ))}
      </dl>
    )
  );
};
