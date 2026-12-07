/**
 * What the circle page shows for a circle's contribution and deposit
 * (NJA-5055), run as behaviour: circle-amount-display.ts, with pinned terms
 * built by describeCircleCoinTerms from a policy, exactly as the page's
 * useCircleCoinTerms builds them. No network.
 *
 * The rule: the coin amount in the circle's own coin; a dollar figure beside
 * it only when the pinned coin is a USD stablecoin, the circle's currency is
 * USD and the recorded cents equal the coin amount. Otherwise the coin amount
 * alone, never "$0.00", "0.000" or a default price.
 */
import { describeCircleCoinTerms, type CircleCoinTerms } from '@/lib/circle-coin-terms';
import {
  agreeingUsdCents,
  firstRecorded,
  parseRecordedInteger,
  pinnedAmountText,
  recordedCircleAmounts,
  type RecordedCircleAmounts,
} from '@/lib/circle-amount-display';
import { usdcCoinTypeForNetwork } from '@/config/coin-types';
import type { V11CircleAssetPolicy } from '@/lib/v11-circle-tx';

const USDC = usdcCoinTypeForNetwork('testnet');
const SUI = '0x2::sui::SUI';

type Pinned = Extract<CircleCoinTerms, { status: 'pinned' }>;

/** A circle's pinned terms, as the page's useCircleCoinTerms describes them. */
function pinned(coinType: string, decimals: number, contribution: bigint, deposit: bigint): Pinned {
  const policy = {
    settlement: { coinType, decimals, contributionAmount: contribution, securityDeposit: deposit },
    assets: [],
    setAtMs: 0,
    walletId: `0x${'0a'.repeat(32)}`,
    legacyLedgerEntries: 0,
  } as V11CircleAssetPolicy;
  const terms = describeCircleCoinTerms(policy, 'testnet');
  if (terms.status !== 'pinned') throw new Error('test: expected pinned terms');
  return terms;
}

/** "Mom Test 1205": 0.1 USDC contribution, 0.05 USDC deposit. */
const USDC_CIRCLE = pinned(USDC, 6, 100_000n, 50_000n);
/** A SUI circle: 0.1 SUI contribution, 0.05 SUI deposit. */
const SUI_CIRCLE = pinned(SUI, 9, 100_000_000n, 50_000_000n);

const recorded = (currencyType: string | null, contributionCents: bigint | null, depositCents: bigint | null): RecordedCircleAmounts => ({
  currencyType,
  contributionCents,
  depositCents,
});

const ALL_TEXTS: string[] = [];
const show = (terms: Pinned, which: 'contribution' | 'deposit', rec: RecordedCircleAmounts | null): string | null => {
  const text = pinnedAmountText(terms, which, rec);
  if (text !== null) ALL_TEXTS.push(text);
  return text;
};

describe('pinnedAmountText: the coin amount, with a dollar figure only when it agrees', () => {
  it('a USDC circle in USD whose recorded cents match: "$0.10 (0.1 USDC)" and "$0.05 (0.05 USDC)"', () => {
    const rec = recorded('USD', 10n, 5n);
    expect(show(USDC_CIRCLE, 'contribution', rec)).toBe('$0.10 (0.1 USDC)');
    expect(show(USDC_CIRCLE, 'deposit', rec)).toBe('$0.05 (0.05 USDC)');
  });

  it('a SUI circle: the SUI amount alone, even when recorded USD cents would match the number', () => {
    // 10 cents vs 0.1 SUI "match" as numbers, but SUI is not a dollar.
    expect(show(SUI_CIRCLE, 'contribution', recorded('USD', 10n, 5n))).toBe('0.1 SUI');
    expect(show(SUI_CIRCLE, 'deposit', recorded('USD', 10n, 5n))).toBe('0.05 SUI');
  });

  it('a recorded amount that was not found: the coin amount alone, never "$0.00"', () => {
    expect(show(USDC_CIRCLE, 'contribution', recorded('USD', null, null))).toBe('0.1 USDC');
    expect(show(USDC_CIRCLE, 'deposit', recorded('USD', null, null))).toBe('0.05 USDC');
    expect(show(USDC_CIRCLE, 'contribution', null)).toBe('0.1 USDC');
  });

  it('a mismatch (11 cents vs 0.1 USDC): the coin amount alone', () => {
    expect(show(USDC_CIRCLE, 'contribution', recorded('USD', 11n, 5n))).toBe('0.1 USDC');
    expect(show(USDC_CIRCLE, 'deposit', recorded('USD', 10n, 6n))).toBe('0.05 USDC');
  });

  it('a local currency (XAF) on a USDC circle: the coin amount alone', () => {
    expect(show(USDC_CIRCLE, 'contribution', recorded('XAF', 10n, 5n))).toBe('0.1 USDC');
  });

  it('a currency that was not found: the coin amount alone, never defaulted to USD', () => {
    expect(show(USDC_CIRCLE, 'contribution', recorded(null, 10n, 5n))).toBe('0.1 USDC');
  });

  it('a coin the app does not support: no text (the page says so instead)', () => {
    const other = pinned(`0x${'ab'.repeat(32)}::other::OTHER`, 6, 100_000n, 50_000n);
    expect(pinnedAmountText(other, 'contribution', recorded('USD', 10n, 5n))).toBeNull();
  });

  it('no text shown here holds "0.000", "$0.00" or a SUI price', () => {
    expect(ALL_TEXTS.length).toBeGreaterThan(0);
    for (const text of ALL_TEXTS) {
      expect(text).not.toMatch(/0\.000/);
      expect(text).not.toContain('$0.00');
      expect(text).not.toMatch(/1\s*SUI\s*=|1\.25/);
    }
  });
});

