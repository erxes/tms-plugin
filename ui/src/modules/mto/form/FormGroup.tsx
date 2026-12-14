import { IconPlus, IconTrash } from '@tabler/icons-react';
import { Button, useItemKeys } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { AnswerField, type FormTools } from './AnswerField.tsx';
import { answerRecord, answerRows, type Answers, type EditAnswers, type Group } from './model.ts';

const GRID = 'grid gap-5 @lg:grid-cols-2';

type GroupProps = {
  group: Group;
  answers: Answers;
  tools: FormTools;
  validate: boolean;
  onChange: EditAnswers;
};

const RepeatedRows = ({ group, answers, tools, validate, onChange }: GroupProps) => {
  const { t } = useTranslation('tms');
  const rows = answerRows(answers[group.key]);
  const keys = useItemKeys(rows.length);

  const save = (update: (items: unknown[]) => unknown[]) =>
    onChange((current) => ({ ...current, [group.key]: update(answerRows(current[group.key])) }));

  return (
    <div className="flex flex-col gap-3">
      {rows.map((row, index) => (
        <div key={keys.keyAt(index)} className="flex flex-col gap-3 border-b pb-3">
          <div className={GRID}>
            {group.fields.map((field) => (
              <AnswerField
                key={field.key}
                field={field}
                answers={answerRecord(row)}
                tools={tools}
                validate={validate}
                onChange={(next) =>
                  save((items) =>
                    items.map((item, at) => (at === index ? next(answerRecord(item)) : item)),
                  )
                }
              />
            ))}
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="self-start"
            onClick={() => {
              keys.removed(index);
              save((items) => items.filter((_, at) => at !== index));
            }}
          >
            <IconTrash />
            {t('Remove entry')}
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="self-start"
        onClick={() => {
          keys.added();
          save((items) => [...items, {}]);
        }}
      >
        <IconPlus />
        {t('mto-add-entry', 'Add entry')}
      </Button>
    </div>
  );
};

export const FormGroup = (props: GroupProps & { showTitle: boolean; children?: ReactNode }) => {
  const { group, showTitle, answers, tools, validate, onChange, children } = props;

  return (
    <div className="flex min-w-0 flex-col gap-4 border-t pt-5 first-of-type:border-t-0 first-of-type:pt-0">
      {showTitle && <h4 className="text-sm font-semibold text-muted-foreground">{group.title}</h4>}
      {group.repeat ? (
        <RepeatedRows {...props} />
      ) : (
        <div className={GRID}>
          {group.fields.map((field) => (
            <AnswerField
              key={field.key}
              field={field}
              answers={answers}
              tools={tools}
              validate={validate}
              onChange={onChange}
            />
          ))}
        </div>
      )}
      {children}
    </div>
  );
};
