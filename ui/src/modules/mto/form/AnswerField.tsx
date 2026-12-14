import { Checkbox, cn, Input, Label, Textarea } from 'erxes-ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Attachment, type Files } from './Attachment.tsx';
import { Choice, type ControlState, MultipleChoice, RadioChoice } from './Choices.tsx';
import {
  answerFor,
  answerList,
  answerText,
  type Answers,
  type EditAnswers,
  type Field,
  fieldIssue,
  fieldOptions,
  fieldShown,
  isAttachment,
  type Issue,
  type Locations,
  withAnswer,
} from './model.ts';

export interface FormTools {
  locations: Locations;
  files: Files;
}

const WIDE_KINDS = new Set(['textarea', 'file', 'file_list', 'multiselect', 'checkbox_group']);

const isWide = (field: Field) => WIDE_KINDS.has(field.kind) || field.kind === 'boolean';

const inputModeOf = (key: string) => {
  if (/phone/i.test(key)) return 'tel';

  if (/email/i.test(key)) return 'email';

  return /website/i.test(key) ? 'url' : undefined;
};

const useIssueText = (issue: Issue | undefined) => {
  const { t } = useTranslation('tms');

  switch (issue) {
    case 'phone':
      return t('Enter an eight-digit phone number');
    case 'email':
      return t('Enter a valid email address');
    case 'website':
      return t('Enter a valid website address');
    case 'required':
      return t('Enter an answer');
    default:
      return undefined;
  }
};

type InputProps = {
  id: string;
  field: Field;
  answers: Answers;
  tools: FormTools;
  onChange: (value: unknown) => void;
  control: ControlState;
};

const ChoiceInput = ({ id, field, answers, tools, onChange, control }: InputProps) => {
  const { t } = useTranslation('tms');
  const value = answerFor(answers, field);

  const options = fieldOptions(field, answers, tools.locations, (number, capital) =>
    capital ? t('Khoroo {{number}}', { number }) : t('Bag {{number}}', { number }),
  );

  if (field.radio && field.kind === 'boolean') {
    return (
      <RadioChoice
        id={id}
        selected={typeof value === 'boolean' ? String(value) : ''}
        options={[
          { value: 'true', label: t('Yes') },
          { value: 'false', label: t('No') },
        ]}
        control={control}
        onChange={(next) => onChange(next === 'true')}
      />
    );
  }

  if (field.radio) {
    const multiple = field.kind !== 'select';

    return (
      <RadioChoice
        id={id}
        selected={multiple ? (answerList(value)[0] ?? '') : answerText(value)}
        options={options}
        control={control}
        onChange={(next) => onChange(multiple ? [next] : next)}
      />
    );
  }

  if (field.kind === 'select') {
    return (
      <Choice
        id={id}
        selected={answerText(value)}
        options={options}
        control={control}
        onChange={onChange}
        location={field.location}
      />
    );
  }

  return (
    <MultipleChoice
      id={id}
      options={options}
      selected={answerList(value)}
      onChange={onChange}
      control={control}
    />
  );
};

const CHOICE_KINDS = new Set(['select', 'multiselect', 'checkbox_group']);

const AnswerInput = (props: InputProps) => {
  const { id, field, answers, onChange, control } = props;
  const value = answerFor(answers, field);
  const text = answerText(value);

  if (field.radio || CHOICE_KINDS.has(field.kind)) return <ChoiceInput {...props} />;

  if (field.kind === 'boolean') {
    return <Checkbox id={id} {...control} checked={value === true} onCheckedChange={onChange} />;
  }

  if (field.kind === 'textarea') {
    return (
      <Textarea
        id={id}
        {...control}
        rows={3}
        value={text}
        onChange={(event) => onChange(event.currentTarget.value)}
      />
    );
  }

  return (
    <Input
      id={id}
      {...control}
      type={field.kind === 'date' ? 'date' : 'text'}
      inputMode={inputModeOf(field.key)}
      value={field.kind === 'date' ? text.slice(0, 10) : text}
      onChange={(event) => onChange(event.currentTarget.value)}
    />
  );
};

export const AnswerField = ({
  field,
  answers,
  tools,
  validate,
  onChange,
}: {
  field: Field;
  answers: Answers;
  tools: FormTools;
  validate: boolean;
  onChange: EditAnswers;
}) => {
  const id = useId();
  const labelId = `${id}-label`;
  const message = useIssueText(validate ? fieldIssue(field, answers) : undefined);

  if (!fieldShown(field, answers)) return null;

  const errorId = message ? `${id}-error` : undefined;
  const invalid = message ? true : undefined;
  const change = (value: unknown) => onChange((current) => withAnswer(current, field, value));
  const checkbox = field.kind === 'boolean' && !field.radio;

  const control: ControlState = {
    'aria-labelledby': labelId,
    'aria-describedby': errorId,
    'aria-invalid': invalid,
    'aria-required': field.required || undefined,
  };

  return (
    <div
      className={cn(
        'grid min-w-0 content-start gap-2',
        isWide(field) && '@lg:col-span-2',
        checkbox && 'flex flex-row-reverse items-start justify-end gap-2',
      )}
    >
      <Label id={labelId} htmlFor={id} variant="plain" className="block min-w-0 wrap-break-word">
        {field.label}
        {field.required && (
          <span className="ml-0.5 text-destructive-text" aria-hidden="true">
            *
          </span>
        )}
      </Label>
      {isAttachment(field) ? (
        <Attachment
          id={id}
          field={field}
          value={answerFor(answers, field)}
          files={tools.files}
          onChange={change}
          describedBy={errorId ? `${labelId} ${errorId}` : labelId}
          invalid={invalid}
        />
      ) : (
        <AnswerInput
          id={id}
          field={field}
          answers={answers}
          tools={tools}
          onChange={change}
          control={control}
        />
      )}
      {message && (
        <p id={errorId} role="alert" className="text-xs text-destructive-text">
          {message}
        </p>
      )}
    </div>
  );
};
