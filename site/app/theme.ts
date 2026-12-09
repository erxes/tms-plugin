import type { PublicSite } from './context.ts';

// The company's two colours as the site's tokens. Buttons fill with them and take white or near-
// black text, whichever reads better; a mid-tone colour neither reads on (under WCAG AA's 4.5:1)
// fills a shade darker or lighter, just enough. Text and links in a colour get a shade of it that
// reads on the page in the light and in the dark theme (5:1, above WCAG AA).

type Rgb = [number, number, number];

const channel = (hex: string, at: number) => Number.parseInt(hex.slice(at, at + 2), 16);

const rgbOf = (hex: string): Rgb => [channel(hex, 1), channel(hex, 3), channel(hex, 5)];

const hexOf = (rgb: Rgb) =>
  `#${rgb.map((value) => Math.round(value).toString(16).padStart(2, '0')).join('')}`;

const linear = (value: number) => {
  const share = value / 255;

  return share <= 0.039_28 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
};

const luminance = ([red, green, blue]: Rgb) =>
  0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);

const contrast = (a: Rgb, b: Rgb) => {
  const [light, dark] = [luminance(a), luminance(b)].toSorted((x, y) => y - x);

  return ((light ?? 0) + 0.05) / ((dark ?? 0) + 0.05);
};

const WHITE: Rgb = [255, 255, 255];
const INK: Rgb = [17, 24, 39];

/** The page's background in each theme, as app.css has it. */
const LIGHT_PAGE: Rgb = [255, 255, 255];
const DARK_PAGE: Rgb = [15, 17, 21];

const toward = (from: number, to: number, share: number) => from + (to - from) * share;

/**
 * The contrast coloured text keeps with the page: above WCAG AA's 4.5:1, so it still reads on the
 * page's faint tints of the same colour (badges, highlighted links).
 */
const READABLE = 5;

const mix = (from: Rgb, to: Rgb, share: number): Rgb => [
  toward(from[0], to[0], share),
  toward(from[1], to[1], share),
  toward(from[2], to[2], share),
];

/** White or near black, whichever reads better on `background`. */
const textOn = (background: Rgb) =>
  contrast(background, WHITE) >= contrast(background, INK) ? WHITE : INK;

/** The colour, darkened or lightened just enough to read as text on `page`. */
const readableOn = (colour: Rgb, page: Rgb) => {
  const end = luminance(page) > 0.5 ? INK : WHITE;

  for (let step = 0; step <= 20; step += 1) {
    const shade = mix(colour, end, step / 20);

    if (contrast(shade, page) >= READABLE) return shade;
  }

  return end;
};

/** WCAG AA for a button's label on its fill. */
const LABEL = 4.5;

/**
 * The colour a button fills with: the company's own when white or near black reads on it,
 * otherwise the nearest shade toward black or white that one of them reads on.
 */
const fillOf = (colour: Rgb) => {
  for (let step = 0; step <= 20; step += 1) {
    for (const end of [INK, WHITE]) {
      const shade = mix(colour, end, step / 20);

      if (contrast(shade, textOn(shade)) >= LABEL) return shade;
    }
  }

  return INK;
};

const HEX = /^#[0-9a-f]{6}$/i;

/** The colours a website has until its company picks its own, as TMS starts it. */
const DEFAULT_COLOURS = { primary: '#1d4ed8', accent: '#0f766e' };

/**
 * The site's colours as CSS variables, for the light theme, the dark one, and the visitor's own
 * setting. TMS checks each colour as `#rrggbb`, and so does this: nothing else reaches the
 * stylesheet.
 */
export const brandCss = ({ colours: given }: Pick<PublicSite, 'colours'>) => {
  const colours = {
    primary: HEX.test(given.primary) ? given.primary : DEFAULT_COLOURS.primary,
    accent: HEX.test(given.accent) ? given.accent : DEFAULT_COLOURS.accent,
  };

  const brand = rgbOf(colours.primary);
  const accent = rgbOf(colours.accent);
  const brandFill = fillOf(brand);
  const accentFill = fillOf(accent);
  const dark = `--brand-ink:${hexOf(readableOn(brand, DARK_PAGE))};--accent-ink:${hexOf(readableOn(accent, DARK_PAGE))}`;

  return [
    `:root{--brand:${hexOf(brandFill)};--brand-fg:${hexOf(textOn(brandFill))};--accent:${hexOf(accentFill)};--accent-fg:${hexOf(textOn(accentFill))};--brand-ink:${hexOf(readableOn(brand, LIGHT_PAGE))};--accent-ink:${hexOf(readableOn(accent, LIGHT_PAGE))}}`,
    `:root[data-theme=dark]{${dark}}`,
    `@media (prefers-color-scheme:dark){:root:not([data-theme=light]){${dark}}}`,
  ].join('\n');
};
