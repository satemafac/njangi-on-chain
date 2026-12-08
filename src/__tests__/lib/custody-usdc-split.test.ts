/**
 * NJA-4810 (status truth): the contribute page showed a paid security deposit
 * as "Available for Contributions".
 *
 * On a v11 circle the deposit sits in the custody wallet's v11 deposit
 * record, and the members' deposit_balance stays 0. The contribute page
 * split the wallet's USDC by the member records alone (min(outstanding,
 * total)), so a $0.05 deposit read as $0 deposits and $0.05 available. The
 * manage page already counted the records. splitUsdcCustody is now the one
 * split both pages use. Amounts are USDC base units (6 decimals).
 */
import { splitUsdcCustody } from '@/lib/custody-wallet-balance';

const DEPOSIT = 50_000n; // 0.05 USDC
const SHARE = 100_000n; // 0.10 USDC

describe('splitUsdcCustody', () => {
  it('a v11 wallet holding only deposit records: all of it is security deposits', () => {
    // The walk's case: one 0.05 USDC deposit in the record, member records at 0.
    expect(splitUsdcCustody({ usdc: DEPOSIT, usdcDepositRecords: DEPOSIT }, 0n)).toEqual({
      total: DEPOSIT,
      deposits: DEPOSIT,
      contributions: 0n,
    });
    // Three members' deposits.
    expect(splitUsdcCustody({ usdc: 3n * DEPOSIT, usdcDepositRecords: 3n * DEPOSIT }, 0n)).toEqual({
      total: 3n * DEPOSIT,
      deposits: 3n * DEPOSIT,
      contributions: 0n,
    });
  });

  it('a legacy wallet: deposits are the members\' outstanding deposits, the rest is contributions', () => {
    expect(splitUsdcCustody({ usdc: 2n * DEPOSIT + SHARE, usdcDepositRecords: 0n }, 2n * DEPOSIT)).toEqual({
      total: 2n * DEPOSIT + SHARE,
      deposits: 2n * DEPOSIT,
      contributions: SHARE,
    });
  });

  it('a legacy wallet holding less than the members\' outstanding deposits: never more deposits than USDC', () => {
    expect(splitUsdcCustody({ usdc: 30_000n, usdcDepositRecords: 0n }, DEPOSIT)).toEqual({
      total: 30_000n,
      deposits: 30_000n,
      contributions: 0n,
    });
  });

  it('a mixed wallet: records plus the older storage\'s deposits, the rest is contributions', () => {
    // Records hold one deposit; older storage holds another deposit and a share.
    expect(splitUsdcCustody({ usdc: 2n * DEPOSIT + SHARE, usdcDepositRecords: DEPOSIT }, DEPOSIT)).toEqual({
      total: 2n * DEPOSIT + SHARE,
      deposits: 2n * DEPOSIT,
      contributions: SHARE,
    });
    // Older storage's deposits are capped at what older storage holds.
    expect(splitUsdcCustody({ usdc: DEPOSIT + 10_000n, usdcDepositRecords: DEPOSIT }, DEPOSIT)).toEqual({
      total: DEPOSIT + 10_000n,
      deposits: DEPOSIT + 10_000n,
      contributions: 0n,
    });
  });

  it('an empty wallet reads as zero of each', () => {
    expect(splitUsdcCustody({ usdc: 0n, usdcDepositRecords: 0n }, 0n)).toEqual({
      total: 0n,
      deposits: 0n,
      contributions: 0n,
    });
  });

  it('never splits into a negative part or more than the total', () => {
    const cases: Array<[bigint, bigint, bigint]> = [
      [0n, 0n, DEPOSIT],
      [DEPOSIT, 2n * DEPOSIT, 0n], // records above the total cannot happen; still capped
      [SHARE, 0n, -DEPOSIT],
      [SHARE, DEPOSIT, 10n * DEPOSIT],
    ];
    for (const [usdc, usdcDepositRecords, outstanding] of cases) {
      const split = splitUsdcCustody({ usdc, usdcDepositRecords }, outstanding);
      expect(split.total).toBe(usdc);
      expect(split.deposits >= 0n && split.contributions >= 0n).toBe(true);
      expect(split.deposits + split.contributions).toBe(usdc);
    }
  });
});
