/**
 * How much room the create form's amount field leaves for the currency
 * symbol drawn inside it (W5, 2026-12-05 phone walk).
 *
 * The field used one fixed left padding, wide enough for the longest symbol
 * ("CFA", "KSh", "د.م."), so a one-character "$" sat far from the number:
 * "$     0.1". The padding now follows the symbol's length. The page maps
 * each width to a literal Tailwind class (Tailwind only scans src/pages,
 * src/components, src/content and src/app, never src/lib).
 */
export type AmountSymbolWidth = 'short' | 'medium' | 'long';

export function amountSymbolWidth(symbol: string | null | undefined): AmountSymbolWidth {
  // Count characters as people see them, not UTF-16 units.
  const length = typeof symbol === 'string' ? Array.from(symbol.trim()).length : 0;
  if (length <= 1) return 'short';
  if (length === 2) return 'medium';
  return 'long';
}
