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
import { MoreFields, OptionalSection } from '~/components/OptionalSection.tsx';
import { items, optional, text } from '~/lib/form.ts';
import { type Language, labelIn, LANGUAGE_NAMES, otherLanguage } from '@/tours/languages.ts';
import { useBuilder } from './state.tsx';

type Words = Pick<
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
  /** What a good one looks like, in the empty field. */
  example?: string;
  /** Takes both columns. */
  wide?: boolean;
  /** Only a translation edits it here; the tour's own name is in Basic information. */
  translationOnly?: boolean;
}

const GROUPS: { title: string; hint: string; specs: Spec[]; folded?: boolean }[] = [
  {
    title: 'About the tour',
    hint: 'The first thing travellers read on the website.',
    specs: [
      {
        field: 'name',
        label: 'Name',
        icon: IconLetterCase,
        kind: 'line',
        max: 200,
        wide: true,
        translationOnly: true,
      },
      {
        field: 'summary',
        label: 'Short description',
        icon: IconTextCaption,
        kind: 'text',
        rows: 2,
        max: 500,
        wide: true,
        hint: 'Shown under the name in the list of tours. A sentence or two.',
        example: 'e.g. Five days in the Gobi, with dunes, canyons and nights in a ger.',
      },
      {
        field: 'description',
        label: 'Full description',
        icon: IconAlignLeft,
        kind: 'text',
        rows: 6,
        max: 5000,
        wide: true,
        hint: 'Shown on the tour’s own page. A tour cannot be published without it.',
        example: 'Where it goes, what travellers see and do, and who it suits.',
      },
      {
        field: 'highlights',
        label: 'Highlights',
        icon: IconSparkles,
        kind: 'list',
        wide: true,
        hint: 'Three to five reasons to come, one to a line.',
        example: 'e.g. Sunset on the Khongor dunes',
      },
    ],
  },
  {
    title: 'What is included',
    hint: 'So travellers know what they pay for.',
    specs: [
      {
        field: 'included',
        label: 'Included',
        icon: IconCheck,
        kind: 'list',
        example: 'e.g. Meals and transport',
      },
      {
        field: 'excluded',
        label: 'Not included',
        icon: IconX,
        kind: 'list',
        example: 'e.g. Travel insurance',
      },
    ],
  },
  {
    title: 'Before they book',
    hint: 'Travellers read these before they book.',
    specs: [
      {
        field: 'importantInfo',
        label: 'Important information',
        icon: IconInfoCircle,
        kind: 'text',
        rows: 4,
        max: 5000,
        example: 'e.g. Nights are cold, so bring warm clothes.',
      },
      {
        field: 'terms',
        label: 'Terms and conditions',
        icon: IconListCheck,
        kind: 'text',
        rows: 4,
        max: 5000,
        example: 'e.g. The deposit is due within three days of booking.',
      },
    ],
  },
  {
    title: 'How it looks in Google (optional)',
    hint: 'Left empty, Google shows the tour’s name and short description.',
    folded: true,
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

/** What a translation is written in, and the tour's own words it translates. */
interface Translating {
  language: Language;
  own: Words;
}

const WordField = ({
  spec,
  values,
  translating,
}: {
  spec: Spec;
  values: Values;
  translating?: Translating;
}) => {
  const { t } = useTranslation('tms');
  const { touch } = useBuilder();
  const value = shown(values[spec.field]);
  const own = translating?.own;
  const label = translating ? labelIn(t(spec.label), translating.language) : t(spec.label);

  const example = spec.example && t(spec.example);

  // In a translation an empty field is not translated: readers get the tour's own words.
  const hint =
    translating && !value
      ? t('Not translated: readers get the {{language}} text.', {
          language: t(LANGUAGE_NAMES[otherLanguage(translating.language)]),
        })
      : spec.hint
        ? t(spec.hint)
        : undefined;

  if (spec.kind === 'list') {
    const listed = values[spec.field];
    const original = own?.[spec.field];

    return (
      <ListField
        label={label}
        icon={spec.icon}
        name={spec.field}
        hint={hint}
        defaultValue={Array.isArray(listed) ? listed : []}
        placeholders={Array.isArray(original) ? original : example ? [example] : []}
        wide={spec.wide}
        onEdit={touch}
      />
    );
  }

  const props = {
    label,
    icon: spec.icon,
    name: spec.field,
    defaultValue: value,
    placeholder: own ? shown(own[spec.field]) : example,
    hint,
    wide: spec.wide ?? false,
    maxLength: spec.max,
  };

  return spec.kind === 'line' ? (
    <FormInput {...props} />
  ) : (
    <FormTextarea {...props} rows={spec.rows} />
  );
};

/**
 * The content fields, filled with `values`. In a translation, each label says its language, each
 * placeholder is the tour's own words, and an empty field says it falls back to them.
 */
export const WordFields = ({
  values,
  translating,
}: {
  values: Values;
  translating?: Translating;
}) => {
  const { t } = useTranslation('tms');

  const fieldsOf = (specs: Spec[]) =>
    specs
      .filter((spec) => !spec.translationOnly || translating)
      .map((spec) => (
        <WordField key={spec.field} spec={spec} values={values} translating={translating} />
      ));

  return GROUPS.map(({ title, hint, specs, folded }) =>
    folded ? (
      <MoreFields key={title}>
        <OptionalSection
          label={t(title)}
          icon={IconSearch}
          filled={specs.some(({ field }) => shown(values[field]) !== '')}
        >
          <p className="text-xs text-muted-foreground">{t(hint)}</p>
          {fieldsOf(specs)}
        </OptionalSection>
      </MoreFields>
    ) : (
      <FormGroup key={title} title={t(title)} hint={t(hint)}>
        {fieldsOf(specs)}
      </FormGroup>
    ),
  );
};
