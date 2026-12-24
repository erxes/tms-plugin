// English is the key and Mongolian the translation. Each translation file has to match the code
// that uses it: every text key passed to t() has an entry with the same {{values}}, every entry is
// still a string somewhere in the code, and each English plural form belongs to a key in use.
import { globSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Visitor, parseSync } from 'oxc-parser';
import type { Argument, Expression } from 'oxc-parser';
import { z } from 'zod';

const root = resolve(import.meta.dirname, '..');

const Words = z.record(z.string(), z.string());

type Code = {
  /** Each key passed to t() as text, with its English default when the key is a name. */
  keys: Map<string, { file: string; english: string }>;
  /** Every string and property name in the code: keys reach t() through lists and API errors too. */
  strings: Set<string>;
  /** Templates such as `A {{status}} departure can't ${move}`, as patterns for the keys they make. */
  templates: RegExp[];
};

const escape = (text: string) => text.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** How `label` and `wordsOf` turn a code or field name into a key: `per_day` → `Per day`. */
const asLabel = (text: string) => {
  const words = text
    .replaceAll(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replaceAll('_', ' ')
    .toLowerCase();

  return `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
};

const textOf = (node: Argument | Expression): string[] => {
  if (node.type === 'Literal' && typeof node.value === 'string') return [node.value];

  if (node.type === 'TemplateLiteral' && !node.expressions.length)
    return node.quasis.map((quasi) => quasi.value.cooked ?? quasi.value.raw);

  if (node.type === 'ConditionalExpression')
    return [...textOf(node.consequent), ...textOf(node.alternate)];

  if (node.type === 'LogicalExpression') return [...textOf(node.left), ...textOf(node.right)];

  return [];
};

/** The page names `pageMeta` translates itself: its `heading`. */
const headingsIn = (page: Argument | undefined) =>
  page?.type === 'ObjectExpression'
    ? page.properties.flatMap((property) =>
        property.type === 'Property' &&
        property.key.type === 'Identifier' &&
        property.key.name === 'heading'
          ? textOf(property.value)
          : [],
      )
    : [];

const isT = (callee: Expression) =>
  (callee.type === 'Identifier' && callee.name === 't') ||
  (callee.type === 'MemberExpression' &&
    callee.property.type === 'Identifier' &&
    callee.property.name === 't');

const read = (patterns: string[]): Code => {
  const code: Code = { keys: new Map(), strings: new Set(), templates: [] };

  for (const file of patterns.flatMap((pattern) =>
    globSync(pattern, { cwd: root, exclude: ['**/__tests__/**', '**/*.test.ts*'] }),
  )) {
    const { program, errors } = parseSync(file, readFileSync(join(root, file), 'utf8'));

    if (errors.length) throw new Error(`${file} does not parse: ${errors[0]?.message ?? ''}`);

    new Visitor({
      Literal: (node) => {
        if (typeof node.value === 'string') code.strings.add(node.value);
      },
      Property: (node) => {
        if (node.key.type === 'Identifier') code.strings.add(node.key.name);
      },
      TemplateLiteral: (node) => {
        const parts = node.quasis.map((quasi) => quasi.value.cooked ?? quasi.value.raw);

        if (!node.expressions.length) for (const text of parts) code.strings.add(text);
        // Only a template with words of its own can name a key; `${a} ${b}` names anything.
        else if (/[a-z]{3}/i.test(parts.join('')))
          code.templates.push(new RegExp(`^${parts.map(escape).join('.+')}$`));
      },
      CallExpression: (node) => {
        if (node.callee.type === 'Identifier' && node.callee.name === 'pageMeta')
          for (const text of headingsIn(node.arguments.at(2)))
            code.keys.set(text, { file, english: text });

        const [key, fallback] = node.arguments;

        if (!key || !isT(node.callee)) return;

        const english = fallback ? textOf(fallback)[0] : undefined;

        for (const text of textOf(key)) code.keys.set(text, { file, english: english ?? text });
      },
    }).visit(program);
  }

  return code;
};

const wordsIn = (file: string) => Words.parse(JSON.parse(readFileSync(join(root, file), 'utf8')));

const valuesIn = (text: string) =>
  [...text.matchAll(/\{\{\s*([\w.]+)[^}]*\}\}/g)]
    .map((match) => match[1] ?? '')
    .toSorted((one, other) => one.localeCompare(other))
    .join(', ');

/** What `mn` lacks for the code, and what it holds that the code no longer says. */
const compare = (name: string, code: Code, mn: Record<string, string>) => {
  const labels = new Set([...code.strings].map(asLabel));

  const used = (key: string) =>
    code.strings.has(key) ||
    labels.has(key) ||
    code.templates.some((template) => template.test(key));

  return [
    ...[...code.keys]
      .filter(([key]) => !(key in mn))
      .map(([key, { file }]) => `${name}: no Mongolian for "${key}" (${file})`),
    ...Object.entries(mn).flatMap(([key, value]) => {
      const english = code.keys.get(key)?.english ?? key;

      return [
        ...(used(key) ? [] : [`${name}: "${key}" is translated but nothing uses it`]),
        ...(valuesIn(english) === valuesIn(value)
          ? []
          : [
              `${name}: "${key}" has {{${valuesIn(english)}}} but its Mongolian {{${valuesIn(value)}}}`,
            ]),
      ];
    }),
  ];
};

/** English entries exist only for plural forms, so each one names a key the code uses. */
const plurals = (name: string, code: Code, en: Record<string, string>) =>
  Object.entries(en).flatMap(([key, value]) => {
    const base = /^(.*)_(zero|one|two|few|many|other)$/.exec(key)?.[1];

    if (base === undefined || !code.keys.has(base))
      return [`${name}: English "${key}" is not a plural form of a key in use`];

    return valuesIn(base) === valuesIn(value)
      ? []
      : [`${name}: English "${key}" has {{${valuesIn(value)}}} but its key {{${valuesIn(base)}}}`];
  });

const ui = read(['ui/src/**/*.{ts,tsx}', 'api/src/**/*.ts']);
const site = read(['site/app/**/*.{ts,tsx}']);

const problems = [
  ...compare('ui', ui, wordsIn('ui/src/i18n/mn.json')),
  ...compare('site', site, wordsIn('site/app/i18n/mn.json')),
  ...plurals('site', site, wordsIn('site/app/i18n/en.json')),
];

if (problems.length) throw new Error(`Translations differ from the code:\n${problems.join('\n')}`);

process.stdout.write(
  `Translations match the code: ${ui.keys.size} staff and ${site.keys.size} website keys.\n`,
);
