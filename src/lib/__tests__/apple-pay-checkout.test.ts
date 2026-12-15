/**
 * The Apple Pay checkout panel's rules (src/lib/apple-pay-checkout.ts).
 *
 * Pinned here:
 * - Only a message from exactly https://pay.coinbase.com, sent by the
 *   checkout frame or a frame inside it, is read as a checkout event.
 * - The panel leaves the checkout only on Coinbase's events: paid → sent
 *   (the frame goes), cancel → the amount screen, errors → stopped with a
 *   retry that is a new order. The one load error Coinbase says to ignore
 *   (no Apple Pay in this browser) changes nothing.
 * - Amounts follow the order route's bounds; the price shows Coinbase's fee.
 * - The panel is offered only with the Coinbase flag on, on mainnet, to a
 *   visitor the server placed in the US.
 */
import {
  CHECKOUT_COPY,
  COINBASE_PAY_ORIGIN,
  MAX_PAYMENT_USD,
  MIN_PAYMENT_USD,
  applePayDeployed,
  applePayOffered,
  checkoutEventFrom,
  checkoutStateAfter,
  parseDollarAmount,
  quoteFeeTotal,
  quoteLines,
  sentFromFrame,
  type CheckoutEvent,
  type CheckoutState,
} from '../apple-pay-checkout';
import { COINBASE_PAY_ORIGIN as SERVICE_PAY_ORIGIN } from '@/services/coinbase-onramp-service';
import {
  MAX_PAYMENT_USD as ROUTE_MAX,
  MIN_PAYMENT_USD as ROUTE_MIN,
} from '@/pages/api/onramp/coinbase/order';

/** A stand-in window: the top window is its own parent. */
function fakeWindow(parent?: object): { parent: object } {
  const win = {} as { parent: object };
  win.parent = parent ?? win;
  return win;
}

const TOP = fakeWindow();
const CHECKOUT = fakeWindow(TOP);
const INNER = fakeWindow(CHECKOUT);
const OTHER = fakeWindow(TOP);

function message(data: unknown, overrides: { origin?: string; source?: unknown } = {}) {
  return { origin: overrides.origin ?? COINBASE_PAY_ORIGIN, source: overrides.source ?? CHECKOUT, data };
}

const PAYING: CheckoutState = { kind: 'paying', url: `${COINBASE_PAY_ORIGIN}/v3/api-onramp/embedded-order?sessionToken=t` };

function after(event: CheckoutEvent, state: CheckoutState = PAYING) {
  return checkoutStateAfter(state, event);
}

describe('checkoutEventFrom', () => {
  it('reads an object message from the checkout frame', () => {
    expect(
      checkoutEventFrom(
        message({ eventName: 'onramp_api.commit_error', data: { errorCode: 'E', errorMessage: ' Declined. ' } }),
        CHECKOUT,
      ),
    ).toEqual({ name: 'onramp_api.commit_error', errorCode: 'E', errorMessage: 'Declined.' });
  });

  it('reads a JSON string message', () => {
    expect(checkoutEventFrom(message(JSON.stringify({ eventName: 'onramp_api.cancel' })), CHECKOUT)).toEqual({
      name: 'onramp_api.cancel',
    });
  });

  it.each([
    ['http://pay.coinbase.com'],
    ['https://pay.coinbase.com.example.test'],
    ['https://evil.example.test'],
    ['https://coinbase.com'],
    ['null'],
  ])('ignores the origin %s', (origin) => {
    expect(checkoutEventFrom(message({ eventName: 'onramp_api.commit_success' }, { origin }), CHECKOUT)).toBeNull();
  });

  it('ignores another frame, even from the right origin', () => {
    expect(
      checkoutEventFrom(message({ eventName: 'onramp_api.commit_success' }, { source: OTHER }), CHECKOUT),
    ).toBeNull();
  });

  it('reads a frame inside the checkout frame', () => {
    expect(
      checkoutEventFrom(message({ eventName: 'onramp_api.commit_success' }, { source: INNER }), CHECKOUT),
    ).toEqual({ name: 'onramp_api.commit_success' });
  });

  it('ignores everything while no checkout frame is open', () => {
    expect(checkoutEventFrom(message({ eventName: 'onramp_api.commit_success' }), null)).toBeNull();
    expect(checkoutEventFrom(message({ eventName: 'onramp_api.commit_success' }), undefined)).toBeNull();
  });

  it.each([
    ['not json {'],
    [42],
    [null],
    [{}],
    [{ eventName: 7 }],
    [{ eventName: 'commit_success' }],
    [{ type: 'onramp_api.commit_success' }],
  ])('ignores a message that is not a checkout event: %p', (data) => {
    expect(checkoutEventFrom(message(data), CHECKOUT)).toBeNull();
  });

  it('keeps only string error details', () => {
    expect(
      checkoutEventFrom(message({ eventName: 'onramp_api.load_error', data: { errorCode: 3, errorMessage: '  ' } }), CHECKOUT),
    ).toEqual({ name: 'onramp_api.load_error' });
  });
});

