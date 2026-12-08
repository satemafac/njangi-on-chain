// wallet-balance-headline.ts — The contribute page's "Your balance" figure.
//
// The headline used to be the wallet's TOTAL value converted into SUI at
// today's price: a wallet holding SUI and USDC read as one SUI figure with a
// dollar estimate, so a 0.2 USDC payout showed up as a rise in SUI.
//
// Nothing here converts one coin into another. The headline is the circle's
// own coin, in that coin. The other coin gets its own smaller line that says
// what it is for. No price estimate stands in for a balance.
//
// Amounts are never rounded up: USDC shows every decimal it has (six at most,
// trailing zeros trimmed to two), and SUI is cut, not rounded, at four. A
// balance that could not be read is null in and null out, so callers can say
// "Couldn't check" instead of showing 0.

export type CircleCoin = 'SUI' | 'USDC';

const COIN_DECIMALS: Record<CircleCoin, number> = { SUI: 9, USDC: 6 };
const SHOWN_DECIMALS: Record<CircleCoin, number> = { SUI: 4, USDC: 6 };

/** Base units from a display amount the page read as `raw / 10^decimals`. */
function toBaseUnits(amount: number, decimals: number): bigint | null {
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0) return null;
  const scaled = Math.round(amount * 10 ** decimals);
  return Number.isSafeInteger(scaled) ? BigInt(scaled) : null;
}

function groupThousands(whole: bigint): string {
  return whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * "0.4125 USDC", "1,234.50 USDC", "3.1416 SUI". Never more than the wallet
 * holds: SUI past four decimals is cut, and a positive amount too small to
 * show reads "less than 0.0001 SUI", never "0.00". Null for an amount that is
 * not a readable balance (negative, NaN, too large to be exact).
 */
export function formatCoinAmount(amount: number, coin: CircleCoin): string | null {
  const decimals = COIN_DECIMALS[coin];
  const shown = SHOWN_DECIMALS[coin];
  const base = toBaseUnits(amount, decimals);
  if (base === null) return null;

  const unit = 10n ** BigInt(decimals);
  const whole = base / unit;
  const fractionShown = (base % unit) / 10n ** BigInt(decimals - shown);

  if (base > 0n && whole === 0n && fractionShown === 0n) {
    return `less than 0.${'0'.repeat(shown - 1)}1 ${coin}`;
  }

  let fraction = fractionShown.toString().padStart(shown, '0').replace(/0+$/, '');
  if (fraction.length < 2) fraction = fraction.padEnd(2, '0');
  return `${groupThousands(whole)}.${fraction} ${coin}`;
}

export interface WalletBalanceLines {
  /** The circle's own coin, in that coin. Null when it could not be read. */
  headline: string | null;
  /** The other coin on its own line, saying what it is for. Null: show no line. */
  otherCoin: string | null;
}

/**
 * The balance a member sees on the contribute page.
 *
 * - USDC circle: the headline is the USDC balance; SUI gets "… SUI for
 *   network fees" (shown even at 0, since that is worth knowing).
 * - SUI circle: the headline is the SUI balance; USDC, when there is any,
 *   gets "… USDC also in your wallet".
 *
 * `sui` and `usdc` are the wallet's balances in whole coins, or null when the
 * read failed. A failed read of the other coin says so on its line.
 */
export function walletBalanceLines(input: {
  circleCoin: CircleCoin;
  sui: number | null;
  usdc: number | null;
}): WalletBalanceLines {
  const { circleCoin, sui, usdc } = input;
  const own = circleCoin === 'USDC' ? usdc : sui;
  const headline = own === null ? null : formatCoinAmount(own, circleCoin);

  if (circleCoin === 'USDC') {
    const suiText = sui === null ? null : formatCoinAmount(sui, 'SUI');
    return {
      headline,
      otherCoin: suiText === null ? "SUI for network fees: couldn't check" : `${suiText} for network fees`,
    };
  }

  if (usdc === null) return { headline, otherCoin: "USDC: couldn't check" };
  const usdcText = formatCoinAmount(usdc, 'USDC');
  if (usdcText === null) return { headline, otherCoin: "USDC: couldn't check" };
  return { headline, otherCoin: usdc > 0 ? `${usdcText} also in your wallet` : null };
}
