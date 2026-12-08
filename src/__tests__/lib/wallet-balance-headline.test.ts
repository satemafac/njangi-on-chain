import { formatCoinAmount, walletBalanceLines } from '@/lib/wallet-balance-headline';

// Synthetic balances.
const SUI = 3.1416;
const USDC = 0.4125;

describe('walletBalanceLines: the headline is the circle coin, in that coin', () => {
  it('a USDC circle leads with USDC and gives SUI its own line for network fees', () => {
    expect(walletBalanceLines({ circleCoin: 'USDC', sui: SUI, usdc: USDC })).toEqual({
      headline: '0.4125 USDC',
      otherCoin: '3.1416 SUI for network fees',
    });
  });

  it('a SUI circle leads with SUI and gives USDC its own line', () => {
    expect(walletBalanceLines({ circleCoin: 'SUI', sui: SUI, usdc: USDC })).toEqual({
      headline: '3.1416 SUI',
      otherCoin: '0.4125 USDC also in your wallet',
    });
  });

  it('never converts one coin into another or shows a price estimate', () => {
    for (const circleCoin of ['USDC', 'SUI'] as const) {
      const lines = walletBalanceLines({ circleCoin, sui: SUI, usdc: USDC });
      const text = `${lines.headline} ${lines.otherCoin}`;
      expect(text).not.toMatch(/≈|\$|~/);
      // The old headline: the total converted into SUI.
      if (circleCoin === 'USDC') expect(lines.headline).not.toContain('SUI');
    }
  });

  it('a 0.2 USDC payout moves the USDC headline by 0.2 and leaves the SUI line alone', () => {
    const before = walletBalanceLines({ circleCoin: 'USDC', sui: SUI, usdc: 0.2125 });
    const after = walletBalanceLines({ circleCoin: 'USDC', sui: SUI, usdc: 0.4125 });
    expect(before.headline).toBe('0.2125 USDC');
    expect(after.headline).toBe('0.4125 USDC');
    expect(after.otherCoin).toBe(before.otherCoin);
  });

  it('a failed read of the circle coin is unknown, never 0', () => {
    expect(walletBalanceLines({ circleCoin: 'USDC', sui: SUI, usdc: null }).headline).toBeNull();
    expect(walletBalanceLines({ circleCoin: 'SUI', sui: null, usdc: USDC }).headline).toBeNull();
  });

  it("a failed read of the other coin says it couldn't be checked", () => {
    expect(walletBalanceLines({ circleCoin: 'USDC', sui: null, usdc: USDC }).otherCoin).toBe(
      "SUI for network fees: couldn't check",
    );
    expect(walletBalanceLines({ circleCoin: 'SUI', sui: SUI, usdc: null }).otherCoin).toBe("USDC: couldn't check");
  });

  it('a USDC circle still shows 0 SUI for fees; a SUI circle with no USDC shows no USDC line', () => {
    expect(walletBalanceLines({ circleCoin: 'USDC', sui: 0, usdc: USDC }).otherCoin).toBe('0.00 SUI for network fees');
    expect(walletBalanceLines({ circleCoin: 'SUI', sui: SUI, usdc: 0 }).otherCoin).toBeNull();
  });
});

describe('formatCoinAmount: never more than the wallet holds', () => {
  it('shows every USDC decimal, trailing zeros trimmed to two', () => {
    expect(formatCoinAmount(0.4125, 'USDC')).toBe('0.4125 USDC');
    expect(formatCoinAmount(0.412512, 'USDC')).toBe('0.412512 USDC');
    expect(formatCoinAmount(0.2, 'USDC')).toBe('0.20 USDC');
    expect(formatCoinAmount(1, 'USDC')).toBe('1.00 USDC');
    expect(formatCoinAmount(0, 'USDC')).toBe('0.00 USDC');
  });

  it('cuts SUI at four decimals instead of rounding up', () => {
    expect(formatCoinAmount(3.14169, 'SUI')).toBe('3.1416 SUI');
    expect(formatCoinAmount(0.999999999, 'SUI')).toBe('0.9999 SUI');
    expect(formatCoinAmount(2, 'SUI')).toBe('2.00 SUI');
  });

  it('says "less than" for a positive amount too small to show', () => {
    expect(formatCoinAmount(0.00000001, 'SUI')).toBe('less than 0.0001 SUI');
    expect(formatCoinAmount(0.000001, 'USDC')).toBe('0.000001 USDC');
  });

  it('formats whole cents as the contribute page shows them (two decimals, grouped)', () => {
    expect(formatCoinAmount(5 / 100, 'USDC')).toBe('0.05 USDC');
    expect(formatCoinAmount(10 / 100, 'USDC')).toBe('0.10 USDC');
    expect(formatCoinAmount(123450 / 100, 'USDC')).toBe('1,234.50 USDC');
  });

  it('groups thousands', () => {
    expect(formatCoinAmount(1234.5, 'USDC')).toBe('1,234.50 USDC');
    expect(formatCoinAmount(1234567.891, 'SUI')).toBe('1,234,567.891 SUI');
  });

  it('reads back exact amounts that floats would round, such as 0.29 and 0.57', () => {
    expect(formatCoinAmount(0.29, 'USDC')).toBe('0.29 USDC');
    expect(formatCoinAmount(0.57, 'SUI')).toBe('0.57 SUI');
    expect(formatCoinAmount(Number(3141600000n) / 1e9, 'SUI')).toBe('3.1416 SUI');
  });

  it('returns null for something that is not a balance', () => {
    expect(formatCoinAmount(-1, 'USDC')).toBeNull();
    expect(formatCoinAmount(Number.NaN, 'SUI')).toBeNull();
    expect(formatCoinAmount(Number.POSITIVE_INFINITY, 'SUI')).toBeNull();
  });
});
