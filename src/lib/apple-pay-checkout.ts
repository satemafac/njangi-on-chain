// apple-pay-checkout.ts: the rules of the "Buy USDC with Apple Pay" panel in
// Add funds, kept free of React so each one is tested on its own.
//
// The checkout itself is Coinbase's page, framed from https://pay.coinbase.com.
// It reports what happens by postMessage. Only a message from exactly that
// origin, sent by the checkout frame this panel opened, is ever read
// (checkoutEventFrom); a look-alike host such as pay.coinbase.com.example
// is not Coinbase.
//
// The panel is a small state machine (checkoutStateAfter):
//   amount  → the member picks an amount and sees Coinbase's price
//   paying  → Coinbase's checkout is open (one single-use link per Continue)
//   sent    → Coinbase took the payment; the frame is gone, so a second tap
//             cannot start a second purchase. The USDC is "on its way" until
//             the wallet's balance shows it (Add funds' own arrival watcher).
//   stopped → the checkout ended without a payment; a retry is a new order.
import { readClientProviderFlags, type RampGeoResponse } from './ramp-geo';
import { isRampRefusedForNetwork } from '../config/feature-flags';

/** The only origin the checkout frame may load from or talk to us from. */
export const COINBASE_PAY_ORIGIN = 'https://pay.coinbase.com';

/** The server route that prices and creates orders. */
export const ORDER_ROUTE = '/api/onramp/coinbase/order';

/** Mirrors the order route's bounds (src/pages/api/onramp/coinbase/order.ts). */
export const MIN_PAYMENT_USD = 1;
export const MAX_PAYMENT_USD = 500;

export const CHECKOUT_COPY = {
  heading: 'Buy USDC with Apple Pay',
  usOnly: 'United States only.',
  seller: 'Coinbase handles the purchase and sends the USDC straight to your wallet. Njangi adds no fee.',
  // Shown above the amount field: prices are asked for as the member types,
  // so this has to be read before the first keystroke, not at Continue.
  dataNotice:
    'When you enter an amount, we send Coinbase your wallet address, your IP address, the amount and a coded reference for your account, so it can price and check your purchase.',
  dataNoticeLink: 'How we handle your data',
  // Followed by the privacy address, shown only when NEXT_PUBLIC_PRIVACY_EMAIL is set.
  privacyContact: 'Questions about your data:',
  // Coinbase requires the app to say this before the payment (Headless
  // Onramp overview, "Legal agreements"), with the three documents linked.
  agreementLead: "By continuing, you agree to Coinbase's",
  amountLabel: 'Amount in US dollars',
  amountHint: `Between $${MIN_PAYMENT_USD} and $${MAX_PAYMENT_USD}.`,
  pricing: 'Checking the price…',
  continue: 'Continue to Apple Pay',
  opening: 'Opening Coinbase checkout…',
  cancel: 'Cancel',
  sent: 'Payment sent. Coinbase is sending your USDC.',
  sentNext: 'It shows here as soon as it reaches your wallet.',
  notHere:
    "Apple Pay checkout isn't available where you are. You can still send USDC from an exchange.",
  notNow:
    "Apple Pay checkout isn't available right now. Try again, or send USDC from an exchange.",
  setUpApplePay: 'Set up Apple Pay on this device, then try again.',
  tryAgain: 'Try again',
  signInAgain: 'Please sign in again to continue.',
} as const;

/** Our privacy policy, where the checkout's data flow is described. */
export const PRIVACY_POLICY_PATH = '/legal/privacy';

/**
 * The three Coinbase documents a buyer agrees to by continuing, as Coinbase's
 * Headless Onramp overview lists them ("Legal agreements"). Each link opens
 * in a new tab, outside the checkout frame.
 */
export const COINBASE_AGREEMENTS: ReadonlyArray<{ label: string; href: string }> = [
  { label: 'Guest Checkout Terms', href: 'https://www.coinbase.com/legal/guest-checkout/us' },
  { label: 'User Agreement', href: 'https://www.coinbase.com/legal/user_agreement' },
  { label: 'Privacy Policy', href: 'https://www.coinbase.com/legal/privacy' },
];

/** One message from Coinbase's checkout, as it sends it. */
export interface CheckoutEvent {
  name: string;
  errorCode?: string;
  errorMessage?: string;
}

/**
 * Reads a window message as a checkout event, or null when it is not one:
 * another origin, another frame, or not Coinbase's shape. The data may be an
 * object or a JSON string.
 */
export function checkoutEventFrom(
  message: { origin: string; source: unknown; data: unknown },
  checkoutWindow: unknown,
): CheckoutEvent | null {
  if (message.origin !== COINBASE_PAY_ORIGIN) return null;
  if (!sentFromFrame(message.source, checkoutWindow)) return null;

  let payload: unknown = message.data;
  if (typeof payload === 'string') {
    try {
      payload = JSON.parse(payload) as unknown;
    } catch {
      return null;
    }
  }
  if (!payload || typeof payload !== 'object') return null;
  const { eventName, data } = payload as { eventName?: unknown; data?: unknown };
  if (typeof eventName !== 'string' || !eventName.startsWith('onramp_api.')) return null;

  const details = data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
  return {
    name: eventName,
    ...(typeof details.errorCode === 'string' ? { errorCode: details.errorCode } : {}),
    ...(typeof details.errorMessage === 'string' && details.errorMessage.trim()
      ? { errorMessage: details.errorMessage.trim() }
      : {}),
  };
}

/** How many frames deep inside the checkout a message may come from. */
const MAX_FRAME_DEPTH = 4;

/**
 * Whether a message came from the checkout frame or from a frame inside it
 * (the Apple Pay button can sit in its own frame). `parent` is readable on a
 * cross-origin window, so the chain is walked up to the checkout frame; the
 * top window is its own parent, which ends the walk.
 */
