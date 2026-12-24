import { Days } from '@/tours/DayTranslations.tsx';
import { Itinerary } from '@/tours/Itinerary.tsx';
import { useAccess } from '~/lib/access.tsx';
import { TrackedForm, useBuilder } from './state.tsx';
import { type Facts, lacksOf } from './steps.ts';
import { useContentLanguage } from './StepLanguage.tsx';

/** The days in the tour's own language, or their translation. */
export const ItineraryStep = ({ facts }: { facts: Facts }) => {
  const { tour } = facts;
  const { can } = useAccess();
  const { saved, touch, discard } = useBuilder();
  const { language } = useContentLanguage(tour);
  // The page header already says the itinerary is unfinished.
  const showMissing = !lacksOf('itinerary', facts).required.length;

  return language === tour.contentLanguage ? (
    <Itinerary
      tour={tour}
      showMissing={showMissing}
      onEdit={touch}
      onSaved={saved}
      onDiscard={discard}
    />
  ) : (
    <Days
      tour={tour}
      editable={can('tms.tour.manage')}
      form={TrackedForm}
      showMissing={showMissing}
      onSaved={saved}
    />
  );
};
