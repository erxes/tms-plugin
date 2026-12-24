import { IconArrowLeft, IconArrowRight } from '@tabler/icons-react';
import { Button } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { type Step, STEP_NAMES, STEPS } from './steps.ts';

export const StepFooter = ({
  step,
  disabled,
  dirty,
  onPick,
  onNext,
}: {
  step: Step;
  disabled: boolean;
  /** Going on saves the step first. */
  dirty: boolean;
  onPick: (step: Step) => void;
  onNext: (step: Step) => void;
}) => {
  const { t } = useTranslation('tms');
  const index = STEPS.indexOf(step);
  const previous = STEPS[index - 1];
  const next = STEPS[index + 1];
  const going = dirty ? t('Save and continue') : t('Next');

  return (
    <nav aria-label={t('Previous and next step')} className="flex gap-2">
      {previous && (
        <Button
          type="button"
          variant="outline"
          disabled={disabled}
          className="flex-1"
          aria-label={`${t('Back')}: ${t(STEP_NAMES[previous])}`}
          title={t(STEP_NAMES[previous])}
          onClick={() => onPick(previous)}
        >
          <IconArrowLeft />
          {t('Back')}
        </Button>
      )}
      {next && (
        <Button
          type="button"
          variant="outline"
          disabled={disabled}
          className="flex-1"
          aria-label={`${going}: ${t(STEP_NAMES[next])}`}
          title={t(STEP_NAMES[next])}
          onClick={() => onNext(next)}
        >
          {going}
          <IconArrowRight />
        </Button>
      )}
    </nav>
  );
};
