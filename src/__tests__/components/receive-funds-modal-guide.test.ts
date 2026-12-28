/**
 * NJA-5389: the Add funds guide (ReceiveFundsModal) opens on Coinbase for an
 * unknown or US country, offers no Bybit, and with coin="USDC" names USDC
 * only. Today it opens on Binance for everyone, lists Bybit, and names both
 * coins whatever the circle settles in.
 *
 * Static server render (testEnvironment node, no DOM): effects do not run,
 * so this covers the first paint only. Every import is static so react and
 * react-dom/server share one React copy (a resetModules + dynamic import
 * pair renders with two copies and every hook throws). The network is
 * stubbed: fetch rejects, so the country is unknown, never a default.
 * The app's Sui network is stubbed too (getCurrentNetwork): mainnet, where
 * the exchange guide shows, unless a test sets testnet, where it does not.
 * Left to the test environment's configuration, it read testnet and hid
 * the guide these assertions read.
 */
import { createElement, type ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  ReceiveFundsModal,
  createExchangeGuideSelection,
  defaultExchangeForCountry,
  readGuideCountry,
  type ExchangeId,
  type ReceiveFundsModalProps,
} from '../../components/ReceiveFundsModal';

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

// The app's Sui network, read through a closure so each test can set it.
let mockSuiNetwork: 'mainnet' | 'testnet' = 'mainnet';
jest.mock('@/services/network-config', () => ({ getCurrentNetwork: () => mockSuiNetwork }));

// The coin prop is new in NJA-5389; the cast lets this file compile on the
// commit that does not have it yet (the prop is then ignored and the
// wording assertion fails).
type GuideProps = ReceiveFundsModalProps & { coin?: 'USDC' | 'SUI' };
const Modal = ReceiveFundsModal as unknown as ComponentType<GuideProps>;

// Synthetic address: 0x followed by 64 hex digits, not a real wallet.
const WALLET = `0x${'ab'.repeat(32)}`;

const savedFetch = (globalThis as { fetch?: unknown }).fetch;

beforeEach(() => {
  Object.defineProperty(globalThis, 'fetch', {
    value: jest.fn(() => Promise.reject(new Error('network is stubbed in tests'))),
    configurable: true,
    writable: true,
  });
});

beforeEach(() => {
  mockSuiNetwork = 'mainnet';
});

afterEach(() => {
  Object.defineProperty(globalThis, 'fetch', { value: savedFetch, configurable: true, writable: true });
});

function renderGuide(extra: Partial<GuideProps> = {}): string {
  return renderToStaticMarkup(
    createElement(Modal, { isOpen: true, onClose: () => undefined, walletAddress: WALLET, ...extra }),
  );
}

describe('ReceiveFundsModal exchange guide (NJA-5389)', () => {
  it('opens on Coinbase, with its debit-card line, when the country is unknown', () => {
    const html = renderGuide();
    expect(html).toContain('Buy USDC with a debit card first');
    expect(html).not.toContain('Open Binance');
  });

  it('does not offer Bybit', () => {
    const html = renderGuide();
    expect(html).not.toContain('Bybit');
  });

  it('names only the circle coin when coin="USDC"', () => {
    const html = renderGuide({ coin: 'USDC' });
    expect(html).toContain('Send only USDC, on the Sui network');
    expect(html).not.toContain('USDC or SUI');
  });
});

describe('ReceiveFundsModal on testnet (NJA-5389)', () => {
  it('shows no exchange picker or steps, and asks the organizer for test funds', () => {
    mockSuiNetwork = 'testnet';
    const html = renderGuide();
    expect(html).toContain('send test USDC');
    expect(html).toContain('organizer for test funds');
    expect(html).not.toContain('Where are your funds?');
    expect(html).not.toContain('Buy USDC with a debit card first');
    expect(html).not.toContain('Open Binance');
    expect(html).toContain('Copy address');
  });
});

describe('defaultExchangeForCountry (NJA-5389)', () => {
  it('opens on Coinbase for the US or an unknown country, and on Binance elsewhere', () => {
    expect(defaultExchangeForCountry('US')).toBe('coinbase');
    expect(defaultExchangeForCountry('us')).toBe('coinbase');
    expect(defaultExchangeForCountry(null)).toBe('coinbase');
    expect(defaultExchangeForCountry('ZZ')).toBe('coinbase');
    expect(defaultExchangeForCountry('not a country')).toBe('coinbase');
    expect(defaultExchangeForCountry('CM')).toBe('binance');
    expect(defaultExchangeForCountry('FR')).toBe('binance');
  });
});

function stubGeoAnswer(body: unknown): void {
  Object.defineProperty(globalThis, 'fetch', {
    value: jest.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve(body) })),
    configurable: true,
    writable: true,
  });
}

describe('readGuideCountry (NJA-5389)', () => {
  it('is unknown when the geo read fails', async () => {
    await expect(readGuideCountry()).resolves.toBeNull();
  });

  it('is unknown when the geo answer carries a malformed country', async () => {
    stubGeoAnswer({ country: 'Narnia' });
    await expect(readGuideCountry()).resolves.toBeNull();
  });

  it('reads the country the geo endpoint detected', async () => {
    stubGeoAnswer({ country: 'cm' });
    await expect(readGuideCountry()).resolves.toBe('CM');
  });
});

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function trackGuide() {
  const shown: ExchangeId[] = [];
  const guide = createExchangeGuideSelection((id) => {
    shown.push(id);
  });
  return { shown, guide };
}

describe('createExchangeGuideSelection (NJA-5389)', () => {
  it('opens on Coinbase, then moves to the read country default', async () => {
    const { shown, guide } = trackGuide();
    guide.open(() => Promise.resolve('CM'));
    await flush();
    expect(shown).toEqual(['coinbase', 'binance']);
  });

  it('stays on Coinbase for a US read', async () => {
    const { shown, guide } = trackGuide();
    guide.open(() => Promise.resolve('US'));
    await flush();
    expect(shown).toEqual(['coinbase', 'coinbase']);
  });

  it('treats a failed or throwing read as unknown, whatever an earlier opening showed', async () => {
    const { shown, guide } = trackGuide();
    guide.open(() => Promise.resolve('FR'));
    await flush();
    guide.open(() => Promise.reject(new Error('geo read failed')));
    await flush();
    guide.open(() => {
      throw new Error('geo read threw');
    });
    await flush();
    expect(shown).toEqual(['coinbase', 'binance', 'coinbase', 'coinbase', 'coinbase', 'coinbase']);
  });

  it('keeps the member pick over a later read and drops a read after close', async () => {
    const { shown, guide } = trackGuide();
    guide.open(() => Promise.resolve('CM'));
    guide.pick('okx');
    await flush();
    const close = guide.open(() => Promise.resolve('CM'));
    close();
    await flush();
    expect(shown).toEqual(['coinbase', 'okx', 'coinbase']);
  });
});
