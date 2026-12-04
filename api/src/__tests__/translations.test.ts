import { PluginManifest } from '@erxes/core-contract';
import { describe, expect, it } from 'vite-plus/test';
import { manifest } from '#/core.ts';

/** The English words the manifest shows in core: titles, labels, descriptions, groups and choices; integrations add their name and summary below. */
const textsOf = (value: unknown): string[] => {
  if (Array.isArray(value)) return value.flatMap(textsOf);

  if (!value || typeof value !== 'object') return [];

  return Object.entries(value).flatMap(([key, item]) => {
    if (key === 'translations') return [];

    if (typeof item === 'string') {
      return ['title', 'label', 'description', 'group'].includes(key) ? [item] : [];
    }

    if (key === 'options' && Array.isArray(item)) {
      return item.filter((option) => typeof option === 'string');
    }

    return textsOf(item);
  });
};

describe('translations', () => {
  it('gives core every word of the manifest in Mongolian, in a manifest core accepts', () => {
    const { translations } = PluginManifest.parse(manifest);
    const mongolian = translations?.mn ?? {};
    const integrations = manifest.integrations.flatMap(({ name, summary }) => [name, summary]);
    const texts = [...new Set([...textsOf(manifest), ...integrations])];

    expect(texts.length).toBeGreaterThan(100);
    expect(texts.filter((text) => !mongolian[text])).toEqual([]);
    expect(Object.keys(mongolian).filter((text) => !texts.includes(text))).toEqual([]);
    expect(mongolian).toMatchObject({
      Tours: 'Аялал',
      'Tour booking created': 'Аяллын захиалга үүссэн',
      'Tours staff': 'Аяллын ажилтан',
    });
  });
});
