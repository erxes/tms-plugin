import {
  IconArrowLeft,
  IconArrowRight,
  IconCheck,
  IconDeviceFloppy,
  IconSend,
} from '@tabler/icons-react';
import { Button, Spinner, toast } from 'erxes-ui';
import { useAtom } from 'jotai';
import { type ReactNode, type RefObject, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { notifyInvalid } from '~/lib/mutate.ts';
import { LeaveGuard } from '~/components/LeaveGuard.tsx';
import type { FormTools } from './AnswerField.tsx';
import { BranchPicker } from './BranchPicker.tsx';
import { registrationDraftState, type SavedDraft } from './draft.ts';
import { FormGroup } from './FormGroup.tsx';
import { FormStepper } from './FormStepper.tsx';
import { ReviewDialog } from './ReviewDialog.tsx';
import {
  type Answers,
  branchTabOf,
  type EditAnswers,
  type Form,
  groupShown,
  invalidTabs,
  joinsBranches,
  type Tab,
} from './model.ts';

export interface Sent {
  answers: Answers;
  branchIds?: string[];
}

const useDraft = (initial: Sent, saved: SavedDraft | null) => {
  const [baseline, setBaseline] = useState<Sent>(() =>
    saved
      ? {
          answers: saved.answers,
          branchIds: initial.branchIds && (saved.branchIds ?? initial.branchIds),
        }
      : initial,
  );

  const [draft, setDraft] = useState(baseline);

  const onAnswers: EditAnswers = (update) =>
    setDraft((current) => {
      const answers = update(current.answers);

      return { answers, branchIds: joinsBranches(answers) ? current.branchIds : [] };
    });

  const onBranches = (branchIds: string[]) => setDraft((current) => ({ ...current, branchIds }));

  return {
    draft,
    onAnswers,
    onBranches,
    dirty: draft !== baseline,
    markSaved: () => setBaseline(draft),
  };
};

const issuesIn = (tabs: Tab[], answers: Answers) => {
  const invalid = invalidTabs(tabs, answers);

  return tabs.flatMap((tab, index) => (invalid.includes(tab.key) ? [index] : []));
};

const useSteps = (tabs: Tab[], saved: SavedDraft | null, top: RefObject<HTMLDivElement | null>) => {
  const [current, setCurrent] = useState(() => Math.min(saved?.step ?? 0, tabs.length - 1));
  const [furthest, setFurthest] = useState(saved?.furthest ?? 0);
  const [validate, setValidate] = useState(false);

  const show = (index: number) => {
    setCurrent(index);
    setFurthest((reached) => Math.max(reached, index));
    top.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const goTo = (index: number, answers: Answers) => {
    const [blocked] = issuesIn(tabs.slice(current, Math.max(index, current)), answers);

    if (blocked === undefined) return show(index);

    setValidate(true);
    show(current + blocked);
  };

  return { current, furthest, validate, setValidate, show, goTo };
};

const SaveButton = ({ onSave }: { onSave: () => void }) => {
  const { t } = useTranslation('tms');
  const [saved, setSaved] = useState(false);

  return (
    <Button
      type="button"
      variant="outline"
      onClick={() => {
        onSave();
        setSaved(true);
        setTimeout(() => setSaved(false), 2500);
        toast({
          variant: 'success',
          title: t('Saved'),
          description: t('Saved in this browser. Send it to MTO when it is complete.'),
        });
      }}
    >
      {saved ? <IconCheck className="text-success" /> : <IconDeviceFloppy />}
      {saved ? t('Saved') : t('Save')}
    </Button>
  );
};

const StepFooter = ({
  step,
  last,
  busy,
  message,
  onBack,
  onNext,
  onSave,
}: {
  step: number;
  last: boolean;
  busy: boolean;
  message?: string;
  onBack: () => void;
  onNext: () => void;
  onSave: () => void;
}) => {
  const { t } = useTranslation('tms');

  return (
    <div className="sticky bottom-3 flex flex-col gap-2 rounded-xl border bg-background/90 p-3 shadow-lg backdrop-blur">
      {message && (
        <p role="alert" className="text-sm text-destructive-text">
          {message}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button type="button" variant="ghost" disabled={step === 0} onClick={onBack}>
          <IconArrowLeft />
          {t('Back')}
        </Button>
        <div className="flex flex-wrap gap-2">
          <SaveButton onSave={onSave} />
          {last ? (
            <Button type="submit" disabled={busy}>
              {busy ? <Spinner size="sm" /> : <IconSend />}
              {t('Send to MTO')}
            </Button>
          ) : (
            <Button type="button" onClick={onNext}>
              {t('Continue')}
              <IconArrowRight />
            </Button>
          )}
        </div>
      </div>
    </div>
  );
};

const StepCard = ({
  tab,
  answers,
  onAnswers,
  tools,
  validate,
  extra,
}: {
  tab: Tab;
  answers: Answers;
  onAnswers: EditAnswers;
  tools: FormTools;
  validate: boolean;
  extra?: ReactNode;
}) => (
  <section className="flex flex-col gap-5 rounded-xl border bg-background p-5 shadow-xs">
    <h3 className="text-lg leading-snug font-bold">{tab.title}</h3>
    {tab.groups
      .filter((group) => groupShown(group, answers))
      .map((group, index, shown) => (
        <FormGroup
          key={group.key}
          group={group}
          showTitle={group.title.trim() !== tab.title.trim()}
          answers={answers}
          tools={tools}
          validate={validate}
          onChange={onAnswers}
        >
          {index === shown.length - 1 && extra}
        </FormGroup>
      ))}
  </section>
);

type FormProps = {
  id?: string;
  draftKey: string;
  form: Form;
  initial: Sent;
  branches: { id: string; name: string }[];
  tools: FormTools;
  saving: boolean;
  onSubmit: (sent: Sent) => void;
};

const useRegistrationForm = ({ draftKey, form, initial, onSubmit }: FormProps) => {
  const [stored, store] = useAtom(registrationDraftState(draftKey));
  const [saved] = useState(stored);
  const top = useRef<HTMLDivElement>(null);
  const { draft, onAnswers, onBranches, dirty, markSaved } = useDraft(initial, saved);
  const steps = useSteps(form.tabs, saved, top);

  const [reviewing, setReviewing] = useState(false);

  /** Checks every answer, then opens the review; `send` sends from there. */
  const submit = () => {
    const [first] = issuesIn(form.tabs, draft.answers);

    steps.setValidate(true);

    if (first !== undefined) {
      notifyInvalid();
      steps.show(first);
    } else setReviewing(true);
  };

  const send = () => {
    setReviewing(false);
    onSubmit(initial.branchIds ? draft : { answers: draft.answers });
  };

  const save = () => {
    store({ ...draft, step: steps.current, furthest: steps.furthest });
    markSaved();
  };

  const review = { open: reviewing, onClose: () => setReviewing(false), onSubmit: send };

  return { top, draft, onAnswers, onBranches, dirty, steps, submit, save, review };
};

export const RegistrationForm = (props: FormProps) => {
  const { id, form, branches, tools, saving } = props;
  const { t } = useTranslation('tms');

  const { top, draft, onAnswers, onBranches, dirty, steps, submit, save, review } =
    useRegistrationForm(props);

  const tab = form.tabs[steps.current];
  const issues = steps.validate ? issuesIn(form.tabs, draft.answers) : [];
  const busy = saving || tools.files.uploading;
  const branchTab = joinsBranches(draft.answers) ? branchTabOf(form.tabs) : undefined;

  return (
    <form
      id={id}
      className="@container flex flex-col gap-5 p-4"
      aria-busy={busy}
      onSubmit={(event) => {
        event.preventDefault();

        if (!busy) submit();
      }}
    >
      <LeaveGuard dirty={dirty && !saving} />
      <div ref={top} className="scroll-mt-4">
        <FormStepper
          titles={form.tabs.map(({ title }) => title)}
          current={steps.current}
          furthest={steps.furthest}
          issues={issues}
          onSelect={(index) => steps.goTo(index, draft.answers)}
        />
      </div>
      {tab && (
        <StepCard
          key={tab.key}
          tab={tab}
          answers={draft.answers}
          onAnswers={onAnswers}
          tools={tools}
          validate={steps.validate}
          extra={
            branchTab === tab.key && (
              <BranchPicker
                branches={branches}
                value={draft.branchIds ?? []}
                onChange={onBranches}
              />
            )
          }
        />
      )}
      <StepFooter
        step={steps.current}
        last={steps.current === form.tabs.length - 1}
        busy={busy}
        message={issues.length ? t('Check the highlighted answers') : undefined}
        onBack={() => steps.show(steps.current - 1)}
        onNext={() => steps.goTo(steps.current + 1, draft.answers)}
        onSave={save}
      />
      <ReviewDialog
        {...review}
        form={form}
        answers={draft.answers}
        branchIds={props.initial.branchIds && draft.branchIds}
        branchTab={props.initial.branchIds && branchTab}
        branches={branches}
        tools={tools}
        busy={busy}
      />
    </form>
  );
};
