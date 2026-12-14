import type { Outputs } from '~/lib/api.ts';

export type RegistrationPage = Outputs['mto']['registration'];

export type Form = NonNullable<RegistrationPage['form']>;

export type Tab = Form['tabs'][number];

export type Group = Tab['groups'][number];

export type Field = Group['fields'][number];

export type Option = NonNullable<Field['options']>[number];

export type Locations = RegistrationPage['locations'];

export type Answers = Record<string, unknown>;

export type EditAnswers = (update: (answers: Answers) => Answers) => void;

type Condition = NonNullable<Field['hideWhen']>;

export const answerText = (value: unknown) => (typeof value === 'string' ? value : '');

export const answerList = (value: unknown) =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];

export const answerRecord = (value: unknown): Answers => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};

  return Object.fromEntries(Object.entries(value));
};

export const answerRows = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

export const answerFor = (answers: Answers, field: Field) => {
  if (Object.hasOwn(answers, field.key)) return answers[field.key];

  return field.legacyKey ? answers[field.legacyKey] : undefined;
};

const matches = (answers: Answers, { key, value }: Pick<Condition, 'key' | 'value'>) => {
  const answer = answers[key];

  return Array.isArray(answer) ? answer.includes(value) : answer === value;
};

const meets = (answers: Answers, condition: Condition) =>
  matches(answers, condition) && (!condition.also || matches(answers, condition.also));

export const fieldShown = (field: Field, answers: Answers) =>
  !(field.hideWhen && meets(answers, field.hideWhen)) &&
  (!field.showWhen || meets(answers, field.showWhen));

export const isAttachment = ({ kind }: Field) => kind === 'file' || kind === 'file_list';

const missingValue = (field: Field, value: unknown) => {
  if (field.acknowledgment) return value !== true;

  if (typeof value === 'string') return value.trim() === '';

  if (Array.isArray(value)) return value.length === 0;

  return value === null || value === undefined;
};

const invalidContact = (key: string, value: string) => {
  if (/phone/i.test(key) && !/^\d{8}$/.test(value)) return 'phone';

  if (/email/i.test(key) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return 'email';

  if (!/website/i.test(key)) return undefined;

  const url = URL.parse(/^https?:\/\//i.test(value) ? value : `https://${value}`);

  return url && !url.username && !url.password && /\.[a-z][a-z0-9-]+$/i.test(url.hostname)
    ? undefined
    : 'website';
};

export type Issue = 'required' | 'phone' | 'email' | 'website';

export const fieldIssue = (field: Field, answers: Answers): Issue | undefined => {
  if (!fieldShown(field, answers)) return undefined;

  const value = answerFor(answers, field);

  if (missingValue(field, value)) return field.required ? 'required' : undefined;

  return typeof value === 'string' && field.kind === 'text'
    ? invalidContact(field.key, value.trim())
    : undefined;
};

const groupInvalid = (group: Group, answers: Answers) => {
  if (!group.repeat) return group.fields.some((field) => fieldIssue(field, answers));

  return answerRows(answers[group.key]).some((row) =>
    group.fields.some((field) => fieldIssue(field, answerRecord(row))),
  );
};

export const invalidTabs = (tabs: Tab[], answers: Answers) =>
  tabs
    .filter((tab) => tab.groups.some((group) => groupInvalid(group, answers)))
    .map(({ key }) => key);

export const groupShown = (group: Group, answers: Answers) =>
  group.repeat || group.fields.some((field) => fieldShown(field, answers));

type LocationPart = 'City' | 'District' | 'Khoroo';

const locationKey = (prefix: string | undefined, part: LocationPart) =>
  prefix ? `${prefix}${part}` : part.toLowerCase();

const named = (names: string[]) => names.map((name) => ({ value: name, label: name }));

export type Subdistrict = (number: number, capital: boolean) => string;

const subdistricts = (capital: boolean, name: Subdistrict) =>
  Array.from({ length: capital ? 50 : 30 }, (_, index) => ({
    value: String(index + 1),
    label: name(index + 1, capital),
  }));

export const fieldOptions = (
  field: Field,
  answers: Answers,
  locations: Locations,
  subdistrict: Subdistrict,
): Option[] => {
  if (!field.location) return field.options ?? [];

  if (field.location === 'cityOrAimag') return named([locations.capital, ...locations.aimags]);

  const city = answerText(answers[locationKey(field.locationPrefix, 'City')]);

  if (field.location === 'district') return named(locations.districts[city] ?? []);

  const district = answerText(answers[locationKey(field.locationPrefix, 'District')]);

  if (!locations.districts[city]?.includes(district)) return [];

  return subdistricts(city === locations.capital, subdistrict);
};

export const withAnswer = (answers: Answers, field: Field, value: unknown) => {
  const next = { ...answers, [field.key]: value };
  const prefix = field.locationPrefix;

  if (field.location === 'cityOrAimag') delete next[locationKey(prefix, 'District')];

  if (field.location === 'cityOrAimag' || field.location === 'district')
    delete next[locationKey(prefix, 'Khoroo')];

  return next;
};

export const joinsBranches = ({ branchAssociationJoin }: Answers) =>
  branchAssociationJoin === 'Yes' || answerList(branchAssociationJoin).includes('Yes');

export const branchTabOf = (tabs: Tab[]) =>
  tabs.find((tab) =>
    tab.groups.some((group) => group.fields.some(({ key }) => key === 'branchAssociationJoin')),
  )?.key;

export const MAX_BRANCHES = 3;
