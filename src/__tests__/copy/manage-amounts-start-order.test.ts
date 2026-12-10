/**
 * Manage, walk 3 group D:
 * - F7: the snapshot read "$0.1(0.1 USDC)" / "$0.05(0.05 USDC)". It now
 *   prints the circle page's text, "$0.10 (0.1 USDC)", through the same
 *   helper (pinnedAmountText), and the coin amount alone when the recorded
 *   dollars do not match it (never "$0 (0.1 USDC)").
 * - A greyed "Start circle" carried its reason only in a hover tooltip. One
 *   line under the button now says it.
 * - F9: the payout-order editor was drag-only. Each row has up and down
 *   buttons.
 */
import { readFileSync } from 'fs';
import path from 'path';
import { describeCircleCoinTerms, type CircleCoinTerms } from '@/lib/circle-coin-terms';
import { pinnedAmountText } from '@/lib/circle-amount-display';
import { usdcCoinTypeForNetwork } from '@/config/coin-types';
import type { V11CircleAssetPolicy } from '@/lib/v11-circle-tx';
import { startBlockedReason, type StartBlockedInput } from '@/lib/start-blocked-reason';
import { DELEGATE_SETTINGS_UNREAD } from '@/lib/start-delegate-step';
import { moveByOne } from '@/lib/rotation-move';

const read = (relative: string) => readFileSync(path.resolve(__dirname, '../..', relative), 'utf8');
const manage = read('pages/circle/[id]/manage/index.tsx');
const editor = read('components/RotationOrderList.tsx');

type Pinned = Extract<CircleCoinTerms, { status: 'pinned' }>;
function pinned(coinType: string, decimals: number, contribution: bigint, deposit: bigint): Pinned {
  const policy = {
    settlement: { coinType, decimals, contributionAmount: contribution, securityDeposit: deposit },
    assets: [],
    setAtMs: 0,
    walletId: `0x${'0b'.repeat(32)}`,
    legacyLedgerEntries: 0,
  } as V11CircleAssetPolicy;
  const terms = describeCircleCoinTerms(policy, 'testnet');
  if (terms.status !== 'pinned') throw new Error('test: expected pinned terms');
  return terms;
}

/** Manage's CurrencyDisplay inputs: dollars as a number, cents rounded back. */
function manageText(terms: Pinned, coin: 'contribution' | 'deposit', usd: number, currencyType = 'USD') {
  const cents = Number.isFinite(usd) ? BigInt(Math.round(usd * 100)) : null;
  return pinnedAmountText(terms, coin, {
    currencyType,
    contributionCents: coin === 'contribution' ? cents : null,
    depositCents: coin === 'deposit' ? cents : null,
  });
}

describe('F7: the snapshot amounts read like the circle page', () => {
  const usdcCircle = pinned(usdcCoinTypeForNetwork('testnet'), 6, 100_000n, 50_000n);

  it('prints cents and a space before the coin', () => {
    expect(manageText(usdcCircle, 'contribution', 0.1)).toBe('$0.10 (0.1 USDC)');
    expect(manageText(usdcCircle, 'deposit', 0.05)).toBe('$0.05 (0.05 USDC)');
  });

  it('shows the coin amount alone when the dollars did not read or do not match', () => {
    expect(manageText(usdcCircle, 'contribution', 0)).toBe('0.1 USDC');
    expect(manageText(usdcCircle, 'contribution', 0.2)).toBe('0.1 USDC');
    expect(manageText(usdcCircle, 'contribution', 0.1, 'XAF')).toBe('0.1 USDC');
  });

  it('the page uses that helper, not its own "$0.1" formatter, for a pinned circle', () => {
    expect(manage).toContain('const shown = pinnedAmountText(coinTerms, coin, {');
    expect(manage).toContain('return <span className={className}>{shown ?? UNSUPPORTED_COIN_LABEL}</span>;');
    expect(manage).not.toContain('{pinnedLabel && <span className="text-gray-500 ml-1">({pinnedLabel})</span>}');
  });
});

