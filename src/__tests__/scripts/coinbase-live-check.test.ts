/**
 * scripts/lib/coinbase-live-check.ts: reading one sandbox quote and one live
 * quote, and saying whether Coinbase has opened live orders to the project.
 *
 * The rule that matters: only a live quote with a price is "open". A refusal,
 * a rejected key, a timeout or an answer that cannot be read is never a pass,
 * because the checkout switch goes on when this says OPEN.
 *
 * Synthetic values only (public repository).
 */
import {
  CHECK_PAYMENT_USD,
  SANDBOX_REF_PREFIX,
  checkBuyerReference,
  describeAttempt,
  isHostName,
  isSuiAddress,
  judgeLiveAccess,
  type QuoteAttempt,
} from '../../../scripts/lib/coinbase-live-check';
import { SANDBOX_USER_REF_PREFIX, onrampUserRef } from '@/lib/onramp-user-ref';

const PRICED: QuoteAttempt = {
  ok: true,
  quote: {
    paymentTotal: '5',
    purchaseAmount: '4.88',
    purchaseCurrency: 'USDC',
    fees: [
      { type: 'FEE_TYPE_NETWORK', amount: '0', currency: 'USD' },
      { type: 'FEE_TYPE_EXCHANGE', amount: '0.12', currency: 'USD' },
    ],
  },
};

const PROJECT_REFUSED: QuoteAttempt = {
  ok: false,
  code: 'COINBASE_AUTH_FAILED',
  message: 'Coinbase authentication failed',
  upstreamStatus: 403,
  upstreamBody: JSON.stringify({
    correlationId: 'abc123-IAD',
    errorMessage:
      'UnauthorizedError: app id 00000000-0000-4000-8000-000000000000 is not authorized to create onramp orders',
    errorType: 'forbidden',
  }),
};

const KEY_REJECTED: QuoteAttempt = {
  ok: false,
  code: 'COINBASE_AUTH_FAILED',
  message: 'Coinbase authentication failed',
  upstreamStatus: 401,
  upstreamBody: JSON.stringify({ errorType: 'unauthorized', errorMessage: 'invalid key' }),
};

const TIMED_OUT: QuoteAttempt = { ok: false, code: 'COINBASE_TIMEOUT', message: 'Coinbase request timed out' };

describe('the check request', () => {
  it('asks for five dollars', () => {
    expect(CHECK_PAYMENT_USD).toBe('5.00');
  });

  it("builds a reference shaped like a member's, from random bytes", () => {
    const random = 'f0'.repeat(32);
    const members = onrampUserRef({ salt: 's', iss: 'i', sub: 'u', sandbox: false });
    expect(checkBuyerReference(random, false)).toBe(random);
    expect(checkBuyerReference(random, false)).toHaveLength(members.length);
    expect(checkBuyerReference(random, true)).toBe(`sandbox-${random}`);
    // The prefix is the app's own: a drift here would run the "sandbox" quote live.
    expect(SANDBOX_REF_PREFIX).toBe(SANDBOX_USER_REF_PREFIX);
  });

  it('refuses anything that is not 64 lowercase hex characters', () => {
    for (const bad of ['', 'abc', 'F0'.repeat(32), 'g0'.repeat(32), 'f0'.repeat(33)]) {
      expect(() => checkBuyerReference(bad, false)).toThrow();
    }
  });

  it('accepts a Sui address and a bare host, nothing looser', () => {
    expect(isSuiAddress('0x' + 'a1'.repeat(32))).toBe(true);
    for (const bad of ['0x' + 'a1'.repeat(31), 'a1'.repeat(32), '0x' + 'zz'.repeat(32), undefined, 7]) {
      expect(isSuiAddress(bad)).toBe(false);
    }
    expect(isHostName('app.example.test')).toBe(true);
    for (const bad of ['https://app.example.test', 'app.example.test/path', 'app.example.test:443', 'localhost', '', undefined]) {
      expect(isHostName(bad)).toBe(false);
    }
  });
});

