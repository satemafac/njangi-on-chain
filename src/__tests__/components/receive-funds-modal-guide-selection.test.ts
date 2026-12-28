/**
 * NJA-5389: which exchange the Add funds guide (ReceiveFundsModal) opens on,
 * across openings, and what each guide says.
 *
 * The component's opening effect calls only guide.open() and its picker only
 * guide.pick() (createExchangeGuideSelection), so the selection tests run the
 * code those take, with no DOM: open on an unknown country (Coinbase), apply
 * the read country unless the member picked during this opening, and never
 * let a failed or malformed read keep an earlier opening's exchange. The
 * render tests are a static server render of the first paint.
 *
 * The network is stubbed: fetch rejects unless a test stubs an answer, and
 * the app's network is mainnet.
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  ReceiveFundsModal,
  createExchangeGuideSelection,
  defaultExchangeForCountry,
  guidanceFor,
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
jest.mock('@/services/network-config', () => ({
  ...jest.requireActual<Record<string, unknown>>('@/services/network-config'),
  getCurrentNetwork: () => 'mainnet',
}));

// Synthetic address: 0x followed by 64 hex digits, not a real wallet.
const WALLET = `0x${'cd'.repeat(32)}`;

const savedFetch = (globalThis as { fetch?: unknown }).fetch;

function stubFetch(impl: () => Promise<unknown>): void {
  Object.defineProperty(globalThis, 'fetch', { value: jest.fn(impl), configurable: true, writable: true });
}

/** The geo endpoint answering 200 with this JSON body. */
function geoAnswer(body: unknown): () => Promise<unknown> {
  return () => Promise.resolve({ ok: true, json: () => Promise.resolve(body) });
}

beforeEach(() => {
  stubFetch(() => Promise.reject(new Error('network is stubbed in tests')));
});

afterEach(() => {
  Object.defineProperty(globalThis, 'fetch', { value: savedFetch, configurable: true, writable: true });
});

/** Lets every settled read run its handlers. */
function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** The component's exchange state, changed only through the selection. */
function selection(isMounted: () => boolean = () => true) {
  const state: { exchange: ExchangeId } = { exchange: defaultExchangeForCountry(null) };
  const guide = createExchangeGuideSelection((id) => {
    state.exchange = id;
  }, isMounted);
  return { state, guide };
}

function renderGuide(extra: Partial<ReceiveFundsModalProps> = {}): string {
  return renderToStaticMarkup(
    createElement(ReceiveFundsModal, { isOpen: true, onClose: () => undefined, walletAddress: WALLET, ...extra }),
  );
}

describe('defaultExchangeForCountry', () => {
  it('opens on Coinbase in the US', () => {
    expect(defaultExchangeForCountry('US')).toBe('coinbase');
    expect(defaultExchangeForCountry(' us ')).toBe('coinbase');
  });

  it('opens on Coinbase for an unknown country: unread, malformed or the ZZ override', () => {
    for (const country of [null, undefined, '', 'France', 'U5', 'ZZ']) {
      expect(defaultExchangeForCountry(country)).toBe('coinbase');
    }
  });

  it('opens on Binance everywhere else', () => {
    for (const country of ['CM', 'FR', 'ng']) {
      expect(defaultExchangeForCountry(country)).toBe('binance');
    }
  });
});

describe('readGuideCountry', () => {
  it('reads the country the geo endpoint detected', async () => {
    stubFetch(geoAnswer({ country: 'cm', source: 'header' }));
    await expect(readGuideCountry()).resolves.toBe('CM');
  });

  it('is unknown, never a guessed country, when the geo read fails or is malformed', async () => {
    await expect(readGuideCountry()).resolves.toBeNull();
    stubFetch(() => Promise.resolve({ ok: false, json: () => Promise.resolve({ country: 'US' }) }));
    await expect(readGuideCountry()).resolves.toBeNull();
    stubFetch(() => Promise.resolve({ ok: true, json: () => Promise.reject(new Error('truncated body')) }));
    await expect(readGuideCountry()).resolves.toBeNull();
    stubFetch(geoAnswer({ country: 'Cameroon', source: 'header' }));
    await expect(readGuideCountry()).resolves.toBeNull();
    stubFetch(geoAnswer({ source: 'unknown' }));
    await expect(readGuideCountry()).resolves.toBeNull();
  });
});