describe('the greyed Start button says why', () => {
  const ready: StartBlockedInput = {
    checking: false,
    unread: false,
    delegateBoxShown: false,
    currentMembers: 3,
    delegateMissing: false,
    allDepositsPaid: true,
    rotationSet: true,
    migration: 'settled',
  };

  it('says nothing when nothing blocks the start', () => {
    expect(startBlockedReason(ready)).toBeNull();
  });

  it('gives one line for each reason, in the order the button checks them', () => {
    expect(startBlockedReason({ ...ready, checking: true })).toBe(DELEGATE_SETTINGS_UNREAD.checking);
    expect(startBlockedReason({ ...ready, unread: true })).toBe(DELEGATE_SETTINGS_UNREAD.short);
    expect(startBlockedReason({ ...ready, currentMembers: 2, allDepositsPaid: false })).toBe(
      'You need at least 3 members to start (you have 2 now).',
    );
    expect(startBlockedReason({ ...ready, delegateMissing: true })).toBe('Choose a delegate before you start the circle.');
    expect(startBlockedReason({ ...ready, allDepositsPaid: false, rotationSet: false })).toBe(
      'Every member must pay their security deposit before you start.',
    );
    expect(startBlockedReason({ ...ready, rotationSet: false })).toBe(
      'Set the rotation order for every member before you start.',
    );
    expect(startBlockedReason({ ...ready, migration: 'pending' })).toBe(
      'Every member must confirm where this circle currently stands before it can start.',
    );
    expect(startBlockedReason({ ...ready, migration: 'order-changed' })).toBe(
      'The payout order changed after members confirmed it. Open Circle history above to record it again.',
    );
  });

  it('does not repeat the delegate box that already shows above the button', () => {
    expect(startBlockedReason({ ...ready, unread: true, delegateBoxShown: true })).toBeNull();
    expect(startBlockedReason({ ...ready, delegateMissing: true, delegateBoxShown: true })).toBeNull();
    // Other reasons still show beside the box.
    expect(startBlockedReason({ ...ready, delegateBoxShown: true, allDepositsPaid: false })).toBe(
      'Every member must pay their security deposit before you start.',
    );
  });

  it('the page shows the line under the button, only while Start is off', () => {
    expect(manage).toContain("circle && !circle.isActive && !canActivate\n      ? startBlockedReason({");
    expect(manage).toContain('<p className="mt-2 text-sm text-slate-600" data-testid="start-blocked-reason">');
  });
});

describe('F9: the payout-order editor works without dragging', () => {
  it('moves one place up or down, and not past either end', () => {
    expect(moveByOne(['a', 'b', 'c'], 1, -1)).toEqual(['b', 'a', 'c']);
    expect(moveByOne(['a', 'b', 'c'], 1, 1)).toEqual(['a', 'c', 'b']);
    expect(moveByOne(['a', 'b', 'c'], 0, -1)).toEqual(['a', 'b', 'c']);
    expect(moveByOne(['a', 'b', 'c'], 2, 1)).toEqual(['a', 'b', 'c']);
  });

  it('does not change the list it was given', () => {
    const list = ['a', 'b'];
    moveByOne(list, 0, 1);
    expect(list).toEqual(['a', 'b']);
  });

  it('each row has labelled up and down buttons, off at the ends', () => {
    expect(editor).toContain('onClick={() => onMove(index, -1)}');
    expect(editor).toContain('disabled={index === 0}');
    expect(editor).toContain('onClick={() => onMove(index, 1)}');
    expect(editor).toContain('disabled={index === count - 1}');
    expect(editor).toContain('aria-label={`Move ${label.primary} up to position ${index}`}');
    expect(editor).toContain('aria-label={`Move ${label.primary} down to position ${index + 2}`}');
    expect(editor).toContain('onMove={handleMove}');
    expect(editor).toContain('Drag members, or use the up and down arrows,');
  });
});
