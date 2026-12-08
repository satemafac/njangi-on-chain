/**
 * NJA-4877: with every ramp provider off (production funds by exchange
 * transfer only), Wallet details → "Buy crypto" opened a picker with nothing
 * in it. Every buy entry point on the dashboard now offers "Add funds", the
 * exchange-transfer sheet, instead.
 *
 * The page is too large to mount here, so these guards read its source, as
 * history-and-scan-notices.test.ts does. The switch and the picker's words
 * are unit-tested (ramp-any-provider-enabled, ramp-picker-no-provider).
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const SOURCE = readFileSync(join(process.cwd(), 'src/pages/dashboard.tsx'), 'utf8');

describe('dashboard funding without a ramp provider', () => {
  it('knows at build time whether any provider is on', () => {
    expect(SOURCE).toMatch(/const BUY_CRYPTO_OFFERED = anyRampProviderEnabled\(\);/);
  });

  it('sends every buy to the Add funds sheet when none is on', () => {
    expect(SOURCE).toMatch(
      /const openBuyFlow = [\s\S]{0,400}if \(!BUY_CRYPTO_OFFERED\) \{\s*setIsReceiveOpen\(true\);\s*return;\s*\}[\s\S]{0,200}setIsCoinbaseLauncherOpen\(true\);/,
    );
  });

  it('names the wallet details button for where it goes', () => {
    expect(SOURCE).toMatch(/\{BUY_CRYPTO_OFFERED \? 'Buy crypto' : 'Add funds'\}/);
  });

  it('hides the per-coin Buy button and words the swap shortfall for an exchange', () => {
    expect(SOURCE).toMatch(/\{coin\.supported && BUY_CRYPTO_OFFERED && \(/);
    expect(SOURCE).toMatch(/\{BUY_CRYPTO_OFFERED \? `Buy \$\{sourceSymbol\}` : 'Add funds'\}/);
    expect(SOURCE).toMatch(/`Add \$\{sourceSymbol\} to your wallet from an exchange, then come back and keep the same amount\.`/);
  });

  it('lets the picker open the Add funds sheet when it has no provider for the region', () => {
    expect(SOURCE).toMatch(/const openAddFundsFromPicker = \(\) => \{\s*closeCoinbaseLauncher\(\);\s*setIsReceiveOpen\(true\);\s*\};/);
    expect(SOURCE).toMatch(/onAddFunds=\{openAddFundsFromPicker\}/);
  });
});