describe('sentFromFrame', () => {
  it('stops at the top window', () => {
    expect(sentFromFrame(TOP, CHECKOUT)).toBe(false);
  });

  it('stops on a window whose parent cannot be read', () => {
    const locked = {};
    Object.defineProperty(locked, 'parent', {
      get() {
        throw new Error('SecurityError');
      },
    });
    expect(sentFromFrame(locked, CHECKOUT)).toBe(false);
  });

  it('gives up past a few frames deep', () => {
    let deep: object = CHECKOUT;
    for (let i = 0; i < 10; i += 1) deep = fakeWindow(deep);
    expect(sentFromFrame(deep, CHECKOUT)).toBe(false);
  });
});

describe('checkoutStateAfter', () => {
  it.each([['onramp_api.commit_success'], ['onramp_api.polling_success']])(
    '%s: the payment went through, so the frame goes',
    (name) => {
      expect(after({ name })).toEqual({ kind: 'sent' });
    },
  );

  it('cancel returns to the amount screen', () => {
    expect(after({ name: 'onramp_api.cancel' })).toEqual({ kind: 'amount' });
  });

  it('ignores only the "no Apple Pay in this browser" load error (Coinbase shows a QR code)', () => {
    expect(after({ name: 'onramp_api.load_error', errorCode: 'ERROR_CODE_GUEST_APPLE_PAY_NOT_SUPPORTED' })).toBeNull();
  });

  it('asks to set up Apple Pay when it is not set up', () => {
    expect(after({ name: 'onramp_api.load_error', errorCode: 'ERROR_CODE_GUEST_APPLE_PAY_NOT_SETUP' })).toEqual({
      kind: 'stopped',
      message: CHECKOUT_COPY.setUpApplePay,
      canRetry: true,
    });
  });

  it.each([
    ['onramp_api.load_error', 'ERROR_CODE_NETWORK_NOT_TRADEABLE'],
    ['onramp_api.load_error', 'ASSET_NOT_TRADABLE'],
    ['onramp_api.commit_error', 'ERROR_CODE_GUEST_REGION_MISMATCH'],
    ['onramp_api.commit_error', 'ERROR_CODE_GUEST_REGION_FORBIDDEN'],
  ])('%s %s: not available where the buyer is, with no retry', (name, errorCode) => {
    expect(after({ name, errorCode, errorMessage: 'Region text' })).toEqual({
      kind: 'stopped',
      message: CHECKOUT_COPY.notHere,
      canRetry: false,
    });
  });

  it('any other load error stops with a retry, in our words', () => {
    expect(after({ name: 'onramp_api.load_error', errorCode: 'ERROR_CODE_INIT', errorMessage: 'Link expired' })).toEqual({
      kind: 'stopped',
      message: CHECKOUT_COPY.notNow,
      canRetry: true,
    });
  });

  it.each([
    ['onramp_api.commit_error'],
    ['onramp_api.validate_merchant_error'],
    ['onramp_api.polling_error'],
    ['onramp_api.session_error'],
  ])("%s stops with a retry and shows Coinbase's message to the buyer", (name) => {
    expect(after({ name, errorCode: 'ERROR_CODE_X', errorMessage: 'Your bank declined this card.' })).toEqual({
      kind: 'stopped',
      message: 'Your bank declined this card.',
      canRetry: true,
    });
    expect(after({ name })).toEqual({ kind: 'stopped', message: CHECKOUT_COPY.notNow, canRetry: true });
  });

  it.each([
    ['onramp_api.load_pending'],
    ['onramp_api.load_success'],
    ['onramp_api.polling_start'],
    ['onramp_api.verification_success'],
    ['onramp_api.upgrade_submit_success'],
    ['onramp_api.upgrade_approved'],
    ['onramp_api.something_new'],
  ])('%s changes nothing', (name) => {
    expect(after({ name })).toBeNull();
  });

  it.each<CheckoutState>([
    { kind: 'amount' },
    { kind: 'sent' },
    { kind: 'stopped', message: 'x', canRetry: true },
  ])('a late event changes nothing once the checkout is closed (%p)', (state) => {
    expect(after({ name: 'onramp_api.commit_success' }, state)).toBeNull();
    expect(after({ name: 'onramp_api.cancel' }, state)).toBeNull();
    expect(after({ name: 'onramp_api.commit_error', errorMessage: 'x' }, state)).toBeNull();
  });
});

