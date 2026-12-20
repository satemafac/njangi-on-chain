// coinbase-live-check.ts: the pure half of scripts/coinbase-live-check.mjs.
//
// Coinbase opens its Apple Pay order API to a project only after it has
// approved the project's access application. Until then the sandbox answers
// and live mode refuses every request, quotes included, with HTTP 403
// "forbidden" (seen 2026-12). This file reads the answers to one sandbox
// quote and one live quote and says which state the project is in.
//
// Erasable TypeScript only, and no imports: the .mjs loads it as it is
// (Node strips the types), and the jest suite imports it directly.

/** US dollars asked for in the check. Small on purpose; nothing is bought. */
export const CHECK_PAYMENT_USD = '5.00';

/** Coinbase treats a buyer reference starting with this as a sandbox order. */
export const SANDBOX_REF_PREFIX = 'sandbox-';

/** The app's codes for Coinbase refusing the buyer, not the project. */
const BUYER_REFUSAL_CODES: ReadonlySet<string> = new Set([
  'NOT_AVAILABLE_HERE',
  'GUEST_NOT_PERMITTED',
  'GUEST_WEEKLY_LIMIT',
  'GUEST_LIFETIME_LIMIT',
]);

export interface QuoteFee {
  type: string;
  amount: string;
  currency: string;
}

/** One quote attempt, as the script saw it. */
export interface QuoteAttempt {
  ok: boolean;
  /** When ok: what Coinbase priced. */
  quote?: {
    paymentTotal: string;
    purchaseAmount: string;
    purchaseCurrency: string;
    fees: QuoteFee[];
  };
  /** When not ok: the app's error code (CoinbaseOnrampError.code), if any. */
  code?: string;
  message?: string;
  /** When Coinbase answered: its HTTP status and its body. */
  upstreamStatus?: number;
  upstreamBody?: string;
}

export type LiveState = 'open' | 'closed' | 'buyer-refused' | 'key-rejected' | 'unknown';

export interface LiveCheckVerdict {
  state: LiveState;
  /** 0 live orders are open; 1 closed or refused; 2 could not check. */
  exitCode: 0 | 1 | 2;
  lines: string[];
}

export function isSuiAddress(value: unknown): value is string {
  return typeof value === 'string' && /^0x[0-9a-fA-F]{64}$/.test(value);
}

/** A bare host name, as Coinbase allowlists it: no scheme, path or port. */
export function isHostName(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= 253 &&
    /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/i.test(value)
  );
}

/**
 * A buyer reference for the check: the shape of a member's (64 hex chars)
 * from random bytes, so it names no one. `sandbox` prefixes it.
 */
export function checkBuyerReference(randomHex: string, sandbox: boolean): string {
  if (!/^[0-9a-f]{64}$/.test(randomHex)) {
    throw new Error('checkBuyerReference needs 64 lowercase hex characters');
  }
  return sandbox ? `${SANDBOX_REF_PREFIX}${randomHex}` : randomHex;
}

function readUpstream(body: string | undefined): { type?: string; message?: string } {
  if (!body) return {};
  try {
    const parsed = JSON.parse(body) as { errorType?: unknown; errorMessage?: unknown };
    return {
      type: typeof parsed.errorType === 'string' ? parsed.errorType : undefined,
      message: typeof parsed.errorMessage === 'string' ? parsed.errorMessage : undefined,
    };
  } catch {
    return { message: body.slice(0, 200) };
  }
}

function exchangeFee(fees: QuoteFee[]): string | null {
  const fee = fees.find((entry) => entry.type === 'FEE_TYPE_EXCHANGE') ?? fees[0];
  return fee ? `${fee.amount} ${fee.currency}` : null;
}

/** One line about one attempt, for the terminal. */
export function describeAttempt(label: string, attempt: QuoteAttempt): string {
  if (attempt.ok && attempt.quote) {
    const fee = exchangeFee(attempt.quote.fees);
    return (
      `${label}: answered. ${attempt.quote.paymentTotal} USD buys ` +
      `${attempt.quote.purchaseAmount} ${attempt.quote.purchaseCurrency}` +
      (fee ? ` (Coinbase fee ${fee}).` : '.')
    );
  }
  const upstream = readUpstream(attempt.upstreamBody);
  if (attempt.upstreamStatus !== undefined) {
    return (
      `${label}: refused. HTTP ${attempt.upstreamStatus}` +
      (upstream.type ? ` ${upstream.type}` : '') +
      (upstream.message ? `: ${upstream.message}` : '') +
      (attempt.code ? ` [${attempt.code}]` : '')
    );
  }
  return `${label}: no answer. ${attempt.code ?? 'error'}${attempt.message ? `: ${attempt.message}` : ''}`;
}

/**
 * Which state the project is in. Only a live quote with a price is "open":
 * everything else, including an answer this cannot read, is not a pass.
 * `sandbox` is the control with the same key; null when it was not run.
 */
export function judgeLiveAccess(sandbox: QuoteAttempt | null, live: QuoteAttempt): LiveCheckVerdict {
  const lines: string[] = [];
  if (sandbox) lines.push(describeAttempt('Sandbox quote', sandbox));
  lines.push(describeAttempt('Live quote', live));
  lines.push('');

  if (live.ok && live.quote) {
    lines.push('Live orders are OPEN for this project. The checkout switch can go on.');
    return { state: 'open', exitCode: 0, lines };
  }

  if (live.code && BUYER_REFUSAL_CODES.has(live.code)) {
    lines.push(
      'Coinbase answered for this project but refused this request (the place it came from, or a limit).',
      'That is about the buyer, not the project: live access looks open, but this check got no price.',
      'Run it again from where your members are before turning the checkout switch on.',
    );
    return { state: 'buyer-refused', exitCode: 1, lines };
  }

  if (live.upstreamStatus === 401) {
    lines.push('Coinbase rejected the key (HTTP 401). Check the key file, then run this again.');
    return { state: 'key-rejected', exitCode: 2, lines };
  }

  if (live.upstreamStatus === 403) {
    lines.push('Live orders are CLOSED for this project. Leave the checkout switch off.');
    if (sandbox?.ok) {
      lines.push(
        'The sandbox answered with the same key, so the key works: Coinbase has not opened',
        'live orders to this project yet. That happens when it approves the access application.',
      );
    } else if (sandbox) {
      lines.push('The sandbox did not answer either: check the key and what it is allowed to do.');
    }
    return { state: 'closed', exitCode: 1, lines };
  }

  lines.push('Could not check: Coinbase gave no answer this can read. Leave the checkout switch as it is.');
  return { state: 'unknown', exitCode: 2, lines };
}
