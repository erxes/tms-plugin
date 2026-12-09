import { PluginManifest } from '@erxes/core-contract';
import { describe, expect, it } from 'vite-plus/test';
import { manifest } from '#/core.ts';
import { SENTENCES_MN } from '#/sentences.ts';

/**
 * The English words the manifest shows in core: titles, labels, descriptions, groups, event records
 * and choices; integrations add their name and summary below.
 */
const textsOf = (value: unknown): string[] => {
  if (Array.isArray(value)) return value.flatMap(textsOf);

  if (!value || typeof value !== 'object') return [];

  return Object.entries(value).flatMap(([key, item]) => {
    if (key === 'translations') return [];

    if (typeof item === 'string') {
      return ['title', 'label', 'description', 'group', 'record'].includes(key) ? [item] : [];
    }

    if (key === 'options' && Array.isArray(item)) {
      return item.filter((option) => typeof option === 'string');
    }

    return textsOf(item);
  });
};

/** A sentence's slot names, in order of name. */
const slots = (text: string) =>
  [...text.matchAll(/\{\{(\w+)\}\}/g)]
    .map(([, name]) => name ?? '')
    .toSorted((a, b) => a.localeCompare(b))
    .join(',');

describe('translations', () => {
  it('gives core every word of the manifest in Mongolian, in a manifest core accepts', () => {
    const { translations } = PluginManifest.parse(manifest);
    const mongolian = translations?.mn ?? {};
    const integrations = manifest.integrations.flatMap(({ name, summary }) => [name, summary]);
    const texts = [...new Set([...textsOf(manifest), ...integrations])];

    expect(texts.length).toBeGreaterThan(100);
    expect(texts.filter((text) => !mongolian[text])).toEqual([]);
    // Besides the manifest's words: the activity sentences, which core reads summaries back with.
    expect(
      Object.keys(mongolian).filter((text) => !texts.includes(text) && !(text in SENTENCES_MN)),
    ).toEqual([]);
    expect(mongolian).toMatchObject({
      Tours: 'Аялал',
      'Tour booking created': 'Аяллын захиалга үүссэн',
      'Tours staff': 'Аяллын ажилтан',
    });
  });

  it('keeps every slot of an activity sentence in its Mongolian', () => {
    expect(
      Object.entries(SENTENCES_MN).filter(
        ([english, mongolian]) => slots(english) !== slots(mongolian),
      ),
    ).toEqual([]);
  });
});
