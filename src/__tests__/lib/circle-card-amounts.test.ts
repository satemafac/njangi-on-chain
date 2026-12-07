/**
 * What the dashboard's circle cards show for a circle's contribution and
 * deposit, run as behaviour: circle-card-amounts.ts, with pinned terms built
 * by describeCircleCoinTerms from a policy, as readCircleCoinTerms builds
 * them. Every network read is stubbed.
 *
 * Defect: the cards printed "$0.1 (0.000 SUI)" for a USDC circle. They
 * labelled every circle's amount SUI, scaled it by 1e9 whatever its coin,
 * and defaulted a missing recorded amount to "$0" and a missing currency to
 * USD. The rule now is the circle page's (circle-amount-display.ts): the
 * amount in the circle's own coin, a dollar figure beside it only when it
 * agrees, and nothing not read shown as 0.
 */
import { describeCircleCoinTerms, type CircleCoinTerms } from '@/lib/circle-coin-terms';
import {
  circleAmountView,
  readCircleCoinTerms,
  readStoredCircleAmounts,
  storeCircleAmounts,
} from '@/lib/circle-card-amounts';
import type { RecordedCircleAmounts } from '@/lib/circle-amount-display';
import { UNSUPPORTED_COIN_LABEL } from '@/lib/supported-coins';
import { usdcCoinTypeForNetwork } from '@/config/coin-types';
import type { V11CircleAssetPolicy } from '@/lib/v11-circle-tx';

const USDC = usdcCoinTypeForNetwork('testnet');
const SUI = '0x2::sui::SUI';
const CIRCLE_ID = `0x${'7d'.repeat(32)}`;

/** A circle's pinned terms, as readCircleCoinTerms describes them. */
function pinned(coinType: string, decimals: number, contribution: bigint, deposit: bigint): CircleCoinTerms {
  const policy = {
    settlement: { coinType, decimals, contributionAmount: contribution, securityDeposit: deposit },
    assets: [],
    setAtMs: 0,
    walletId: `0x${'0a'.repeat(32)}`,
    legacyLedgerEntries: 0,
  } as V11CircleAssetPolicy;
  return describeCircleCoinTerms(policy, 'testnet');
}

const recordedUsd: RecordedCircleAmounts = { currencyType: 'USD', contributionCents: 10n, depositCents: 5n };
const notRecorded: RecordedCircleAmounts = { currencyType: null, contributionCents: null, depositCents: null };

/** A stand-in for the dashboard's formatCurrency, so the test sees what it was asked. */
const formatRecorded = (amount: number, currencyType: string) => `${currencyType} ${amount}`;

const text = (
  terms: CircleCoinTerms | undefined,
  which: 'contribution' | 'deposit',
  recorded: RecordedCircleAmounts,
): string => {
  const view = circleAmountView(terms, which, recorded, formatRecorded);
  if (view.kind !== 'text') throw new Error(`test: expected text, got ${view.kind}`);
  return view.text;
};

describe('circleAmountView: a pinned circle in its own coin', () => {
  it('a USDC circle whose recorded dollars agree: the dollar figure, then the coin amount', () => {
    const terms = pinned(USDC, 6, 100_000n, 50_000n);
    expect(text(terms, 'contribution', recordedUsd)).toBe('$0.10 (0.1 USDC)');
    expect(text(terms, 'deposit', recordedUsd)).toBe('$0.05 (0.05 USDC)');
  });

  it('a USDC circle with no recorded amount, or one that disagrees: the coin amount alone', () => {
    const terms = pinned(USDC, 6, 100_000n, 50_000n);
    expect(text(terms, 'contribution', notRecorded)).toBe('0.1 USDC');
    expect(
      text(terms, 'contribution', { currencyType: 'USD', contributionCents: 25n, depositCents: 5n }),
    ).toBe('0.1 USDC');
    expect(
      text(terms, 'contribution', { currencyType: 'XAF', contributionCents: 10n, depositCents: 5n }),
    ).toBe('0.1 USDC');
  });

  it('a SUI circle: the SUI amount alone, never a dollar figure', () => {
    const terms = pinned(SUI, 9, 100_000_000n, 50_000_000n);
    expect(text(terms, 'contribution', recordedUsd)).toBe('0.1 SUI');
    expect(text(terms, 'deposit', recordedUsd)).toBe('0.05 SUI');
  });

  it('a coin the app does not support says so', () => {
    const terms = pinned(`0x${'ab'.repeat(32)}::other::OTHER`, 6, 100_000n, 50_000n);
    expect(text(terms, 'contribution', recordedUsd)).toBe(UNSUPPORTED_COIN_LABEL);
  });

  it('never labels a USDC circle SUI, and never prints 0.000 or $0.00', () => {
    const terms = pinned(USDC, 6, 100_000n, 50_000n);
    for (const recorded of [recordedUsd, notRecorded]) {
      for (const which of ['contribution', 'deposit'] as const) {
        const shown = text(terms, which, recorded);
        expect(shown).not.toMatch(/SUI/);
        expect(shown).not.toMatch(/0\.000/);
        expect(shown).not.toMatch(/\$0\.00/);
      }
    }
  });
});

