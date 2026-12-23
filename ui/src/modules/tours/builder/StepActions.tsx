import { IconArrowLeft, IconArrowRight } from '@tabler/icons-react';
import { Button } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { type Step, STEP_NAMES, STEPS } from './steps.ts';

export const StepFooter = ({
  step,
  disabled,
  onPick,
}: {
  step: Step;
  disabled: boolean;
  onPick: (step: Step) => void;
}) => {
  const { t } = useTranslation('tms');
  const index = STEPS.indexOf(step);
  const previous = STEPS[index - 1];
  const next = STEPS[index + 1];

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
          aria-label={`${t('Next')}: ${t(STEP_NAMES[next])}`}
          title={t(STEP_NAMES[next])}
          onClick={() => onPick(next)}
        >
          {t('Next')}
          <IconArrowRight />
        </Button>
      )}
    </nav>
  );
};
