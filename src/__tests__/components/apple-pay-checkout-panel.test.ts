/**
 * "Buy USDC with Apple Pay" in Add funds (src/components/ApplePayCheckout.tsx).
 *
 * Pinned here:
 * - Add funds asks the server whether to offer it (readApplePayOffer): with
 *   the Coinbase flag off or on testnet nothing is fetched; a failed or
 *   thrown geo read offers nothing; the stored country override never turns
 *   it on. The first paint never shows it.
 * - The amount screen says Coinbase handles the purchase and Njangi adds no
 *   fee, says what we send Coinbase ABOVE the amount field (prices are asked
 *   for as the member types), puts Coinbase's agreements line with its three
 *   documents just before Continue, and keeps Continue off until there is a
 *   price.
 * - The checkout frame: Coinbase's link only, allow="payment", no referrer,
 *   a sandbox without top navigation, and a listener that reads only that
 *   frame's events. The frame is gone once the payment went through.
 * - Each event from that frame, and nothing else, is reported as activity:
 *   the idle sign-out cannot see taps inside Coinbase's frame
 *   (src/__tests__/hooks/use-idle-timer.test.ts has the timer's side).
 *
 * The panel's event rules are tested in src/lib/__tests__/apple-pay-checkout.test.ts.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ApplePayCheckout } from '../../components/ApplePayCheckout';
import { ReceiveFundsModal, readApplePayOffer } from '../../components/ReceiveFundsModal';
import { CHECKOUT_COPY, COINBASE_AGREEMENTS, PRIVACY_POLICY_PATH } from '../../lib/apple-pay-checkout';
import type { RampGeoResponse } from '../../lib/ramp-geo';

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
jest.mock('@/lib/funds-arrival', () => ({
  ...jest.requireActual<Record<string, unknown>>('@/lib/funds-arrival'),
  detectFundsArrival: () => null,
}));

// Synthetic address: 0x followed by 64 hex digits, not a real wallet.
const WALLET = `0x${'cd'.repeat(32)}`;
const SOURCE = readFileSync(join(process.cwd(), 'src/components/ApplePayCheckout.tsx'), 'utf8');
const MODAL_SOURCE = readFileSync(join(process.cwd(), 'src/components/ReceiveFundsModal.tsx'), 'utf8');

const US_WITH_COINBASE: RampGeoResponse = {
  country: 'US',
  source: 'header',
  providers: { coinbase: true, moonpay: false, transak: false },
};

const ENV_KEYS = ['NEXT_PUBLIC_SUI_NETWORK', 'NEXT_PUBLIC_COINBASE_ONRAMP_ENABLED'] as const;
const saved: Record<string, string | undefined> = {};
const savedFetch = (globalThis as { fetch?: unknown }).fetch;

beforeEach(() => {
  for (const key of ENV_KEYS) saved[key] = process.env[key];
  process.env.NEXT_PUBLIC_SUI_NETWORK = 'mainnet';
  process.env.NEXT_PUBLIC_COINBASE_ONRAMP_ENABLED = 'true';
  Object.defineProperty(globalThis, 'fetch', {
    value: jest.fn(() => Promise.reject(new Error('network is stubbed in tests'))),
    configurable: true,
    writable: true,
  });
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
  Object.defineProperty(globalThis, 'fetch', { value: savedFetch, configurable: true, writable: true });
});

describe('readApplePayOffer', () => {
  it('offers it to a visitor the server placed in the US, on mainnet, with the flag on', async () => {
    const readGeo = jest.fn(async () => US_WITH_COINBASE);
    await expect(readApplePayOffer(readGeo)).resolves.toBe(true);
    expect(readGeo).toHaveBeenCalledTimes(1);
  });

  it('fetches nothing with the Coinbase flag off', async () => {
    process.env.NEXT_PUBLIC_COINBASE_ONRAMP_ENABLED = 'false';
    const readGeo = jest.fn(async () => US_WITH_COINBASE);
    await expect(readApplePayOffer(readGeo)).resolves.toBe(false);
    expect(readGeo).not.toHaveBeenCalled();
  });

  it('fetches nothing on testnet', async () => {
    process.env.NEXT_PUBLIC_SUI_NETWORK = 'testnet';
    const readGeo = jest.fn(async () => US_WITH_COINBASE);
    await expect(readApplePayOffer(readGeo)).resolves.toBe(false);
    expect(readGeo).not.toHaveBeenCalled();
  });

  it('offers nothing when the country was not read', async () => {
    await expect(readApplePayOffer(async () => null)).resolves.toBe(false);
    await expect(
      readApplePayOffer(async () => {
        throw new Error('down');
      }),
    ).resolves.toBe(false);
  });

  it('offers nothing outside the US', async () => {
    await expect(readApplePayOffer(async () => ({ ...US_WITH_COINBASE, country: 'GB' }))).resolves.toBe(false);
  });

  it("reads the server's country, never the member's stored override", () => {
    const body = MODAL_SOURCE.slice(MODAL_SOURCE.indexOf('export async function readApplePayOffer'));
    const fn = body.slice(0, body.indexOf('\n}\n'));
    expect(fn).toContain('readGeo: typeof fetchRampGeo = fetchRampGeo');
    expect(fn).not.toMatch(/getStoredCountryOverride|readGuideCountry/);
  });
});

describe('Add funds', () => {
  it('never shows the checkout on the first paint, before the server answered', () => {
    const html = renderToStaticMarkup(
      createElement(ReceiveFundsModal, { isOpen: true, onClose: () => undefined, walletAddress: WALLET, coin: 'USDC' }),
    );
    expect(html).not.toContain(CHECKOUT_COPY.heading);
    expect(html).toContain('Your Sui wallet address');
  });

  it('renders the checkout only once offered, and never on testnet', () => {
    expect(MODAL_SOURCE).toMatch(/\{applePay && \(\s*<div className="mt-4">\s*<ApplePayCheckout walletAddress=\{walletAddress\} \/>/);
    const testnetBranch = MODAL_SOURCE.indexOf('{onTestnet ? (');
    expect(testnetBranch).toBeGreaterThan(-1);
    expect(MODAL_SOURCE.indexOf('<ApplePayCheckout')).toBeGreaterThan(testnetBranch);
    expect(MODAL_SOURCE).toMatch(/if \(!isOpen \|\| onTestnet\) return;\s*let current = true;\s*setApplePay\(false\);/);
  });
});

describe('the amount screen', () => {
  const html = renderToStaticMarkup(createElement(ApplePayCheckout, { walletAddress: WALLET }));

  // renderToStaticMarkup escapes apostrophes.
  const text = (copy: string) => copy.replace(/'/g, '&#x27;');

  it('says Coinbase handles the purchase and Njangi adds no fee', () => {
    expect(html).toContain(CHECKOUT_COPY.heading);
    expect(html).toContain(CHECKOUT_COPY.usOnly);
    expect(html).toContain(
      'Coinbase handles the purchase and sends the USDC straight to your wallet. Njangi adds no fee.',
    );
    expect(html).not.toMatch(/Coinbase sells/);
  });

  it('says what goes to Coinbase above the amount field, with our privacy policy linked', () => {
    const notice = html.indexOf(CHECKOUT_COPY.dataNotice);
    expect(notice).toBeGreaterThan(-1);
    expect(notice).toBeLessThan(html.indexOf('id="apple-pay-amount"'));
    for (const item of ['your wallet address', 'your IP address', 'the amount', 'a coded reference']) {
      expect(CHECKOUT_COPY.dataNotice).toContain(item);
    }
    expect(html).toContain(
      `<a href="${PRIVACY_POLICY_PATH}" target="_blank" rel="noopener noreferrer" class="font-medium text-slate-900 underline">${CHECKOUT_COPY.dataNoticeLink}</a>`,
    );
  });

  it("puts Coinbase's agreements line, with its three documents, just before Continue", () => {
    const lead = html.indexOf(text(CHECKOUT_COPY.agreementLead));
    expect(lead).toBeGreaterThan(html.indexOf('id="apple-pay-amount"'));
    expect(lead).toBeLessThan(html.indexOf('>Continue to Apple Pay<'));
    expect(COINBASE_AGREEMENTS.map((doc) => doc.label)).toEqual([
      'Guest Checkout Terms',
      'User Agreement',
      'Privacy Policy',
    ]);
    for (const doc of COINBASE_AGREEMENTS) {
      expect(doc.href.startsWith('https://www.coinbase.com/legal/')).toBe(true);
      expect(html).toContain(`<a href="${doc.href}" target="_blank" rel="noopener noreferrer"`);
    }
    expect(html).toMatch(/Guest Checkout Terms<\/a>, <a [^>]*>User Agreement<\/a> and <a [^>]*>Privacy Policy<\/a>\./);
  });

  it('keeps Continue off until there is a price, and frames nothing yet', () => {
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Continue to Apple Pay<\/button>/);
    expect(html).not.toContain('<iframe');
  });
});

describe('the checkout frame', () => {
  const frame = SOURCE.slice(SOURCE.indexOf('<iframe'), SOURCE.indexOf('/>', SOURCE.indexOf('<iframe')));

  it("loads Coinbase's link with payment allowed and no referrer", () => {
    expect(frame).toContain('src={state.url}');
    expect(frame).toContain('allow="payment"');
    expect(frame).toContain('referrerPolicy="no-referrer"');
  });

  it('sandboxes it without top navigation', () => {
    const sandbox = /sandbox="([^"]*)"/.exec(frame);
    expect(sandbox).not.toBeNull();
    expect(sandbox![1].split(' ')).toEqual(expect.arrayContaining(['allow-scripts', 'allow-same-origin']));
    expect(sandbox![1]).not.toMatch(/allow-top-navigation/);
  });

  it('frames only a link on the Coinbase origin', () => {
    expect(SOURCE).toMatch(/url\.startsWith\(`\$\{COINBASE_PAY_ORIGIN\}\/`\)/);
  });

  it("reads only that frame's events, while it is open", () => {
    expect(SOURCE).toMatch(/checkoutEventFrom\(message, frameRef\.current\?\.contentWindow\)/);
    expect(SOURCE).toMatch(/if \(state\.kind !== 'paying'\) return;\s*const onMessage/);
    expect(SOURCE).toMatch(/return \(\) => window\.removeEventListener\('message', onMessage\);/);
  });

  it("reports each of that frame's events as activity, and nothing else", () => {
    // After the origin and frame check, before the panel's own state rule:
    // a late event that changes nothing still shows the member is there.
    expect(SOURCE).toMatch(
      /if \(!event\) return;\n(\s*\/\/[^\n]*\n)*\s*reportActivity\(\);\n\s*const next = checkoutStateAfter/,
    );
    expect(SOURCE.match(/reportActivity\(/g)).toHaveLength(1);
    expect(SOURCE).toContain("import { reportActivity } from '@/lib/idle-activity';");
  });

  it('is rendered only while paying, so it is gone once the payment went through', () => {
    const iframeAt = SOURCE.indexOf('<iframe');
    const payingAt = SOURCE.lastIndexOf("state.kind === 'paying' && (", iframeAt);
    expect(payingAt).toBeGreaterThan(-1);
    expect(SOURCE.slice(payingAt, iframeAt)).not.toMatch(/state\.kind === '(sent|amount|stopped)'/);
    expect(SOURCE.match(/<iframe/g)).toHaveLength(1);
  });

  it('creates one order per Continue tap, never a retry of the same link', () => {
    expect(SOURCE).toMatch(/if \(amount === null \|\| openingRef\.current\) return;\s*openingRef\.current = true;/);
    expect(SOURCE).toMatch(/callOrderRoute\(\{ walletAddress, paymentAmount: amount\.toFixed\(2\) \}\)/);
  });
});
