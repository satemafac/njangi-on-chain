/**
 * WhatsApp share links open in a new tab or window, never over the app
 * (NJA-4815).
 *
 * Mom-test walk W6 (2026-12-05) saw "Share on WhatsApp" on the invite screen
 * replace the app with api.whatsapp.com. The anchor has carried
 * target="_blank" rel="noopener noreferrer" since 4a56ef65 (2026-09-23), and
 * the production bundle renders it so; the same-tab view came from the
 * browser pane the walk was driven in. These checks keep it that way: every
 * place that builds a WhatsApp link is listed here, and each of its anchors
 * opens a new tab. On a phone, wa.me then hands off to the WhatsApp app.
 *
 * Source-text assertions because jest runs `testEnvironment: 'node'` with
 * `testMatch: ['**\/__tests__\/**\/*.test.ts']`: no jsdom and `.tsx` is not
 * matched. Same technique as circle-page-own-coin-amounts.test.ts.
 */
import { readdirSync, readFileSync, statSync } from 'fs';
import path from 'path';
import { buildWhatsAppShareUrl } from '@/lib/circle-quick-start';

const SRC = path.resolve(__dirname, '../..');

/** Comments explain the rule; they must not trip it. */
const stripComments = (source: string): string =>
  source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

const read = (relative: string): string =>
  stripComments(readFileSync(path.join(SRC, relative), 'utf8'));

/** Every .ts/.tsx file under src/, tests excluded, as paths relative to src/. */
function sourceFiles(dir = SRC): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry === '__tests__' || entry === 'node_modules') continue;
      out.push(...sourceFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry) && !/\.test\.tsx?$/.test(entry)) {
      out.push(path.relative(SRC, full).split(path.sep).join('/'));
    }
  }
  return out.sort();
}

// A WhatsApp link: wa.me, api.whatsapp.com, web.whatsapp.com or the app scheme.
const WHATSAPP_URL = /wa\.me\/|api\.whatsapp\.com|web\.whatsapp\.com|whatsapp:\/\//;

/**
 * The `<a …>` opening tag that contains `marker`, or '' when there is none:
 * from the `<a` before it to the first `>` outside any `{…}` expression, so
 * an arrow function in an attribute does not end the tag early.
 */
function anchorAround(source: string, marker: string): string {
  const at = source.indexOf(marker);
  if (at < 0) return '';
  const start = source.lastIndexOf('<a', at);
  if (start < 0) return '';
  let depth = 0;
  for (let i = start; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '{') depth += 1;
    else if (ch === '}') depth -= 1;
    else if (ch === '>' && depth === 0) return i > at ? source.slice(start, i + 1) : '';
  }
  return '';
}

const opensNewTab = (anchor: string): void => {
  expect(anchor).toMatch(/\btarget="_blank"/);
  expect(anchor).toMatch(/\brel="noopener noreferrer"/);
};

describe('WhatsApp share links open in a new tab (NJA-4815)', () => {
  it('knows every place that builds a WhatsApp link', () => {
    // A new WhatsApp link fails this test until it is added here with a
    // new-tab check of its own.
    const builders = sourceFiles().filter((file) => WHATSAPP_URL.test(read(file)));
    expect(builders).toEqual(['components/marketing/PageBlocks.tsx', 'lib/circle-quick-start.ts']);

    const sharers = sourceFiles().filter((file) => /buildWhatsAppShareUrl\(/.test(read(file)));
    expect(sharers).toEqual(['lib/circle-quick-start.ts', 'pages/create-circle.tsx']);
  });

  it('the invite screen\'s "Share on WhatsApp" opens a new tab', () => {
    const anchor = anchorAround(read('pages/create-circle.tsx'), 'buildWhatsAppShareUrl(');
    expect(anchor).not.toBe('');
    opensNewTab(anchor);
  });

  it("the articles' share links, WhatsApp among them, open a new tab", () => {
    const source = read('components/marketing/PageBlocks.tsx');
    const shareLinks = source.slice(source.indexOf('export function ShareLinks'));
    expect(shareLinks).toMatch(/label: 'WhatsApp', href: `https:\/\/wa\.me\/\?text=/);
    const anchor = anchorAround(shareLinks, 'href={target.href}');
    expect(anchor).not.toBe('');
    opensNewTab(anchor);
  });

  it('the share URL is only ever an anchor href, never opened by script', () => {
    const source = read('pages/create-circle.tsx');
    const calls = source.match(/buildWhatsAppShareUrl\(/g) ?? [];
    const hrefs = source.match(/href=\{buildWhatsAppShareUrl\(/g) ?? [];
    expect(calls.length).toBeGreaterThan(0);
    expect(hrefs).toHaveLength(calls.length);
  });
});

describe('buildWhatsAppShareUrl', () => {
  it('builds a wa.me link carrying the whole message', () => {
    const message = 'Join my circle "Mom Test 1205" on Njangi On-Chain: https://njangionchain.com/circle/0xc92d/join';
    const url = buildWhatsAppShareUrl(message);
    expect(url.startsWith('https://wa.me/?text=')).toBe(true);
    expect(new URL(url).searchParams.get('text')).toBe(message);
  });
});
