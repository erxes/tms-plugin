import type { ComponentType, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { CardForm } from '~/components/SaveForm.tsx';
import { ShareBar } from '~/components/ShareBar.tsx';
import type { Language } from './languages.ts';
import { type Field, FieldRow, translatedCount } from './TranslationFields.tsx';

/** The form around the rows: a card's own by default, the builder's tracked one inside it. */
export type RowsForm = ComponentType<{
  save: (form: FormData) => void;
  error: Error | null;
  pending: boolean;
  children: ReactNode;
}>;

/** How much is done, as a count and a bar. */
const Progress = ({ fields }: { fields: Field[] }) => {
  const { t } = useTranslation('tms');
  const done = translatedCount(fields);

  return (
    <span className="flex items-center gap-2 text-xs font-normal text-muted-foreground">
      <ShareBar
        className="h-1.5 w-20"
        total={fields.length}
        parts={[{ key: 'done', value: done, fill: 'bg-success' }]}
      />
      {t('{{done}} of {{total}} translated', { done, total: fields.length })}
    </span>
  );
};

export const Titled = ({ title, fields }: { title: string; fields: Field[] }) => (
  <span className="flex flex-wrap items-center gap-3">
    {title}
    <Progress fields={fields} />
  </span>
);

export const Rows = ({
  fields,
  language,
  disabled,
}: {
  fields: Field[];
  /** The language translated into. */
  language: Language;
  disabled: boolean;
}) =>
  fields.map((field) => (
    <FieldRow key={field.name} field={field} language={language} disabled={disabled} />
  ));

/** A form when the member may write here, else the same rows to read. */
export const Editable = ({
  editable,
  form: RowsIn = CardForm,
  save,
  error,
  pending,
  children,
}: {
  editable: boolean;
  form?: RowsForm;
  save: (form: FormData) => void;
  error: Error | null;
  pending: boolean;
  children: ReactNode;
}) =>
  editable ? (
    <RowsIn save={save} error={error} pending={pending}>
      {children}
    </RowsIn>
  ) : (
    <div className="flex flex-col gap-3">{children}</div>
  );
