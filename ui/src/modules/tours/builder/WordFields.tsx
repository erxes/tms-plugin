import {
  IconAlignLeft,
  IconCheck,
  IconInfoCircle,
  IconLetterCase,
  IconListCheck,
  IconSearch,
  IconSparkles,
  IconTextCaption,
  IconX,
} from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { FormGroup, FormInput, FormTextarea } from '~/components/Forms.tsx';
import type { Tour } from '~/lib/api.ts';
import { ListField } from '~/components/ListField.tsx';
import { items, optional, text } from '~/lib/form.ts';
import { useBuilder } from './state.tsx';

export type Words = Pick<
  Tour,
  | 'name'
  | 'summary'
  | 'description'
  | 'highlights'
  | 'included'
  | 'excluded'
  | 'importantInfo'
  | 'terms'
  | 'seoTitle'
  | 'seoDescription'
>;

type Field = keyof Words;

interface Spec {
  field: Field;
  label: string;
  icon: typeof IconCheck;
  /** One line, a text, or a list of items. */
  kind: 'line' | 'text' | 'list';
  rows?: number;
  max?: number;
  hint?: string;
  /** Only a translation edits it here; the tour's own name is in Basic information. */
  translationOnly?: boolean;
}

const GROUPS: { title: string; specs: Spec[] }[] = [
  {
    title: 'Description',
    specs: [
      {
        field: 'name',
        label: 'Name',
        icon: IconLetterCase,
        kind: 'line',
        max: 200,
        translationOnly: true,
      },
      {
        field: 'summary',
        label: 'Short description',
        icon: IconTextCaption,
        kind: 'text',
        rows: 2,
        max: 500,
        hint: 'A line or two for lists and cards.',
      },
      {
        field: 'description',
        label: 'Full description',
        icon: IconAlignLeft,
        kind: 'text',
        rows: 6,
        max: 5000,
      },
      { field: 'highlights', label: 'Highlights', icon: IconSparkles, kind: 'list' },
    ],
  },
  {
    title: 'What is included',
    specs: [
      { field: 'included', label: 'Included', icon: IconCheck, kind: 'list' },
      { field: 'excluded', label: 'Not included', icon: IconX, kind: 'list' },
    ],
  },
  {
    title: 'Information and terms',
    specs: [
      {
        field: 'importantInfo',
        label: 'Important information',
        icon: IconInfoCircle,
        kind: 'text',
        rows: 3,
        max: 5000,
      },
      {
        field: 'terms',
        label: 'Terms and conditions',
        icon: IconListCheck,
        kind: 'text',
        rows: 4,
        max: 5000,
      },
    ],
  },
  {
    title: 'Search engines',
    specs: [
      {
        field: 'seoTitle',
        label: 'SEO title',
        icon: IconSearch,
        kind: 'line',
        max: 70,
        hint: 'Up to 70 characters.',
      },
      {
        field: 'seoDescription',
        label: 'SEO description',
        icon: IconSearch,
        kind: 'text',
        rows: 2,
        max: 160,
        hint: 'Up to 160 characters.',
      },
    ],
  },
];

/** The words a content form sends: a list one box per item. */
export const wordsOf = (form: FormData) => ({
  summary: text(form, 'summary'),
  description: text(form, 'description'),
  highlights: items(form, 'highlights'),
  included: items(form, 'included'),
  excluded: items(form, 'excluded'),
  importantInfo: text(form, 'importantInfo'),
  terms: text(form, 'terms'),
  seoTitle: text(form, 'seoTitle'),
  seoDescription: text(form, 'seoDescription'),
});

/** Send only the fields this editor owns. Clearing a translated name restores the original. */
export const translationOf = (form: FormData, section: 'basics' | 'content' | 'all') => ({
  name: optional(form, 'name'),
  ...(section !== 'content' &&
    form.has('difficulty') && { difficulty: optional(form, 'difficulty') }),
  ...(section !== 'basics' && wordsOf(form)),
});

const shown = (value: string | string[] | null | undefined) =>
  Array.isArray(value) ? value.join('\n') : (value ?? '');

type Values = Partial<Record<Field, string | string[] | null>>;

const WordField = ({
  spec,
  values,
  own,
  ownName,
}: {
  spec: Spec;
  values: Values;
  own?: Words;
  ownName?: string;
}) => {
  const { t } = useTranslation('tms');
  const { touch } = useBuilder();
  const value = shown(values[spec.field]);

  // In a translation an empty field is not translated: readers get the tour's own words.
  const hint =
    own && !value
      ? t('Not translated: readers get the {{language}} text.', { language: ownName })
      : spec.hint
        ? t(spec.hint)
        : undefined;

  if (spec.kind === 'list') {
    const listed = values[spec.field];
    const original = own?.[spec.field];

    return (
      <ListField
        label={t(spec.label)}
        icon={spec.icon}
        name={spec.field}
        hint={hint}
        defaultValue={Array.isArray(listed) ? listed : []}
        placeholders={Array.isArray(original) ? original : []}
        onEdit={touch}
      />
    );
  }

  const props = {
    label: t(spec.label),
    icon: spec.icon,
    name: spec.field,
    defaultValue: value,
    placeholder: own ? shown(own[spec.field]) : undefined,
    hint,
    maxLength: spec.max,
  };

  return spec.kind === 'line' ? (
    <FormInput {...props} />
  ) : (
    <FormTextarea {...props} rows={spec.rows} />
  );
};

/**
 * The content fields, filled with `values`. In a translation (`own` given), each field's
 * placeholder is the tour's own words, and an empty field says it falls back to them.
 */
export const WordFields = ({
  values,
  own,
  ownName,
}: {
  values: Values;
  own?: Words;
  ownName?: string;
}) => {
  const { t } = useTranslation('tms');

  return GROUPS.map((group) => (
    <FormGroup key={group.title} title={t(group.title)}>
      {group.specs
        .filter((spec) => !spec.translationOnly || own !== undefined)
        .map((spec) => (
          <WordField key={spec.field} spec={spec} values={values} own={own} ownName={ownName} />
        ))}
    </FormGroup>
  ));
};
