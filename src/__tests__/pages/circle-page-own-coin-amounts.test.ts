/**
 * Circle page: a circle's amounts in its own coin (NJA-5055).
 *
 * Defect: on a USDC circle the "Contribution amount" and "Security deposit"
 * cards read "$0.1 (0.000 SUI)" and "$0.05 (0.000 SUI)". The page never
 * reads the circle's pinned coin terms (useCircleCoinTerms, as the contribute
 * page does); it passes `circle.contributionAmount` / `circle.securityDeposit`
 * (a SUI figure scaled by 1e9 from the CircleConfig, which a v11 USDC circle
 * does not have, so 0) to CurrencyDisplay, which defaults a missing figure to
 * 0 and prints it as "(0 SUI)" or `toFixed(3)` "0.000 SUI", and quotes a SUI
 * price that starts as a hard-coded 1.25 and stays there when the read fails.
 *
 * Source-text assertions because jest runs `testEnvironment: 'node'` with
 * `testMatch: ['**\/__tests__\/**\/*.test.ts']`: no jsdom and `.tsx` is not
 * matched. Same technique as create-circle-deposit-slider-range.test.ts.
 */
import { readFileSync } from 'fs';
import path from 'path';

/** Comments explain the rule; they must not trip it. */
const stripComments = (source: string): string =>
  source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

const page = stripComments(
  readFileSync(path.resolve(__dirname, '../../pages/circle/[id]/index.tsx'), 'utf8'),
);

/** The detail card whose label is `label`: from the label to the card's closing div. */
const card = (label: string): string => {
  const match = new RegExp(`${label}</p>([\\s\\S]*?)</div>`).exec(page);
  return match?.[1] ?? '';
};

describe("circle page: amounts in the circle's own coin (NJA-5055)", () => {
  it("reads the circle's pinned coin terms, as the contribute page does", () => {
    expect(page).toMatch(/useCircleCoinTerms\(/);
  });

  it('does not print the stored SUI figure beside a dollar figure for every circle', () => {
    const contribution = card('Contribution amount');
    const deposit = card('Security deposit');
    expect(contribution).not.toBe('');
    expect(deposit).not.toBe('');
    // The 1e9-scaled SUI number is 0 for a USDC circle; it is not the
    // circle's amount in its own coin.
    expect(contribution).not.toMatch(/sui=\{circle\.contributionAmount\}/);
    expect(deposit).not.toMatch(/sui=\{circle\.securityDeposit\}/);
  });

  it('never shows a stand-in: no "(0 SUI)", no 0 default, no 0.000 conversion', () => {
    expect(page).not.toMatch(/\(0 SUI\)/);
    expect(page).not.toMatch(/\b(?:usd|sui|displayLocalAmount|displaySuiAmount)\s*=\s*0;/);
    expect(page).not.toMatch(/\.toFixed\(3\)/);
  });

  it('uses no default SUI price; a price that was not read is labelled unavailable', () => {
    const declaration = /const \[suiPrice, setSuiPrice\] = useState(?:<[^>]*>)?\(([^)]*)\)/.exec(page);
    expect(declaration).not.toBeNull();
    const initial = (declaration?.[1] ?? '').trim();
    // Not a hard-coded number such as 1.25.
    expect(initial).not.toMatch(/^\d/);
    expect(page).toMatch(/price unavailable/i);
  });
});
