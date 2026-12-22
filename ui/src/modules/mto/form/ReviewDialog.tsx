import { IconSend } from '@tabler/icons-react';
import { Button, Dialog, Spinner, Table, useFormat, useItemKeys } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { FormTools } from './AnswerField.tsx';
import {
  answerFor,
  answerList,
  answerRecord,
  answerRows,
  answerText,
  type Answers,
  type Field,
  fieldOptions,
  fieldShown,
  type Form,
  type Group,
  groupShown,
  isAttachment,
  type Tab,
} from './model.ts';

/** What an empty answer reads as. */
const NONE = '—';

type AnswerText = (field: Field, answers: Answers) => string;

const dayOf = (text: string) => {
  const [year, month, day] = text.slice(0, 10).split('-').map(Number);

  return year && month && day ? new Date(year, month - 1, day) : null;
};

/** An answer as the member reads it: choices by their label, yes or no, a date, file names. */
const useAnswerText = (tools: FormTools): AnswerText => {
  const { t } = useTranslation('tms');
  const format = useFormat();

  return (field, answers) => {
    const value = answerFor(answers, field);

    if (isAttachment(field)) {
      const keys = field.kind === 'file_list' ? answerList(value) : [answerText(value)];

      return keys.filter(Boolean).map(tools.files.nameOf).join(', ');
    }

    if (typeof value === 'boolean') return value ? t('Yes') : t('No');

    const options = fieldOptions(field, answers, tools.locations, (number, capital) =>
      capital ? t('Khoroo {{number}}', { number }) : t('Bag {{number}}', { number }),
    );

    const labelOf = (choice: string) =>
      options.find((option) => option.value === choice)?.label ?? choice;

    if (Array.isArray(value)) return answerList(value).map(labelOf).join(', ');

    const text = answerText(value).trim();
    const day = field.kind === 'date' && text ? dayOf(text) : null;

    return day ? format.date(day) : labelOf(text);
  };
};

const Answer = ({ label, text }: { label: string; text: string }) => (
  <div className="grid gap-1 @lg:grid-cols-5 @lg:gap-4">
    <dt className="min-w-0 text-sm wrap-break-word text-muted-foreground @lg:col-span-2">
      {label}
    </dt>
    <dd className="min-w-0 text-sm wrap-break-word whitespace-pre-line @lg:col-span-3">
      {text || NONE}
    </dd>
  </div>
);

const RepeatedAnswers = ({
  group,
  rows,
  textOf,
}: {
  group: Group;
  rows: unknown[];
  textOf: AnswerText;
}) => {
  const keys = useItemKeys(rows.length);

  if (!rows.length) return <p className="text-sm">{NONE}</p>;

  return (
    <div className="overflow-x-auto rounded-lg border">
      <Table className="table-auto">
        <Table.Header>
          <Table.Row>
            {group.fields.map((field) => (
              <Table.Head key={field.key}>{field.label}</Table.Head>
            ))}
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {rows.map((row, index) => {
            const answers = answerRecord(row);

            return (
              <Table.Row key={keys.keyAt(index)}>
                {group.fields.map((field) => (
                  <Table.Cell key={field.key}>
                    <span className="px-2 text-sm wrap-break-word">
                      {(fieldShown(field, answers) && textOf(field, answers)) || NONE}
                    </span>
                  </Table.Cell>
                ))}
              </Table.Row>
            );
          })}
        </Table.Body>
      </Table>
    </div>
  );
};

const TabAnswers = ({
  tab,
  answers,
  textOf,
  branches,
}: {
  tab: Tab;
  answers: Answers;
  textOf: AnswerText;
  branches?: string;
}) => {
  const { t } = useTranslation('tms');

  return (
    <section className="flex flex-col gap-4 rounded-xl border p-4">
      <h3 className="text-base font-bold">{tab.title}</h3>
      {tab.groups
        .filter((group) => groupShown(group, answers))
        .map((group) => (
          <div key={group.key} className="flex flex-col gap-3">
            {group.title.trim() !== tab.title.trim() && (
              <h4 className="text-sm font-semibold text-muted-foreground">{group.title}</h4>
            )}
            {group.repeat ? (
              <RepeatedAnswers
                group={group}
                rows={answerRows(answers[group.key])}
                textOf={textOf}
              />
            ) : (
              <dl className="flex flex-col gap-2">
                {group.fields
                  .filter((field) => fieldShown(field, answers))
                  .map((field) => (
                    <Answer key={field.key} label={field.label} text={textOf(field, answers)} />
                  ))}
              </dl>
            )}
          </div>
        ))}
      {branches !== undefined && (
        <dl>
          <Answer label={t('Branch associations')} text={branches} />
        </dl>
      )}
    </section>
  );
};

/**
 * Every answer as MTO will receive it, read only, before the form is sent: "Back to edit" closes
 * it, "Submit" sends.
 */
export const ReviewDialog = ({
  open,
  form,
  answers,
  branchIds = [],
  branchTab,
  branches,
  tools,
  busy,
  onClose,
  onSubmit,
}: {
  open: boolean;
  form: Form;
  answers: Answers;
  branchIds?: string[];
  branchTab?: string;
  branches: { id: string; name: string }[];
  tools: FormTools;
  busy: boolean;
  onClose: () => void;
  onSubmit: () => void;
}) => {
  const { t } = useTranslation('tms');
  const textOf = useAnswerText(tools);

  const branchNames = branchIds
    .map((id) => branches.find((branch) => branch.id === id)?.name ?? id)
    .join(', ');

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Content size="wide" className="flex flex-col">
        <Dialog.Header>
          <Dialog.Title>{t('Check your answers')}</Dialog.Title>
          <Dialog.Description>
            {t('mto-review-hint', 'MTO receives these answers. Go back to change one.')}
          </Dialog.Description>
        </Dialog.Header>
        <div className="@container flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto">
          {form.tabs.map((tab) => (
            <TabAnswers
              key={tab.key}
              tab={tab}
              answers={answers}
              textOf={textOf}
              branches={branchTab === tab.key ? branchNames : undefined}
            />
          ))}
        </div>
        <Dialog.Footer>
          <Button type="button" variant="outline" onClick={onClose}>
            {t('Back to edit')}
          </Button>
          <Button type="button" disabled={busy} onClick={onSubmit}>
            {busy ? <Spinner size="sm" /> : <IconSend />}
            {t('Submit')}
          </Button>
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog>
  );
};