describe('parseDollarAmount', () => {
  it("keeps the order route's bounds", () => {
    expect(MIN_PAYMENT_USD).toBe(ROUTE_MIN);
    expect(MAX_PAYMENT_USD).toBe(ROUTE_MAX);
  });

  it.each([
    ['1', 1],
    ['25', 25],
    ['$25', 25],
    [' 12.5 ', 12.5],
    ['12.34', 12.34],
    ['500', 500],
    ['500.00', 500],
  ])('reads %p as %p', (input, value) => {
    expect(parseDollarAmount(input)).toBe(value);
  });

  it.each([[''], ['0'], ['0.99'], ['500.01'], ['1000'], ['12.345'], ['-5'], ['1e2'], ['12,50'], ['abc'], ['.5']])(
    'refuses %p',
    (input) => {
      expect(parseDollarAmount(input)).toBeNull();
    },
  );
});

describe('the price', () => {
  const quote = {
    paymentTotal: '5',
    paymentCurrency: 'USD',
    purchaseAmount: '4.88',
    purchaseCurrency: 'USDC',
    fees: [
      { type: 'FEE_TYPE_EXCHANGE', amount: '0.1', currency: 'USD' },
      { type: 'FEE_TYPE_NETWORK', amount: '0.02', currency: 'USD' },
    ],
  };

  it("adds up Coinbase's fees in the payment currency", () => {
    expect(quoteFeeTotal(quote)).toBeCloseTo(0.12);
    expect(quoteFeeTotal({ ...quote, fees: [...quote.fees, { type: 'X', amount: '1', currency: 'USDC' }] })).toBeCloseTo(0.12);
  });

  it('shows what the buyer pays, the fee, and what they get', () => {
    expect(quoteLines(quote)).toEqual({
      pay: 'You pay $5.00',
      fee: "Coinbase's fee $0.12",
      get: 'You get 4.88 USDC',
    });
  });
});

describe('when Add funds offers Apple Pay', () => {
  const saved = process.env.NEXT_PUBLIC_SUI_NETWORK;
  const ON = { coinbase: true, moonpay: false, transak: false };
  const OFF = { ...ON, coinbase: false };
  const US = { country: 'US', source: 'header' as const, providers: ON };

  afterEach(() => {
    if (saved === undefined) delete process.env.NEXT_PUBLIC_SUI_NETWORK;
    else process.env.NEXT_PUBLIC_SUI_NETWORK = saved;
  });

  it('offers it on mainnet, with the flag on, to a visitor placed in the US', () => {
    process.env.NEXT_PUBLIC_SUI_NETWORK = 'mainnet';
    expect(applePayDeployed(ON)).toBe(true);
    expect(applePayOffered(US, ON)).toBe(true);
  });

  it('never on testnet, whatever the flag and country', () => {
    process.env.NEXT_PUBLIC_SUI_NETWORK = 'testnet';
    expect(applePayDeployed(ON)).toBe(false);
    expect(applePayOffered(US, ON)).toBe(false);
  });

  it('never with the Coinbase flag off', () => {
    process.env.NEXT_PUBLIC_SUI_NETWORK = 'mainnet';
    expect(applePayDeployed(OFF)).toBe(false);
    expect(applePayOffered(US, OFF)).toBe(false);
  });

  it('never outside the US, with Coinbase unavailable, or when the country was not read', () => {
    process.env.NEXT_PUBLIC_SUI_NETWORK = 'mainnet';
    expect(applePayOffered({ ...US, country: 'GB' }, ON)).toBe(false);
    expect(applePayOffered({ ...US, country: null, source: 'unknown' }, ON)).toBe(false);
    expect(applePayOffered({ ...US, providers: OFF }, ON)).toBe(false);
    expect(applePayOffered(null, ON)).toBe(false);
  });
});

it("uses the same Coinbase origin as the server's link check", () => {
  expect(COINBASE_PAY_ORIGIN).toBe(SERVICE_PAY_ORIGIN);
});
