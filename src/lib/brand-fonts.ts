import localFont from 'next/font/local';

/**
 * The two Njangi typefaces, for the public site and the signed-in app alike.
 *
 * - Ojuju (display): drawn by Chisaokwu Joboson after African masks, with the
 *   weight on the horizontals. Titles and money amounts only.
 * - Hanken Grotesk (text): everything else.
 *
 * Bundled (src/fonts, SIL OFL 1.1, from @fontsource-variable) so a build never
 * downloads a font; see src/lib/fonts.ts. Only the Latin files are preloaded.
 * The Latin Extended files load when a page needs one of their letters;
 * Amharic, Arabic and Farsi use the device's own font.
 *
 * _app.tsx publishes them as the CSS variables --font-display and --font-text.
 */
const ojuju = localFont({
  src: '../fonts/ojuju/ojuju-latin-wght-normal.woff2',
  weight: '200 800',
  display: 'swap',
});
const ojujuExt = localFont({
  src: '../fonts/ojuju/ojuju-latin-ext-wght-normal.woff2',
  weight: '200 800',
  display: 'swap',
  preload: false,
  adjustFontFallback: false,
  declarations: [
    {
      prop: 'unicode-range',
      value:
        'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF',
    },
  ],
});
const hanken = localFont({
  src: '../fonts/hanken-grotesk/hanken-grotesk-latin-wght-normal.woff2',
  weight: '100 900',
  display: 'swap',
});
const hankenExt = localFont({
  src: '../fonts/hanken-grotesk/hanken-grotesk-latin-ext-wght-normal.woff2',
  weight: '100 900',
  display: 'swap',
  preload: false,
  adjustFontFallback: false,
  declarations: [
    {
      prop: 'unicode-range',
      value:
        'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF',
    },
  ],
});

const SYSTEM = "system-ui, -apple-system, 'Segoe UI', Roboto, 'Noto Sans Arabic', 'Noto Sans Ethiopic', sans-serif";

export const displayFontStack = `${ojuju.style.fontFamily}, ${ojujuExt.style.fontFamily}, ${SYSTEM}`;
export const textFontStack = `${hanken.style.fontFamily}, ${hankenExt.style.fontFamily}, ${SYSTEM}`;
