// addFundsGuideCoin (circle-coin-terms.ts): the coin the contribute page's
// Add funds guide names, so it says "Send only USDC" in a USDC circle rather
// than "USDC or SUI". Synthetic coin types only.

import { readFileSync } from 'fs';
import { join } from 'path';
import { addFundsGuideCoin, type CircleCoinTerms } from '@/lib/circle-coin-terms';

const pinned = (symbol: string | null): CircleCoinTerms => ({
  status: 'pinned',
  coinType: `0x${'ab'.repeat(32)}::coin::COIN`,
  symbol,
  contributionLabel: null,
  depositLabel: null,
  contributionAmount: '1000000',
  securityDeposit: '1000000',
  decimals: 6,
} as unknown as CircleCoinTerms);

describe('addFundsGuideCoin', () => {
  it('names a pinned circle’s coin, whatever its SUI/USDC mode says', () => {
    expect(addFundsGuideCoin(pinned('USDC'), true)).toBe('USDC');
    expect(addFundsGuideCoin(pinned('SUI'), false)).toBe('SUI');
    expect(addFundsGuideCoin(pinned('USDC'), null)).toBe('USDC');
  });

  it('names neither coin for a pinned coin the app does not support', () => {
    expect(addFundsGuideCoin(pinned(null), false)).toBeUndefined();
    expect(addFundsGuideCoin(pinned('USDT'), false)).toBeUndefined();
  });

  it('names an older circle’s coin from its SUI/USDC mode once the circle is read', () => {
    expect(addFundsGuideCoin({ status: 'unpinned' }, true)).toBe('SUI');
    expect(addFundsGuideCoin({ status: 'unpinned' }, false)).toBe('USDC');
    expect(addFundsGuideCoin({ status: 'unpinned' }, null)).toBeUndefined();
  });

  it('names both coins while the terms load or when they could not be read', () => {
    for (const settlesInSui of [true, false, null]) {
      expect(addFundsGuideCoin({ status: 'loading' }, settlesInSui)).toBeUndefined();
      expect(addFundsGuideCoin({ status: 'unknown' }, settlesInSui)).toBeUndefined();
    }
  });
});

describe('the contribute page’s Add funds sheet', () => {
  it('passes the circle’s coin, after the five attributes the sheet already had', () => {
    const page = readFileSync(join(process.cwd(), 'src/pages/circle/[id]/contribute/index.tsx'), 'utf8');
    const mount = page.slice(page.indexOf('<ReceiveFundsModal'), page.indexOf('/>', page.indexOf('<ReceiveFundsModal')));
    expect(mount).toContain(
      'coin={addFundsGuideCoin(coinTerms, circle ? Boolean(circle.autoSwapEnabled) : null)}',
    );
    expect(mount.indexOf('isOpen=')).toBeLessThan(mount.indexOf('onClose='));
    expect(mount.indexOf('onArrived=')).toBeLessThan(mount.indexOf('coin='));
  });
});
