/**
 * NJA-5391: in the Add funds guide (ReceiveFundsModal), after Copy the full
 * address shows in groups of four ("0x01 2345 6789 …") so it can be checked
 * against what the exchange shows, and the QR code sits under a
 * "Sending from another device?" disclosure that starts closed and encodes
 * the same address. The copied value stays the exact address, no spaces.
 *
 * Today (main 89e173c): after Copy the full address shows as one unbroken
 * string (the line under the Copy button, src/components/ReceiveFundsModal.tsx
 * :572-579), and the QR renders in the open at the top of the block (:550-552)
 * with no disclosure anywhere in the file.
 *
 * Static server render (testEnvironment node, no DOM): effects do not run and
 * nothing can be clicked, so the copy state is set from the test. The guide's
 * copy state is its one useState whose initial value is 'idle' (:345); the
 * react mock below answers that hook with the state under test and leaves
 * every other hook to React. The disclosure is read as the native
 * <details>/<summary> element (the repo's disclosure idiom,
 * src/pages/create-circle.tsx): a closed one keeps its content in the markup,
 * so the QR value inside it is what shows when it is opened. The QR component
 * is stubbed to an element that carries its value. Groups of four may be
 * separated by spaces or by element boundaries: both read as a boundary here.
 * The copied value is checked at the source: the only copyToClipboard call
 * passes walletAddress through untouched.
 *
 * The network is stubbed: fetch rejects, and the app's Sui network is mainnet.
 * Synthetic values only.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ReceiveFundsModal, type ReceiveFundsModalProps } from '../../components/ReceiveFundsModal';

type CopyState = 'idle' | 'copied' | 'failed';
/** What the guide's copy-state hook answers in the render under test. */
let mockCopyState: CopyState = 'idle';

jest.mock('react', () => {
  const actual = jest.requireActual<typeof import('react')>('react');
  return {
    ...actual,
    // The guide's copy state is its one useState('idle'); every other hook is React's own.
    useState: (initial: unknown) =>
      initial === 'idle' ? [mockCopyState, () => undefined] : actual.useState(initial),
  };
});
jest.mock('react-hot-toast', () => ({ toast: { error: jest.fn(), success: jest.fn() } }));
// The shared Sheet draws through a portal, which a static server render
// leaves out: show its title, description and content in place.
jest.mock('@/components/njangi/Sheet', () => {
  const { createElement: h } = jest.requireActual<typeof import('react')>('react');
  type Node = import('react').ReactNode;
  type SheetProps = { open: boolean; title?: Node; description?: Node; children?: Node; footer?: Node };
  return {
    Sheet: ({ open, title, description, children, footer }: SheetProps) =>
      open ? h('div', { role: 'dialog' }, h('h2', null, title), description ? h('p', null, description) : null, children, footer) : null,
  };
});
// The QR, as an element carrying the value it would encode.
jest.mock('qrcode.react', () => {
  const { createElement: h } = jest.requireActual<typeof import('react')>('react');
  return { QRCodeSVG: ({ value }: { value: string }) => h('svg', { 'data-qr-value': value }) };
});
jest.mock('@/services/network-config', () => ({
  ...jest.requireActual<Record<string, unknown>>('@/services/network-config'),
  getCurrentNetwork: () => 'mainnet',
}));

// Synthetic address: 0x followed by 64 hex digits, not a real wallet.
const WALLET = `0x${'0123456789abcdef'.repeat(4)}`;
// The same characters in groups of four from the first one: "0x01 2345 6789 abcd …".
const GROUPED = (WALLET.match(/.{1,4}/g) as string[]).join(' ');
const SUMMARY = 'Sending from another device?';
const QR_MARK = `data-qr-value="${WALLET}"`;

const source = readFileSync(join(process.cwd(), 'src/components/ReceiveFundsModal.tsx'), 'utf8');

const savedFetch = (globalThis as { fetch?: unknown }).fetch;

beforeEach(() => {
  mockCopyState = 'idle';
  Object.defineProperty(globalThis, 'fetch', {
    value: jest.fn(() => Promise.reject(new Error('network is stubbed in tests'))),
    configurable: true,
    writable: true,
  });
});

afterEach(() => {
  Object.defineProperty(globalThis, 'fetch', { value: savedFetch, configurable: true, writable: true });
});

function renderGuide(extra: Partial<ReceiveFundsModalProps> = {}): string {
  return renderToStaticMarkup(
    createElement(ReceiveFundsModal, { isOpen: true, onClose: () => undefined, walletAddress: WALLET, ...extra }),
  );
}

/** The markup's text, with every tag and non-breaking space as one space. */
function visibleText(html: string): string {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;|&#160;|&#xa0;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The <details> element whose <summary> says SUMMARY: its opening tag and its content. */
function disclosure(html: string): { tag: string; body: string } {
  const label = html.indexOf(SUMMARY);
  expect(label).toBeGreaterThan(-1);
  const start = html.lastIndexOf('<details', label);
  expect(start).toBeGreaterThan(-1);
  const end = html.indexOf('</details>', label);
  expect(end).toBeGreaterThan(-1);
  const tagEnd = html.indexOf('>', start);
  const body = html.slice(tagEnd + 1, end);
  const summaryOpen = body.indexOf('<summary');
  const summaryClose = body.indexOf('</summary>');
  expect(summaryOpen).toBeGreaterThan(-1);
  expect(body.indexOf(SUMMARY)).toBeGreaterThan(summaryOpen);
  expect(body.indexOf(SUMMARY)).toBeLessThan(summaryClose);
  return { tag: html.slice(start, tagEnd + 1), body };
}

describe('ReceiveFundsModal after Copy (NJA-5391)', () => {
  it('copies the exact address: the only copy call passes walletAddress through untouched', () => {
    expect(source.match(/copyToClipboard\([^)]*\)/g)).toEqual(['copyToClipboard(walletAddress)']);
  });

  it('shows the full address in groups of four once copied, and while the copy failed', () => {
    // The expected value is the whole address, grouped from its first character.
    expect(GROUPED.startsWith('0x01 2345 6789 abcd')).toBe(true);
    expect(GROUPED.replace(/ /g, '')).toBe(WALLET);

    for (const state of ['copied', 'failed'] as const) {
      mockCopyState = state;
      const text = visibleText(renderGuide());
      expect(text).toContain(GROUPED);
    }
  });
});

describe('ReceiveFundsModal QR disclosure (NJA-5391)', () => {
  it('keeps the QR under a "Sending from another device?" disclosure that starts closed and encodes the same address', () => {
    for (const state of ['idle', 'copied'] as const) {
      mockCopyState = state;
      const html = renderGuide();
      const { tag, body } = disclosure(html);
      // Closed by default: no open attribute on the details element.
      expect(tag).not.toMatch(/\sopen(?:[\s=>]|$)/);
      // The same QR value, inside the disclosure and nowhere else.
      expect(body).toContain(QR_MARK);
      expect(html.split(QR_MARK)).toHaveLength(2);
    }
  });
});
