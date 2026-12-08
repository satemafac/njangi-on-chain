/**
 * NJA-4810 (status truth): the contribute page and the manage page show the
 * same custody wallet's USDC split, so they must compute it the same way.
 * Source-level (jest runs in node with no .tsx rendering); the split itself
 * is covered in src/__tests__/lib/custody-usdc-split.test.ts.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

const read = (path: string) => stripComments(readFileSync(join(process.cwd(), 'src', path), 'utf8'));
const contributePage = read('pages/circle/[id]/contribute/index.tsx');
const managePage = read('pages/circle/[id]/manage/index.tsx');

describe('custody USDC split: one helper on both pages', () => {
  it('both pages split the wallet\'s USDC with splitUsdcCustody', () => {
    expect(contributePage).toContain('const usdcSplit = splitUsdcCustody(custodyBalances, outstandingDepositRaw);');
    expect(managePage).toContain('const usdcSplit = splitUsdcCustody(balances, outstandingDepositRaw);');
  });

  it('the contribute page no longer splits by the member records alone', () => {
    expect(contributePage).not.toMatch(/Math\.min\(\s*toDisplayAmount\(outstandingDepositRaw/);
    expect(contributePage).toContain('const newSecurityDepositBalance = toDisplayAmount(usdcSplit.deposits,');
    expect(contributePage).toContain('const newContributionBalance = toDisplayAmount(usdcSplit.contributions,');
  });

  it('the manage page keeps no split of its own', () => {
    expect(managePage).not.toMatch(/usdcRecordDeposits|usdcOlderStorage/);
  });

  it('a failed read on the contribute page leaves the split unknown, not zero', () => {
    const fetchStart = contributePage.indexOf('const fetchCustodyWalletBalance = async () => {');
    const fetchBody = contributePage.slice(fetchStart, contributePage.indexOf('const handleDirectUsdcDeposit', fetchStart));
    const catchBlock = fetchBody.slice(fetchBody.indexOf('} catch (error) {'));
    expect(catchBlock).toContain('setCustodyStablecoinBalance(null);');
    expect(catchBlock).toContain('setSecurityDepositBalance(null);');
    expect(catchBlock).toContain('setContributionBalance(null);');
  });
});
