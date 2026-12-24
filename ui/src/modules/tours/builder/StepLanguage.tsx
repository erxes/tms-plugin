import { useQueryState } from 'nuqs';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { useMissingDays } from '@/tours/DayTranslations.tsx';
import { type Language, otherLanguage } from '@/tours/languages.ts';
import { LanguageSelect, type Missing } from '~/components/LanguageSelect.tsx';
import { useConfirmDiscard } from '~/components/LeaveGuard.tsx';
import type { Tour } from '~/lib/api.ts';
import { useBuilder } from './state.tsx';
import type { Facts, Step } from './steps.ts';
import { useTourWrites } from './writes.ts';

/** The language the step is filled in: the tour's own, or the one it is translated into. */
export const useContentLanguage = (tour: Tour) => {
  // In the URL: the host can remount the builder when switching between mobile and desktop.
  const [picked, setPicked] = useQueryState('translation');
  const other = otherLanguage(tour.contentLanguage);

  return {
    language: picked === other ? other : tour.contentLanguage,
    setLanguage: (next: Language) => setPicked(next === other ? next : null),
  };
};

/** The step's language; unsaved words are kept unless the member drops them. */
const Picker = ({ tour, missing }: { tour: Tour; missing: Missing }) => {
  const { t } = useTranslation('tms');
  const id = useId();
  const { language, setLanguage } = useContentLanguage(tour);
  const { dirty, discard } = useBuilder();
  const confirmDiscard = useConfirmDiscard();
  const writes = useTourWrites();

  const pick = async (next: Language) => {
    if (next === language || writes) return;

    if (dirty) {
      if (!(await confirmDiscard())) return;

      discard();
    }

    await setLanguage(next);
  };

  return (
    <div className="flex items-center gap-2">
      <label htmlFor={id} className="text-xs font-medium text-muted-foreground">
        {t('Language')}
      </label>
      <div className="w-52">
        <LanguageSelect
          id={id}
          base={tour.contentLanguage}
          value={language}
          missing={missing}
          onPick={(next) => void pick(next)}
        />
      </div>
    </div>
  );
};

const DaysPicker = ({ tour }: { tour: Tour }) => (
  <Picker tour={tour} missing={useMissingDays(tour)} />
);

/** The language picker of the steps that hold words travellers read. */
export const StepLanguage = ({
  step,
  facts: { tour, translations },
}: {
  step: Step;
  facts: Facts;
}) => {
  const translation = translations.find((row) => row.language !== tour.contentLanguage);

  switch (step) {
    case 'basics': {
      const { name, difficulty } = translation ?? {};
      const missing = Number(!name) + Number(Boolean(tour.difficulty && !difficulty));

      return <Picker tour={tour} missing={translation ? missing : null} />;
    }

    case 'content': {
      const missing = translation?.missing.filter((field) => field !== 'difficulty').length;

      return <Picker tour={tour} missing={missing ?? null} />;
    }

    case 'itinerary':
      return <DaysPicker tour={tour} />;
    default:
      return null;
  }
};