describe('exchange guide selection across openings', () => {
  it('opens on Coinbase, then moves to the read country’s default', async () => {
    const { state, guide } = selection();
    const read = deferred<string | null>();
    const close = guide.open(() => read.promise);
    expect(state.exchange).toBe('coinbase');
    read.resolve('FR');
    await flush();
    expect(state.exchange).toBe('binance');
    close();
  });

  it('reopens on Coinbase when the geo read fails after Binance was picked', async () => {
    const { state, guide } = selection();
    let close = guide.open(() => Promise.resolve(null));
    await flush();
    guide.pick('binance');
    expect(state.exchange).toBe('binance');
    close();

    close = guide.open(() => Promise.reject(new Error('geo read failed')));
    expect(state.exchange).toBe('coinbase');
    await flush();
    expect(state.exchange).toBe('coinbase');
    close();
  });

  it('reopens on Coinbase when the geo answer is malformed or the request fails after OKX was picked', async () => {
    const { state, guide } = selection();
    let close = guide.open(() => Promise.resolve('FR'));
    await flush();
    guide.pick('okx');
    close();

    // The component's own read: no stored override under node, then the geo endpoint.
    stubFetch(geoAnswer({ country: 'not-a-country', source: 'header' }));
    close = guide.open();
    await flush();
    expect(state.exchange).toBe('coinbase');
    guide.pick('okx');
    close();

    stubFetch(() => Promise.reject(new Error('offline')));
    close = guide.open();
    await flush();
    expect(state.exchange).toBe('coinbase');
    close();
  });

  it('keeps a pick made during this opening when the read settles later', async () => {
    const { state, guide } = selection();
    const read = deferred<string | null>();
    let close = guide.open(() => read.promise);
    guide.pick('okx');
    read.resolve('US');
    await flush();
    expect(state.exchange).toBe('okx');
    close();

    const failing = deferred<string | null>();
    close = guide.open(() => failing.promise);
    guide.pick('kucoin');
    failing.reject(new Error('geo read failed'));
    await flush();
    expect(state.exchange).toBe('kucoin');
    close();
  });

  it('applies no read that settles after the opening ended or the modal unmounted', async () => {
    const { state, guide } = selection();
    const late = deferred<string | null>();
    const close = guide.open(() => late.promise);
    close();
    late.resolve('FR');
    await flush();
    expect(state.exchange).toBe('coinbase');

    let mounted = true;
    const unmounting = selection(() => mounted);
    const afterUnmount = deferred<string | null>();
    unmounting.guide.open(() => afterUnmount.promise);
    mounted = false;
    afterUnmount.resolve('FR');
    await flush();
    expect(unmounting.state.exchange).toBe('coinbase');
  });

  it('treats a read that throws as an unknown country', async () => {
    const { state, guide } = selection();
    let close = guide.open(() => Promise.resolve('NG'));
    await flush();
    expect(state.exchange).toBe('binance');
    close();

    close = guide.open(() => {
      throw new Error('storage blocked');
    });
    expect(state.exchange).toBe('coinbase');
    await flush();
    expect(state.exchange).toBe('coinbase');
    close();
  });
});

describe('exchange guide copy', () => {
  it('gives Coinbase the small-test tip and every other exchange the minimum line', () => {
    expect(guidanceFor('coinbase')).toContain('Send a small test amount');
    for (const id of ['binance', 'okx', 'kucoin', 'other'] as const) {
      expect(guidanceFor(id)).toContain('Minimum withdrawals run about 1 to 3 USDC plus a network fee.');
      expect(guidanceFor(id)).not.toContain('small test amount');
    }
  });

  it('opens on the Coinbase guide with its debit-card and New York lines', () => {
    const html = renderGuide();
    expect(html).toContain('Buy USDC with a debit card first; bank deposits are held before you can send.');
    expect(html).toContain('Coinbase can’t buy or send USDC on the Sui network in New York.');
    expect(html).toContain('For the network, choose Sui (some apps show SUI).');
    expect(html).toContain('Send a small test amount');
    expect(html).not.toContain('Minimum withdrawals run about');
  });

  it('offers Binance, Coinbase, OKX, KuCoin and other exchanges, not Bybit', () => {
    const html = renderGuide();
    for (const label of ['Binance', 'Coinbase', 'OKX', 'KuCoin', 'Other exchange']) {
      expect(html).toContain(`>${label}</button>`);
    }
    expect(html).not.toContain('Bybit');
  });

  it('names both coins without a coin, and warns about look-alike networks either way', () => {
    const lookalike =
      'The Aptos, Starknet and NEAR networks also accept this address format, and money sent on them is lost.';
    const plain = renderGuide();
    expect(plain).toContain('Transfer USDC or SUI from your exchange to this wallet');
    expect(plain).toContain('Send only USDC or SUI, over the Sui network.');
    expect(plain).toContain(lookalike);

    const sui = renderGuide({ coin: 'SUI' });
    expect(sui).toContain('Transfer SUI from your exchange to this wallet');
    expect(sui).toContain('Send only SUI, on the Sui network.');
    expect(sui).not.toContain('USDC or SUI');
    expect(sui).toContain(lookalike);
  });
});
