/**
 * Pay a round share without enough of the round's coin (NJA-5388).
 *
 * Before: onPayShare built straight away. preparePaymentCoin
 * (src/lib/payment-coin-builder.ts) threw "Insufficient <0x… coin type>
 * balance: need <base units> but wallet holds <base units>.", and the panel
 * put explain(err) in a toast (runWithSigner's catch, and onPayShare's fail
 * handler). The member read a 64-hex coin type and raw base units, and had
 * nothing to press next.
 *
 * Wanted: before anything is built or sponsored, onPayShare reads the
 * member's balance of the pay coin and compares it with the share. The read
 * is the wallet total the builders can spend, coins plus the address balance
 * (readBalance, through walletTotalBalance in pay-shortfall.ts), never a
 * coin-only getBalance. When it is short, nothing is built; a plain line
 * beside Pay says "You need X more … to pay your share" with an Add funds
 * button (the optional onAddFunds prop, which the contribute page wires to
 * its Add funds guide). A balance read that fails is NOT a balance of zero:
 * the flow falls through to the builder.
 *
 * Source-level, like cycle-escrow-panel-sign-in-line.test.ts: the panel is a
 * React component and this test environment has no DOM. Nothing here touches
 * the network. The comparison itself is tested in
 * src/lib/__tests__/pay-shortfall.test.ts, and the mapping of a late
 * refusal in src/lib/__tests__/insufficient-balance-message.test.ts.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { DICTIONARIES } from '../../lib/i18n';

const panel = readFileSync(join(process.cwd(), 'src/components/CycleEscrowPanel.tsx'), 'utf8');
const page = readFileSync(join(process.cwd(), 'src/pages/circle/[id]/contribute/index.tsx'), 'utf8');

/** The source from a handler's definition to the next `const on…`. */
function handler(name: string): string {
  const start = panel.indexOf(`const ${name} = useCallback(`);
  expect(start).toBeGreaterThan(-1);
  const next = panel.indexOf('\n  const on', start + 10);
  return panel.slice(start, next === -1 ? undefined : next);
}

/** The panel's props interface. */
function props(): string {
  const start = panel.indexOf('interface CycleEscrowPanelProps {');
  expect(start).toBeGreaterThan(-1);
  return panel.slice(start, panel.indexOf('\n}', start));
}

// "You need {amount} more {coin} to pay your share" or "You need {amount}
// more to pay your share" (when the formatted amount already names the coin).
const SHORTFALL_LINE = /^You need \{\w+\} more(?: \{\w+\})? to pay your share\.?$/;

describe('Pay with a short balance: a plain line, not a raw error', () => {
  it('the panel takes an optional onAddFunds callback', () => {
    expect(props()).toContain('onAddFunds?: () => void;');
  });

  it('onPayShare reads the wallet total of the pay coin before anything is built or signed', () => {
    const body = handler('onPayShare');
    // The wallet total the builders can spend (coins plus the address
    // balance), not a coin-only getBalance.
    const read = body.indexOf('readBalance(');
    const build = body.indexOf('preparePaymentCoin(');
    const autoCoinBuild = body.indexOf('buildContributeWithAutoCoinTx(');
    const sign = body.indexOf("runWithSigner('pay'");
    expect(build).toBeGreaterThan(-1);
    expect(autoCoinBuild).toBeGreaterThan(-1);
    expect(sign).toBeGreaterThan(-1);
    expect(read).toBeGreaterThan(-1);
    expect(read).toBeLessThan(build);
    expect(read).toBeLessThan(autoCoinBuild);
    expect(read).toBeLessThan(sign);
    expect(body).toContain('checkPayShortfall(');
    expect(body).not.toContain('getBalance(');
    // The shortfall is measured against the share the panel already shows.
    expect(body).toContain('contributionAmountBase');
  });

  it('a balance that could not be read is never taken as zero', () => {
    // House rule: a failed read falls through to the builder, which decides;
    // it is not a shortfall of the whole share, and it is not swallowed.
    const body = handler('onPayShare');
    expect(body).not.toMatch(/totalBalance\s*\?\?\s*['"`]?0/);
    expect(body).not.toMatch(/catch\s*(?:\([^)]*\))?\s*\{\s*\}/);
  });

  it('says what is missing in plain words, in English and French, and the panel shows it', () => {
    const copy = Object.entries(DICTIONARIES.en).find(([, value]) => SHORTFALL_LINE.test(value));
    expect(copy).toBeDefined();
    const [key] = copy as [string, string];
    expect(DICTIONARIES.fr[key]).toBeDefined();
    expect(panel).toContain(`t('${key}'`);
  });

  it('offers an Add funds button that calls onAddFunds', () => {
    expect(panel).toMatch(/onClick=\{(?:\(\) => )?onAddFunds(?:\?\.)?(?:\(\))?\}/);
  });
});

describe('the contribute page', () => {
  it('passes onAddFunds that opens the Add funds guide already on the page', () => {
    const start = page.indexOf('<CycleEscrowPanel');
    expect(start).toBeGreaterThan(-1);
    const mount = page.slice(start, page.indexOf('/>', start));
    expect(mount).toMatch(/onAddFunds=\{(?:\(\) => setIsReceiveOpen\(true\)|openAddFundsFromPicker)\}/);
    expect(page).toContain('<ReceiveFundsModal\n        isOpen={isReceiveOpen}');
  });
});