describe('judgeLiveAccess', () => {
  it('is open only when the live quote has a price', () => {
    const verdict = judgeLiveAccess(PRICED, PRICED);
    expect(verdict).toMatchObject({ state: 'open', exitCode: 0 });
    expect(verdict.lines.join('\n')).toMatch(/OPEN/);
    expect(verdict.lines[1]).toBe('Live quote: answered. 5 USD buys 4.88 USDC (Coinbase fee 0.12 USD).');
  });

  it('is closed when Coinbase refuses the project, and says the key is fine when the sandbox answered', () => {
    const verdict = judgeLiveAccess(PRICED, PROJECT_REFUSED);
    expect(verdict).toMatchObject({ state: 'closed', exitCode: 1 });
    const text = verdict.lines.join('\n');
    expect(text).toMatch(/CLOSED/);
    expect(text).toMatch(/Leave the checkout switch off/);
    expect(text).toMatch(/the key works/);
    expect(text).toMatch(/HTTP 403 forbidden: UnauthorizedError: .* is not authorized to create onramp orders/);
  });

  it('points at the key when the sandbox is refused too', () => {
    const verdict = judgeLiveAccess(PROJECT_REFUSED, PROJECT_REFUSED);
    expect(verdict).toMatchObject({ state: 'closed', exitCode: 1 });
    expect(verdict.lines.join('\n')).toMatch(/check the key/);
    expect(verdict.lines.join('\n')).not.toMatch(/the key works/);
  });

  it('says nothing about the key when the sandbox control was skipped', () => {
    const verdict = judgeLiveAccess(null, PROJECT_REFUSED);
    expect(verdict).toMatchObject({ state: 'closed', exitCode: 1 });
    expect(verdict.lines.join('\n')).not.toMatch(/the key/);
    expect(verdict.lines[0]).toMatch(/^Live quote: refused/);
  });

  it('reports a rejected key as "could not check", not as closed', () => {
    expect(judgeLiveAccess(KEY_REJECTED, KEY_REJECTED)).toMatchObject({ state: 'key-rejected', exitCode: 2 });
  });

  it.each(['NOT_AVAILABLE_HERE', 'GUEST_NOT_PERMITTED', 'GUEST_WEEKLY_LIMIT', 'GUEST_LIFETIME_LIMIT'])(
    'does not pass a buyer refusal (%s): no price came back',
    (code) => {
      const verdict = judgeLiveAccess(PRICED, {
        ok: false,
        code,
        message: 'member-facing text',
        upstreamStatus: code === 'GUEST_NOT_PERMITTED' ? 403 : 400,
        upstreamBody: JSON.stringify({ errorType: 'guest_region_forbidden' }),
      });
      expect(verdict).toMatchObject({ state: 'buyer-refused', exitCode: 1 });
      expect(verdict.lines.join('\n')).toMatch(/about the buyer, not the project/);
    },
  );

  it.each([
    ['a timeout', TIMED_OUT],
    ['a 5xx', { ok: false, code: 'COINBASE_UPSTREAM_ERROR', upstreamStatus: 503, upstreamBody: 'busy' }],
    ['an unknown 400', { ok: false, code: 'COINBASE_UPSTREAM_ERROR', upstreamStatus: 400, upstreamBody: '{"errorType":"invalid_request"}' }],
    ['an answer without a price', { ok: true }],
    ['an empty attempt', { ok: false }],
  ] as [string, QuoteAttempt][])('never passes %s', (_what, live) => {
    const verdict = judgeLiveAccess(PRICED, live);
    expect(verdict.exitCode).not.toBe(0);
    expect(verdict.state).toBe('unknown');
    expect(verdict.lines.join('\n')).toMatch(/Could not check/);
  });
});

describe('describeAttempt', () => {
  it('reads a body that is not JSON', () => {
    expect(describeAttempt('Live quote', { ok: false, upstreamStatus: 403, upstreamBody: 'forbidden' })).toBe(
      'Live quote: refused. HTTP 403: forbidden',
    );
  });

  it('says when there was no answer at all', () => {
    expect(describeAttempt('Live quote', TIMED_OUT)).toBe(
      'Live quote: no answer. COINBASE_TIMEOUT: Coinbase request timed out',
    );
  });
});