describe('agreeingUsdCents', () => {
  it('agrees only on exact equality, in bigints', () => {
    expect(agreeingUsdCents('USDC', 'USD', 10n, 100_000n, 6)).toBe(10n);
    expect(agreeingUsdCents('usdc', 'usd', 10n, '100000', '6')).toBe(10n);
    expect(agreeingUsdCents('USDC', 'USD', 10n, 100_001n, 6)).toBeNull();
    expect(agreeingUsdCents('USDT', 'USD', 123_456n, 1_234_560_000n, 6)).toBe(123_456n);
  });

  it('never agrees on a value that was not read or does not parse', () => {
    expect(agreeingUsdCents(null, 'USD', 10n, 100_000n, 6)).toBeNull();
    expect(agreeingUsdCents('USDC', 'USD', 10n, undefined, 6)).toBeNull();
    expect(agreeingUsdCents('USDC', 'USD', 10n, 100_000n, 'six')).toBeNull();
    expect(agreeingUsdCents('USDC', 'USD', 10n, -1, 6)).toBeNull();
    expect(agreeingUsdCents('USDC', 'USD', 10n, 100_000n, 99)).toBeNull();
  });
});

describe('recordedCircleAmounts: the circle\'s records as read, never 0 or USD by default', () => {
  it('reads the CircleConfig first, then the creation record', () => {
    expect(
      recordedCircleAmounts({
        config: { currency_type: 'USD', contribution_amount_local: '10', security_deposit_usd: 5 },
        creationEvent: { currency_type: 'XAF' },
        transactionInput: { contribution_amount_local: '999', security_deposit_local: '999' },
      }),
    ).toEqual({ currencyType: 'USD', contributionCents: 10n, depositCents: 5n });

    expect(
      recordedCircleAmounts({
        config: null,
        creationEvent: { currency_type: 'USD' },
        transactionInput: { contribution_amount_local: '30', security_deposit_local: '15' },
      }),
    ).toEqual({ currencyType: 'USD', contributionCents: 30n, depositCents: 15n });
  });

  it('a record that was not found is null, not 0 and not USD', () => {
    expect(recordedCircleAmounts({})).toEqual({ currencyType: null, contributionCents: null, depositCents: null });
  });

  it('a malformed record is null and does not fall through to a later source', () => {
    expect(
      recordedCircleAmounts({
        config: { currency_type: '  ', contribution_amount_local: 'ten', security_deposit_local: -5 },
        creationEvent: { currency_type: 'USD' },
        transactionInput: { contribution_amount_local: '10', security_deposit_local: '5' },
      }),
    ).toEqual({ currencyType: null, contributionCents: null, depositCents: null });
  });

  it('parseRecordedInteger and firstRecorded', () => {
    expect(parseRecordedInteger('0')).toBe(0n);
    expect(parseRecordedInteger('12')).toBe(12n);
    expect(parseRecordedInteger(12)).toBe(12n);
    expect(parseRecordedInteger(1.5)).toBeNull();
    expect(parseRecordedInteger('1e3')).toBeNull();
    expect(parseRecordedInteger(undefined)).toBeNull();
    expect(firstRecorded(undefined, null, 'x', 'y')).toBe('x');
    expect(firstRecorded(undefined, null)).toBeUndefined();
  });
});
