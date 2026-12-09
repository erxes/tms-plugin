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
import { lines, text } from '~/lib/form.ts';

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
  /** One line, a text, or a list typed one item per line. */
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
      { field: 'highlights', label: 'Highlights', icon: IconSparkles, kind: 'list', rows: 3 },
    ],
  },
  {
    title: 'What is included',
    specs: [
      { field: 'included', label: 'Included', icon: IconCheck, kind: 'list', rows: 3 },
      { field: 'excluded', label: 'Not included', icon: IconX, kind: 'list', rows: 3 },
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

/** The words a content form sends: a list field one item per line. */
export const wordsOf = (form: FormData) => ({
  summary: text(form, 'summary'),
  description: text(form, 'description'),
  highlights: lines(form, 'highlights'),
  included: lines(form, 'included'),
  excluded: lines(form, 'excluded'),
  importantInfo: text(form, 'importantInfo'),
  terms: text(form, 'terms'),
  seoTitle: text(form, 'seoTitle'),
  seoDescription: text(form, 'seoDescription'),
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
  const value = shown(values[spec.field]);

  // In a translation an empty field is not translated: readers get the tour's own words.
  const hint =
    own && !value
      ? t('Not translated: readers get the {{language}} text.', { language: ownName })
      : spec.hint
        ? t(spec.hint)
        : spec.kind === 'list'
          ? t('One per line.')
          : undefined;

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
