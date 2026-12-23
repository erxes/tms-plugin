import { IconCheck } from '@tabler/icons-react';
import { cn, Tooltip } from 'erxes-ui';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { ShareBar } from '~/components/ShareBar.tsx';
import {
  type Facts,
  type Lacks,
  lacksOf,
  type Step,
  STEP_HINTS,
  STEP_NAMES,
  STEPS,
  stateOf,
} from './steps.ts';

const Progress = ({ done }: { done: number }) => {
  const { t } = useTranslation('tms');
  const label = t('{{done}} of {{total}} steps complete', { done, total: STEPS.length });

  return (
    <div className="flex shrink-0 flex-col gap-1.5 px-1 pb-1.5 md:px-2 md:pt-1">
      <progress className="sr-only" aria-label={label} value={done} max={STEPS.length} />
      <span aria-hidden className="text-xs text-muted-foreground">
        {label}
      </span>
      <ShareBar
        className="h-1"
        total={STEPS.length}
        parts={[{ key: 'done', value: done, fill: 'bg-primary' }]}
      />
    </div>
  );
};

const GapDetails = ({ gaps, step }: { gaps: Lacks; step: Step }) => {
  const { t } = useTranslation('tms');

  if (stateOf(gaps) === 'done') return <p>{t(STEP_HINTS[step])}</p>;

  return (
    <>
      {gaps.required.length > 0 && (
        <div>
          <p className="font-semibold">{t('Needed to publish')}</p>
          <p>{gaps.required.map((field) => t(field)).join(', ')}</p>
        </div>
      )}
      {gaps.recommended.length > 0 && (
        <div>
          <p className="font-semibold">{t('Recommended')}</p>
          <p>{gaps.recommended.map((field) => t(field)).join(', ')}</p>
        </div>
      )}
    </>
  );
};

const STATUS = {
  done: 'Completed',
  partial: 'Recommended',
  todo: 'Needed to publish',
} as const;

const StepButton = ({
  step,
  gaps,
  current,
  onPick,
}: {
  step: Step;
  gaps: Lacks;
  current: boolean;
  onPick: (step: Step) => void;
}) => {
  const { t } = useTranslation('tms');
  const state = stateOf(gaps);
  const title = t(STEP_NAMES[step]);
  const number = STEPS.indexOf(step) + 1;

  return (
    <Tooltip>
      <Tooltip.Trigger
        type="button"
        data-step={step}
        aria-current={current ? 'step' : undefined}
        onClick={() => onPick(step)}
        className="group w-full"
      >
        <span
          className={cn(
            'flex min-h-10 w-full items-center justify-center gap-2 rounded-md text-start text-sm group-focus-visible:ring-2 group-focus-visible:ring-inset group-focus-visible:ring-primary md:min-h-9 md:justify-start md:gap-2.5 md:px-2 md:py-1.5',
            current ? 'font-medium text-primary-text md:bg-primary/10' : 'hover:bg-accent',
          )}
        >
          <span
            className={cn(
              'flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-medium tabular-nums md:size-5',
              current && 'border-primary bg-primary text-primary-foreground',
              !current && state === 'done' && 'border-transparent bg-success/10 text-success-text',
              !current &&
                state !== 'done' &&
                'bg-card text-muted-foreground group-hover:border-primary/50',
            )}
          >
            {state === 'done' && !current ? (
              <>
                <IconCheck aria-hidden className="size-3.5" stroke={2.5} />
                <span className="sr-only">{number}</span>
              </>
            ) : (
              number
            )}
          </span>
          <span className="max-md:sr-only md:min-w-0 md:flex-1">{title}</span>
          <span className="sr-only"> · {t(STATUS[state])}</span>
          {state === 'done' && current && (
            <IconCheck aria-hidden className="hidden size-4 text-success-text md:block" />
          )}
        </span>
      </Tooltip.Trigger>
      <Tooltip.Content role="tooltip" side="right" className="max-w-64">
        <div className="space-y-2 py-1 leading-relaxed">
          <p className="font-semibold md:hidden">{title}</p>
          <GapDetails gaps={gaps} step={step} />
        </div>
      </Tooltip.Content>
    </Tooltip>
  );
};

/** Keep progress and actions in view while the steps scroll on short screens. */
export const StepNav = ({
  facts,
  step,
  onPick,
}: {
  facts: Facts;
  step: Step;
  onPick: (step: Step) => void;
}) => {
  const { t } = useTranslation('tms');
  const nav = useRef<HTMLOListElement>(null);
  const steps = STEPS.map((each) => ({ each, gaps: lacksOf(each, facts) }));
  const done = steps.filter(({ gaps }) => stateOf(gaps) === 'done').length;

  useEffect(() => {
    const current = nav.current?.querySelector<HTMLElement>(`[data-step="${step}"]`);

    current?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [step]);

  return (
    <nav aria-label={t('Tour builder steps')} className="flex min-h-0 flex-col md:gap-1">
      <Progress done={done} />
      <Tooltip.Provider delay={350}>
        <ol ref={nav} className="flex overflow-auto md:flex-col">
          {steps.map(({ each, gaps }) => (
            <li key={each} className="flex-1 md:flex-none">
              <StepButton step={each} gaps={gaps} current={each === step} onPick={onPick} />
            </li>
          ))}
        </ol>
      </Tooltip.Provider>
    </nav>
  );
};
