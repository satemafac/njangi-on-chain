/**
 * NJA-5390 (review): the contribute page tells the Add funds guide what is
 * due: the payment it asks for (the deposit until it is paid, then the
 * share), or "unknown" / "none". Never nothing at all: that is the
 * dashboard's mode, where the guide calls any rise "funded", so an amount
 * due that was not read would read as funded.
 *
 * The page is too large to mount here, so these guards read its source, as
 * contribute-funding-without-ramps.test.ts does. How the guide handles each
 * answer is unit-tested in receive-funds-modal-amount-unknown.test.ts.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const SOURCE = readFileSync(join(process.cwd(), 'src/pages/circle/[id]/contribute/index.tsx'), 'utf8');

describe('contribute page: what the Add funds guide is told is due', () => {
  it('passes it, and refreshes the page when the balance covers it', () => {
    expect(SOURCE).toMatch(
      /<ReceiveFundsModal\s+isOpen=\{isReceiveOpen\}[^/]*?amountDue=\{addFundsAmountDue\}\s+onCovered=\{handleFundsArrived\}\s*\/>/,
    );
  });

  it('computes it from the page’s own reads', () => {
    expect(SOURCE).toMatch(
      /const addFundsAmountDue = addFundsAmountDueFor\(\{[\s\S]*?terms: coinTerms,[\s\S]*?depositStatusUnreadable,[\s\S]*?depositPaid: userDepositPaid,[\s\S]*?\}\);/,
    );
  });

  it('says unknown, never no amount, when what is due was not read or does not check out', () => {
    expect(SOURCE).toMatch(
      /if \(!input\.circleRead \|\| !input\.walletRead \|\| input\.depositStatusUnreadable\) return \{ status: 'unknown' \};/,
    );
    expect(SOURCE).toMatch(/if \(terms\.status !== 'pinned'\) return \{ status: 'unknown' \};/);
    expect(SOURCE).toMatch(/return baseUnits === null \? \{ status: 'unknown' \} : \{ symbol, baseUnits, purpose \};/);
  });

  it('says nothing is due exactly when the payment tile names no amount', () => {
    // One decision for the tile and the guide: the round's recipient, deposit
    // paid, pays nothing into their own round.
    expect(SOURCE).toContain('tileNamesNoPayment: mobilePaymentAmountLabel === null,');
    expect(SOURCE).toMatch(/if \(input\.tileNamesNoPayment\) return \{ status: 'none' \};/);
  });

  it('reads the same wallet total Pay checks: coins plus the address balance', () => {
    expect(SOURCE).toContain("import { walletTotalBalance } from '@/lib/address-balance';");
    expect(SOURCE).toContain('return { SUI: walletTotalBalance(suiBalance), USDC: walletTotalBalance(usdcBalance) };');
  });

  it('names the deposit as the deposit until it is paid', () => {
    expect(SOURCE).toMatch(/const purpose: 'share' \| 'deposit' = input\.depositPaid \? 'share' : 'deposit';/);
  });
});
