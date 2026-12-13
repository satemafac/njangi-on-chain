/**
 * NJA-4877: with every ramp provider off (production funds by exchange
 * transfer only), the contribute page's Top Up button ("Buy USDC") opened an
 * "Instant Onramp" card with no provider in it and no way on. It now opens
 * the dashboard's exchange-transfer sheet (ReceiveFundsModal) instead, and
 * names the button for it. With a provider on, nothing changes.
 *
 * The page is too large to mount here, so these guards read its source, as
 * funding-without-ramps.test.ts does for the dashboard. The switch and the
 * picker's own Add funds button are unit-tested (ramp-any-provider-enabled,
 * ramp-picker-no-provider).
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const SOURCE = readFileSync(join(process.cwd(), 'src/pages/circle/[id]/contribute/index.tsx'), 'utf8');

describe('contribute page funding without a ramp provider', () => {
  it('knows at build time whether any provider is on', () => {
    expect(SOURCE).toMatch(/const BUY_CRYPTO_OFFERED = anyRampProviderEnabled\(\);/);
  });

  it('opens the Add funds sheet, never the onramp card, when none is on', () => {
    expect(SOURCE).toMatch(
      /const openBuyFlow = [\s\S]{0,400}if \(!BUY_CRYPTO_OFFERED\) \{\s*setIsReceiveOpen\(true\);\s*return;\s*\}\s*setCoinbaseAssetIntent\(assetIntent\);\s*setShowInlineOnrampLauncher\(true\);/,
    );
    // openBuyFlow is the only way the card opens.
    expect(SOURCE.match(/setShowInlineOnrampLauncher\(true\)/g)).toHaveLength(1);
  });

  it('names the Top Up button for where it goes', () => {
    expect(SOURCE).toMatch(/\{BUY_CRYPTO_OFFERED \? `Buy \$\{selectedPaymentCurrency\}` : 'Add funds'\}/);
  });

  it('lets the picker open the Add funds sheet when it has no provider for the region', () => {
    expect(SOURCE).toMatch(
      /const openAddFundsFromPicker = \(\) => \{\s*closeInlineOnrampLauncher\(\);\s*setIsReceiveOpen\(true\);\s*\};/,
    );
    expect(SOURCE).toMatch(/onAddFunds=\{openAddFundsFromPicker\}/);
  });

  it('renders the same exchange-transfer sheet as the dashboard, watching both coins', () => {
    expect(SOURCE).toContain("import ReceiveFundsModal from '@/components/ReceiveFundsModal';");
    expect(SOURCE).toMatch(
      /<ReceiveFundsModal\s+isOpen=\{isReceiveOpen\}\s+onClose=\{\(\) => setIsReceiveOpen\(false\)\}\s+walletAddress=\{userAddress \|\| ''\}\s+pollBalance=\{pollFundingBalances\}\s+onArrived=\{handleFundsArrived\}(?:\s+[A-Za-z]+=\{[^}]*\})*\s*\/>/,
    );
    expect(SOURCE).toMatch(/readBalance\(userAddress, '0x2::sui::SUI'\),\s*readBalance\(userAddress, USDC_COIN_TYPE\),/);
  });
});
