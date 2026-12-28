/**
 * W15 (phone re-walk, 375 px): the contribute page's money words.
 *
 * The page is too large to mount here (jest runs in node with no .tsx
 * rendering), so these guards read its source with comments stripped. The
 * headline itself is unit-tested in src/__tests__/lib/wallet-balance-headline.test.ts.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

const PAGE = stripComments(
  readFileSync(join(process.cwd(), 'src/pages/circle/[id]/contribute/index.tsx'), 'utf8'),
);

describe('W15: the balance headline is the circle coin, in that coin', () => {
  it('builds the headline with walletBalanceLines from the circle coin and both raw balances', () => {
    expect(PAGE).toMatch(
      /const walletBalance = walletBalanceLines\(\{\s*circleCoin: circleModeLabel,\s*sui: userBalance,\s*usdc: userUsdcBalance,\s*\}\);/,
    );
    expect(PAGE).toContain('{walletBalance.headline ?? "Couldn\'t check"}');
    expect(PAGE).toContain('{walletBalance.otherCoin}');
  });

  it('no longer converts the wallet into SUI at today\'s price', () => {
    expect(PAGE).not.toContain('totalSuiEquivalentDisplay');
    expect(PAGE).not.toMatch(/userUsdcBalance\s*\/\s*suiPrice/);
  });

  it('shows loading until the first read, then the reading or "Couldn\'t check", never 0', () => {
    expect(PAGE).toMatch(/\{fetchingBalance \|\| !walletBalancesRead \? \(/);
    expect(PAGE).toMatch(/finally \{\s*setFetchingBalance\(false\);\s*setWalletBalancesRead\(true\);\s*\}/);
  });
});

describe('W15 item 2: the circle wallet section speaks plainly', () => {
  it('heads the section with the money in this circle\'s wallet', () => {
    expect(PAGE).toContain('Money in this circle&apos;s wallet');
    expect(PAGE).toContain('What each member pays, and the money in this circle&apos;s wallet.');
  });

  it('drops the custody wording from this section and the wallet-loading notice', () => {
    expect(PAGE).not.toContain('Custody Wallet Balances');
    expect(PAGE).not.toContain('Custody Balances');
    expect(PAGE).not.toContain('live custody balances');
    expect(PAGE).not.toContain('Could not fetch custody wallet balances.');
    expect(PAGE).not.toContain('custody wallet finishes loading');
  });

  it('a failed wallet read says it could not be read', () => {
    expect(PAGE).toContain('Couldn&apos;t read this circle&apos;s wallet just now.');
  });
});

describe('W15 item 3: the circle coin is said plainly, with no mode switch', () => {
  it('drops the "Token Mode" tile and its switch', () => {
    expect(PAGE).not.toContain('Token Mode');
    expect(PAGE).not.toContain('routes active-cycle payments');
    expect(PAGE).not.toContain('Circle mode:');
    expect(PAGE).not.toContain('Selected payment:');
    // The coin follows the circle alone; nothing on the page switches it.
    expect(PAGE.match(/setCurrencyTabIndex\(/g)).toHaveLength(1);
    expect(PAGE).toMatch(/setCurrencyTabIndex\(isSuiCircleModeEnabled \? 1 : 0\);/);
  });

  it('says "Pays in" wherever the page named a mode', () => {
    expect(PAGE).not.toMatch(/>Mode \{circleModeLabel\}</);
    expect(PAGE).not.toContain('Selected Mode');
    expect(PAGE).not.toContain('modes allowed by the circle admin');
    expect(PAGE.match(/Pays in \{circleModeLabel\}/g)).toHaveLength(1);
    expect(PAGE).toContain('Every deposit and share in this circle is in {circleModeLabel}.');
  });

  it('names the deposit step for what it is', () => {
    expect(PAGE).toContain('Pay Your Security Deposit');
    expect(PAGE).toContain('Pay your security deposit here, in {circleModeLabel}.');
    expect(PAGE).not.toContain('choose the allowed token mode');
  });
});

describe('W15 item 4: no lap count shown as the round', () => {
  it('drops the "Cycle N" tiles; the round panel shows the circle-wide round number', () => {
    expect(PAGE).not.toContain('cycleSummaryLabel');
    expect(PAGE).not.toContain('cycleSummaryDetail');
    expect(PAGE).not.toMatch(/`Cycle \$\{currentCycle\}`/);
    expect(PAGE).not.toMatch(/>\s*Cycle\s*</);
    expect(PAGE).not.toContain('Required per active cycle.');
  });

  it('keeps the phone snapshot a full grid without the cycle tile', () => {
    // The redesign dropped the phone snapshot and the tile grid with it: one
    // "What you pay" list serves every width, still with no cycle tile.
    expect(PAGE).not.toContain('Payment Snapshot');
    expect(PAGE).not.toContain('mobileWorkspaceButtonClass');
    expect(PAGE).toContain('<Section title="What you pay">');
  });
});

describe('W15 item 5: the USDC payment card says it plainly', () => {
  it('says the member has enough USDC for the deposit, with the exact amount', () => {
    expect(PAGE).toContain('You have enough USDC to pay your security deposit.');
    expect(PAGE).toMatch(/const userUsdcBalanceText = userUsdcBalance === null \? null : formatCoinAmount\(userUsdcBalance, 'USDC'\);/);
    expect(PAGE).toContain('Your wallet holds <span className="font-medium">{userUsdcBalanceText}</span>.');
  });

  it('drops the ungrammatical line and its rounded local-currency estimate', () => {
    expect(PAGE).not.toContain('directly deposit');
    expect(PAGE).not.toContain('without swapping SUI');
    expect(PAGE).not.toContain('convertedUserUsdcBalanceDisplay');
  });
});

describe('W15 item 7: money figures read whole at 375 px', () => {
  it('USDC amounts carry the coin name, not a dollar sign as well', () => {
    // The whole helper, pinned: cents to USDC through formatCoinAmount (two
    // decimals at least, thousands grouped, no "$": unit-tested), with no
    // dollar formatter and no price conversion anywhere in it.
    const helper = PAGE.match(/const formatUsdCentsAsUsdc = [\s\S]*?\n\};/)?.[0];
    expect(helper).toBe(
      [
        'const formatUsdCentsAsUsdc = (usdCents: number): string => {',
        '  const cents = Number.isFinite(usdCents) ? usdCents : 0;',
        "  return formatCoinAmount(cents / 100, 'USDC') ?? '-';",
        '};',
      ].join('\n'),
    );
    expect(helper).not.toContain('$');
    expect(helper).not.toMatch(/\bformatUSD\(|\bformatCurrency\(|price|\bSUI\b/i);
    expect(PAGE).not.toContain('return `${formatUSD(cents / 100)} USDC`;');
  });

  it('local amounts keep their currency\'s digits ("$0.10", not "$0.1")', () => {
    expect(PAGE).not.toMatch(/minimumFractionDigits: 0,/);
  });

  it('a SUI split that could not be read shows "-", never 0.00', () => {
    expect(PAGE).not.toMatch(/suiSecurityDepositBalance\.toFixed\(6\) : '0\.00'/);
    expect(PAGE).not.toMatch(/suiContributionBalance\.toFixed\(6\) : '0\.00'/);
    expect(PAGE).toContain("{suiSecurityDepositBalance !== null ? `${suiSecurityDepositBalance.toFixed(6)} SUI` : '-'}");
    expect(PAGE).toContain("{suiContributionBalance !== null ? `${suiContributionBalance.toFixed(6)} SUI` : '-'}");
  });

  it('the phone payment tile says whether its amount is the deposit or the share', () => {
    expect(PAGE).toMatch(/`\$\{!userDepositPaid \? 'Deposit' : 'Share'\}: \$\{/);
  });
});
