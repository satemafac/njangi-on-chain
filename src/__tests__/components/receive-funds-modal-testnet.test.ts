/**
 * NJA-5389: on testnet the Add funds sheet shows no exchange picker and no
 * exchange steps, since exchanges can't send test USDC, and asks the member
 * to get test funds from the circle's organizer. The address and its copy
 * button stay.
 *
 * Static server render of the first paint. The network is stubbed: the app's
 * network is testnet and fetch rejects.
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
jest.mock('qrcode.react', () => ({ QRCodeSVG: () => null }));
jest.mock('@/lib/funds-arrival', () => ({ detectFundsArrival: () => null }));
jest.mock('@/services/network-config', () => ({
  ...jest.requireActual<Record<string, unknown>>('@/services/network-config'),
  getCurrentNetwork: () => 'testnet',
}));

// Synthetic address: 0x followed by 64 hex digits, not a real wallet.
const WALLET = `0x${'ef'.repeat(32)}`;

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

describe('ReceiveFundsModal on testnet (NJA-5389)', () => {
  it('shows no exchange picker or steps and asks the organizer for test funds', () => {
    const html = renderToStaticMarkup(
      createElement(ReceiveFundsModal, {
        isOpen: true,
        onClose: () => undefined,
        walletAddress: WALLET,
        coin: 'USDC',
      }),
    );
    expect(html).toContain('Exchanges can’t send test USDC, so ask your circle’s organizer for test funds.');
    expect(html).not.toContain('Where are your funds?');
    expect(html).not.toContain('<ol');
    expect(html).not.toContain('Coinbase');
    expect(html).not.toContain('Binance');
    expect(html).not.toContain('Send a small test amount');
    expect(html).not.toContain('Minimum withdrawals');
    expect(html).toContain('Your Sui wallet address');
    expect(html).toContain('Copy address');
  });
});
