/**
 * The Add funds guide (ReceiveFundsModal): the address box opens with the
 * "Your Sui wallet address" label, and the box's own padding is the only
 * space above it. The label's top margin used to separate it from the QR
 * above; the QR now sits in the "Sending from another device?" fold further
 * down, so a margin there would only add empty space at the top of the box.
 *
 * Static server render (testEnvironment node, no DOM). The QR component is
 * stubbed. The network is stubbed: fetch rejects, and the app's Sui network
 * is mainnet. Synthetic values only.
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ReceiveFundsModal } from '../../components/ReceiveFundsModal';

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
const LABEL = 'Your Sui wallet address';

const savedFetch = (globalThis as { fetch?: unknown }).fetch;

beforeEach(() => {
  Object.defineProperty(globalThis, 'fetch', {
    value: jest.fn(() => Promise.reject(new Error('network is stubbed in tests'))),
    configurable: true,
    writable: true,
  });
});

afterEach(() => {
  Object.defineProperty(globalThis, 'fetch', { value: savedFetch, configurable: true, writable: true });
});

function renderGuide(): string {
  return renderToStaticMarkup(
    createElement(ReceiveFundsModal, { isOpen: true, onClose: () => undefined, walletAddress: WALLET }),
  );
}

describe('ReceiveFundsModal address box spacing', () => {
  it('opens the address box with the label, with no top margin of its own', () => {
    const html = renderGuide();
    const label = html.indexOf(LABEL);
    expect(label).toBeGreaterThan(-1);
    expect(html.indexOf(LABEL, label + 1)).toBe(-1);

    // The label's own element, and the box that holds it.
    const labelOpen = html.lastIndexOf('<p', label);
    const labelTag = html.slice(labelOpen, html.indexOf('>', labelOpen) + 1);
    const boxOpen = html.lastIndexOf('<div', labelOpen);
    const boxTag = html.slice(boxOpen, html.indexOf('>', boxOpen) + 1);

    // The box pads its content; nothing sits between its opening tag and the label.
    expect(boxTag).toMatch(/class="[^"]*\bp-4\b/);
    expect(html.slice(boxOpen + boxTag.length, labelOpen)).toBe('');
    // No top margin on the label (mt-*, my-*, m-*).
    expect(labelTag).toMatch(/^<p class="/);
    expect(labelTag).not.toMatch(/\b(?:mt|my|m)-/);
  });

  it('keeps the QR in the fold below the address, not above the label', () => {
    const html = renderGuide();
    const qr = html.indexOf(`data-qr-value="${WALLET}"`);
    expect(qr).toBeGreaterThan(html.indexOf(LABEL));
  });
});
