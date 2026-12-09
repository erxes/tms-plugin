import { Clock, Gauge, MapPin, Users } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { TourDetail } from '../catalogue.server.ts';

/** The tour at a glance: how long, where, for how many, and how hard. */
export const Facts = ({ tour }: { tour: TourDetail }) => {
  const { t } = useTranslation();
  const { minGroupSize: min, maxGroupSize: max } = tour;

  // How many the tour takes, when it limits them: "1 or more" says nothing, so a tour open to any
  // group shows no size.
  const groupSize = () => {
    if (max) {
      return min > 1
        ? t('{{min}} to {{max}} travellers', { min, max })
        : t('Up to {{max}} travellers', { max });
    }

    return min > 1 ? t('From {{min}} travellers', { min }) : null;
  };

  const size = groupSize();

  const facts = [
    {
      icon: <Clock aria-hidden className="size-5" />,
      label: t('Length'),
      value: t('{{count}} days', { count: tour.durationDays }),
    },
    ...(tour.destinations.length
      ? [
          {
            icon: <MapPin aria-hidden className="size-5" />,
            label: t('Destinations'),
            value: tour.destinations.join(', '),
          },
        ]
      : []),
    ...(size
      ? [{ icon: <Users aria-hidden className="size-5" />, label: t('Group size'), value: size }]
      : []),
    ...(tour.difficulty
      ? [
          {
            icon: <Gauge aria-hidden className="size-5" />,
            label: t('Difficulty'),
            value: tour.difficulty,
          },
        ]
      : []),
  ];

  return (
    <dl className="grid grid-cols-1 gap-4 rounded-2xl border border-line bg-raised p-5 sm:grid-cols-2">
      {facts.map((fact) => (
        <div key={fact.label} className="flex min-w-0 flex-col gap-0.5">
          <dt className="flex items-center gap-2 text-xs font-semibold tracking-wide text-muted uppercase">
            <span className="text-brand-ink">{fact.icon}</span>
            {fact.label}
          </dt>
          <dd className="pl-7 font-medium">{fact.value}</dd>
        </div>
      ))}
    </dl>
  );
};
