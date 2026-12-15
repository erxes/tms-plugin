import { IconAlertCircle, IconCircleCheck, IconCircleDashed } from '@tabler/icons-react';
import { cn } from 'erxes-ui';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { ShareBar } from '~/components/ShareBar.tsx';
import {
  type Facts,
  lacksOf,
  type Step,
  STEP_HINTS,
  STEP_NAMES,
  type StepState,
  STEPS,
  stateOf,
} from './steps.ts';

const STATE_ICONS = {
  done: IconCircleCheck,
  partial: IconAlertCircle,
  todo: IconCircleDashed,
} as const;

const STATE_NAMES: Record<StepState, string> = {
  done: 'Complete',
  partial: 'Could be better',
  todo: 'Needed to publish',
};

const StateIcon = ({ state }: { state: StepState }) => {
  const Icon = STATE_ICONS[state];

  return (
    <Icon
      aria-hidden
      className={cn(
        'size-4 shrink-0',
        state === 'done' && 'text-success-text',
        state === 'partial' && 'text-warning-text',
        state === 'todo' && 'text-muted-foreground',
      )}
    />
  );
};

/** How many steps are complete, as a bar over the list. */
const Progress = ({ done }: { done: number }) => {
  const { t } = useTranslation('tms');

  return (
    <div className="hidden flex-col gap-1.5 px-2 pb-2 md:flex">
      <span className="text-xs text-muted-foreground">
        {t('{{done}} of {{total}} steps complete', { done, total: STEPS.length })}
      </span>
      <ShareBar
        className="h-1.5"
        total={STEPS.length}
        parts={[{ key: 'done', value: done, fill: 'bg-success' }]}
      />
    </div>
  );
};

/** The steps in order, each with what it is for and how complete it is. */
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
  const nav = useRef<HTMLElement>(null);
  const states = STEPS.map((each) => stateOf(lacksOf(each, facts)));

  // On a narrow screen the steps scroll sideways: keep the current one in sight.
  useEffect(() => {
    const current = nav.current?.querySelector<HTMLElement>(`[data-step="${step}"]`);
    const list = nav.current;

    if (current && list && list.scrollWidth > list.clientWidth) {
      list.scrollTo({ left: current.offsetLeft - (list.clientWidth - current.offsetWidth) / 2 });
    }
  }, [step]);

  return (
    <nav
      ref={nav}
      aria-label={t('Tour builder steps')}
      className="-mx-4 shrink-0 self-stretch overflow-x-auto px-4 md:sticky md:top-4 md:mx-0 md:w-72 md:self-start md:rounded-lg md:border md:bg-card md:p-2"
    >
      <Progress done={states.filter((state) => state === 'done').length} />
      <ol className="flex gap-1 md:flex-col">
        {STEPS.map((each, index) => {
          const state = states[index] ?? 'todo';
          const current = each === step;

          return (
            <li key={each} className="shrink-0">
              <button
                type="button"
                data-step={each}
                aria-current={current ? 'step' : undefined}
                onClick={() => onPick(each)}
                className={cn(
                  'flex w-full items-start gap-2.5 rounded-md px-2 py-2 text-start text-sm hover:bg-accent',
                  current && 'bg-primary/10 text-primary-text hover:bg-primary/10',
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    'flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-medium',
                    current && 'border-primary bg-primary text-primary-foreground',
                  )}
                >
                  {index + 1}
                </span>
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="flex items-center gap-1.5 font-medium whitespace-nowrap">
                    {t(STEP_NAMES[each])}
                    <StateIcon state={state} />
                    <span className="sr-only">: {t(STATE_NAMES[state])}</span>
                  </span>
                  <span aria-hidden className="hidden text-xs text-muted-foreground md:block">
                    {t(STEP_HINTS[each])}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
};