export function sentFromFrame(source: unknown, checkoutWindow: unknown): boolean {
  if (checkoutWindow == null || source == null) return false;
  let current: unknown = source;
  for (let depth = 0; depth <= MAX_FRAME_DEPTH && current != null; depth += 1) {
    if (current === checkoutWindow) return true;
    let parent: unknown;
    try {
      parent = (current as { parent?: unknown }).parent;
    } catch {
      return false;
    }
    if (parent === current) return false;
    current = parent;
  }
  return false;
}

export type CheckoutState =
  | { kind: 'amount' }
  | { kind: 'paying'; url: string }
  | { kind: 'sent' }
  | { kind: 'stopped'; message: string; canRetry: boolean };

/** Coinbase's codes for "not sold where the buyer is". */
const NOT_HERE_CODES = new Set([
  'ERROR_CODE_NETWORK_NOT_TRADEABLE',
  'ASSET_NOT_TRADABLE',
  'ERROR_CODE_GUEST_REGION_MISMATCH',
  'ERROR_CODE_GUEST_REGION_FORBIDDEN',
]);

/** Coinbase names the code with and without the ERROR_CODE_ prefix in places. */
function codeIs(code: string | undefined, bare: string): boolean {
  return code === bare || code === `ERROR_CODE_${bare}`;
}

/**
 * The panel's next state for one checkout event, or null to stay as it is.
 * Events count only while the checkout is open: once it was paid for or
 * stopped, a late message changes nothing (a validate_merchant_error is
 * followed by a cancel, and the error is the one that counts).
 */
export function checkoutStateAfter(state: CheckoutState, event: CheckoutEvent): CheckoutState | null {
  if (state.kind !== 'paying') return null;
  const stopped = (message: string, canRetry = true): CheckoutState => ({
    kind: 'stopped',
    message,
    canRetry,
  });

  switch (event.name) {
    case 'onramp_api.commit_success':
    case 'onramp_api.polling_success':
      return { kind: 'sent' };

    case 'onramp_api.cancel':
      return { kind: 'amount' };

    case 'onramp_api.load_error':
      // Browsers without Apple Pay get Coinbase's QR code instead: harmless.
      if (codeIs(event.errorCode, 'GUEST_APPLE_PAY_NOT_SUPPORTED')) return null;
      if (codeIs(event.errorCode, 'GUEST_APPLE_PAY_NOT_SETUP')) {
        return stopped(CHECKOUT_COPY.setUpApplePay);
      }
      if (event.errorCode && NOT_HERE_CODES.has(event.errorCode)) {
        return stopped(CHECKOUT_COPY.notHere, false);
      }
      return stopped(CHECKOUT_COPY.notNow);

    case 'onramp_api.commit_error':
      if (event.errorCode && NOT_HERE_CODES.has(event.errorCode)) {
        return stopped(CHECKOUT_COPY.notHere, false);
      }
      // Coinbase's message is localized and written for the buyer (a
      // declined card, a limit); show it as it is.
      return stopped(event.errorMessage ?? CHECKOUT_COPY.notNow);

    case 'onramp_api.validate_merchant_error':
    case 'onramp_api.polling_error':
    case 'onramp_api.session_error':
      return stopped(event.errorMessage ?? CHECKOUT_COPY.notNow);

    default:
      // load_pending, load_success, polling_start, the embedded flow's
      // verification and limits progress, and anything new: nothing to do.
      return null;
  }
}

/**
 * A typed dollar amount, or null when the order route would refuse it:
 * $1 to $500, at most two decimals.
 */
export function parseDollarAmount(input: string): number | null {
  const trimmed = input.trim().replace(/^\$/, '');
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return null;
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value < MIN_PAYMENT_USD || value > MAX_PAYMENT_USD) return null;
  return value;
}

export interface CheckoutQuote {
  paymentTotal: string;
  paymentCurrency: string;
  purchaseAmount: string;
  purchaseCurrency: string;
  fees: Array<{ type: string; amount: string; currency: string }>;
}

/** Coinbase's total fee, in dollars, from a quote. */
export function quoteFeeTotal(quote: CheckoutQuote): number {
  return quote.fees
    .filter((fee) => fee.currency === quote.paymentCurrency)
    .reduce((sum, fee) => sum + (Number.isFinite(Number(fee.amount)) ? Number(fee.amount) : 0), 0);
}

/** "You pay $5.00 · Coinbase's fee $0.12 · You get 4.88 USDC". */
export function quoteLines(quote: CheckoutQuote): { pay: string; fee: string; get: string } {
  const dollars = (value: number) => `$${value.toFixed(2)}`;
  return {
    pay: `You pay ${dollars(Number(quote.paymentTotal))}`,
    fee: `Coinbase's fee ${dollars(quoteFeeTotal(quote))}`,
    get: `You get ${quote.purchaseAmount} ${quote.purchaseCurrency}`,
  };
}

/**
 * Whether Add funds offers the Apple Pay checkout: the Coinbase flag is on,
 * the deployment is on mainnet, and the server placed this visitor in the
 * US with Coinbase available. A geo answer that was not read offers
 * nothing. The order route checks all of it again.
 */
export function applePayOffered(
  geo: RampGeoResponse | null,
  flags = readClientProviderFlags(),
): boolean {
  if (!applePayDeployed(flags)) return false;
  return geo !== null && geo.country === 'US' && geo.providers.coinbase;
}

/** The part that needs no geo read: the Coinbase flag is on, on mainnet. */
export function applePayDeployed(flags = readClientProviderFlags()): boolean {
  return !isRampRefusedForNetwork() && flags.coinbase;
}
