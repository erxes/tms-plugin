import type { DataExtensionField } from '@erxes/core-contract';
import {
  IconAlignLeft,
  IconArrowsLeftRight,
  IconCalendar,
  IconLetterCase,
  IconListCheck,
  IconNumber,
  IconSelect,
  IconToggleLeft,
  IconUserCircle,
} from '@tabler/icons-react';

export type Field = DataExtensionField;

/** How the record forms draw each type of core's Data Extensions fields; they draw no other. */
const KINDS = {
  text: 'text',
  email: 'text',
  phone: 'text',
  url: 'text',
  longText: 'textarea',
  number: 'number',
  percent: 'number',
  rating: 'number',
  date: 'date',
  boolean: 'boolean',
  select: 'select',
  multiSelect: 'multiselect',
  member: 'records',
  relation: 'records',
} as const;

export type Kind = (typeof KINDS)[keyof typeof KINDS];

const known = (type: string): type is keyof typeof KINDS => Object.hasOwn(KINDS, type);

export const kindOf = (field: Field): Kind | null => (known(field.type) ? KINDS[field.type] : null);

export const iconOf = (field: Field) => {
  const icon = {
    text: IconLetterCase,
    textarea: IconAlignLeft,
    number: IconNumber,
    date: IconCalendar,
    select: IconSelect,
    multiselect: IconListCheck,
    boolean: IconToggleLeft,
    records: field.type === 'member' ? IconUserCircle : IconArrowsLeftRight,
  } satisfies Record<Kind, unknown>;

  return icon[kindOf(field) ?? 'text'];
};

/** The strings a field value carries; a single value's array, or none. */
export const textsOf = (value: unknown) =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