describe('circleAmountView: a circle from before v11, and reads not finished', () => {
  it('an unpinned circle shows its recorded amount in its own currency', () => {
    expect(text({ status: 'unpinned' }, 'contribution', recordedUsd)).toBe('USD 0.1');
    expect(text({ status: 'unpinned' }, 'deposit', recordedUsd)).toBe('USD 0.05');
    expect(
      text({ status: 'unpinned' }, 'contribution', { currencyType: 'XAF', contributionCents: 500_000n, depositCents: null }),
    ).toBe('XAF 5000');
  });

  it('an unpinned circle whose amount or currency was not read is Unknown, not 0 or USD', () => {
    expect(text({ status: 'unpinned' }, 'contribution', notRecorded)).toBe('Unknown');
    expect(
      text({ status: 'unpinned' }, 'deposit', { currencyType: null, contributionCents: 10n, depositCents: 5n }),
    ).toBe('Unknown');
    expect(
      text({ status: 'unpinned' }, 'deposit', { currencyType: 'USD', contributionCents: 10n, depositCents: null }),
    ).toBe('Unknown');
  });

  it('terms not read yet are loading; terms that could not be read are unreadable', () => {
    expect(circleAmountView(undefined, 'contribution', recordedUsd, formatRecorded)).toEqual({ kind: 'loading' });
    expect(circleAmountView({ status: 'loading' }, 'contribution', recordedUsd, formatRecorded)).toEqual({
      kind: 'loading',
    });
    expect(circleAmountView({ status: 'unknown' }, 'deposit', recordedUsd, formatRecorded)).toEqual({
      kind: 'unreadable',
    });
  });
});

describe('stored recorded amounts (the dashboard caches circles as JSON)', () => {
  it('survive JSON, which has no bigint', () => {
    const stored = storeCircleAmounts(recordedUsd);
    const roundTrip = JSON.parse(JSON.stringify(stored));
    expect(readStoredCircleAmounts(roundTrip)).toEqual(recordedUsd);
    expect(readStoredCircleAmounts(JSON.parse(JSON.stringify(storeCircleAmounts(notRecorded))))).toEqual(notRecorded);
  });

  it('a circle cached before they were stored, or a malformed entry, reads as not recorded', () => {
    expect(readStoredCircleAmounts(undefined)).toEqual(notRecorded);
    expect(readStoredCircleAmounts(null)).toEqual(notRecorded);
    expect(readStoredCircleAmounts('USD')).toEqual(notRecorded);
    expect(
      readStoredCircleAmounts({ currencyType: '', contributionCents: '-1', depositCents: '0.5' }),
    ).toEqual(notRecorded);
  });
});

describe('readCircleCoinTerms (stubbed client)', () => {
  let warn: jest.SpyInstance;
  beforeEach(() => {
    warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => warn.mockRestore());

  it('a circle with no asset policy is unpinned', async () => {
    const client = {
      getDynamicFields: jest.fn(async () => ({ data: [], hasNextPage: false, nextCursor: null })),
      getObject: jest.fn(),
    };
    await expect(readCircleCoinTerms(client as never, CIRCLE_ID, 'testnet')).resolves.toEqual({
      status: 'unpinned',
    });
    expect(client.getObject).not.toHaveBeenCalled();
  });

  it('a failed read is unknown, never unpinned, and does not throw', async () => {
    const client = {
      getDynamicFields: jest.fn(async () => {
        throw new Error('network down');
      }),
      getObject: jest.fn(),
    };
    await expect(readCircleCoinTerms(client as never, CIRCLE_ID, 'testnet')).resolves.toEqual({
      status: 'unknown',
    });
  });

  it('a policy that does not parse is unknown', async () => {
    const client = {
      getDynamicFields: jest.fn(async () => ({
        data: [{ name: { type: '0x1::njangi_circles::AssetPolicyKey' }, objectId: `0x${'0c'.repeat(32)}` }],
        hasNextPage: false,
        nextCursor: null,
      })),
      getObject: jest.fn(async () => ({ data: { content: { dataType: 'moveObject', fields: { value: 'junk' } } } })),
    };
    await expect(readCircleCoinTerms(client as never, CIRCLE_ID, 'testnet')).resolves.toEqual({
      status: 'unknown',
    });
  });
});
