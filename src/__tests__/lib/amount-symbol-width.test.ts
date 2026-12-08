/**
 * Create form amount field: the currency symbol sits next to the number
 * (W5). One fixed padding, sized for "CFA" or "د.م.", left "$     0.1".
 */
import { readFileSync } from 'fs';
import path from 'path';
import { amountSymbolWidth } from '@/lib/amount-symbol-width';

describe('amountSymbolWidth', () => {
  it('keeps one-character symbols tight', () => {
    for (const symbol of ['$', '€', '£', '₦', 'R', '₵']) expect(amountSymbolWidth(symbol)).toBe('short');
  });

  it('gives two-character symbols a little more room', () => {
    expect(amountSymbolWidth('E£')).toBe('medium');
  });

  it('keeps the full width for long symbols, counting visible characters', () => {
    for (const symbol of ['CA$', 'KSh', 'CFA', 'د.م.']) expect(amountSymbolWidth(symbol)).toBe('long');
  });

  it('treats a missing symbol as short', () => {
    expect(amountSymbolWidth('')).toBe('short');
    expect(amountSymbolWidth(undefined)).toBe('short');
  });
});

describe('create form wiring', () => {
  const page = readFileSync(path.resolve(__dirname, '../../pages/create-circle.tsx'), 'utf8');
  const amountInput = page.slice(
    page.indexOf('id="contribution-amount"'),
    page.indexOf('placeholder="0"', page.indexOf('id="contribution-amount"')),
  );

  it('pads the amount field by the symbol, not one fixed width', () => {
    expect(amountInput).toContain('AMOUNT_INPUT_PADDING[');
    expect(amountInput).toContain('amountSymbolWidth(');
    expect(amountInput).not.toMatch(/\bpl-14\b/);
  });

  it('keeps every width as a literal class Tailwind can see in the page', () => {
    expect(page).toMatch(/short: 'pl-7',\s*medium: 'pl-10',\s*long: 'pl-14',/);
  });
});
