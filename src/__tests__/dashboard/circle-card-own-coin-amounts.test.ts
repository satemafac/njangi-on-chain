/**
 * Dashboard: a circle card's amounts in the circle's own coin.
 *
 * Defect: the circle cards (desktop card, phone row and phone detail sheet)
 * printed a USDC circle's contribution as "$0.1 (0.000 SUI)". The desktop
 * card's own CurrencyDisplay labelled every circle's amount SUI after scaling
 * it by 1e9, and the phone views showed the recorded local amount defaulted
 * to 0 and USD when it was not found. The cards now show what the circle page
 * shows (circle-card-amounts.ts, run as behaviour in
 * src/__tests__/lib/circle-card-amounts.test.ts).
 *
 * Source-text assertions because jest runs `testEnvironment: 'node'` with
 * `testMatch: ['**\/__tests__\/**\/*.test.ts']`: no jsdom and `.tsx` is not
 * matched. Same technique as circle-page-own-coin-amounts.test.ts.
 */
import { readFileSync } from 'fs';
import path from 'path';

/** Comments explain the rule; they must not trip it. */
const stripComments = (source: string): string =>
  source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

const dashboard = stripComments(
  readFileSync(path.resolve(__dirname, '../../pages/dashboard.tsx'), 'utf8'),
);

/** The desktop card's cell whose label is `label`: from the label to the cell's closing div. */
const cardCell = (label: string): string => {
  const match = new RegExp(`\\n\\s*${label}\\n\\s*</p>([\\s\\S]*?)</div>`).exec(dashboard);
  return match?.[1] ?? '';
};

describe("dashboard circle cards: amounts in the circle's own coin", () => {
  it('reads each circle\'s pinned coin terms', () => {
    expect(dashboard).toMatch(/readCircleCoinTerms\(/);
  });

  it('stores the circle\'s recorded amounts as read, not 0 or USD by default', () => {
    expect(dashboard).toMatch(/storeCircleAmounts\(\s*recordedCircleAmounts\(/);
    expect(dashboard).toMatch(/\brecordedAmounts,/);
  });

  it('the desktop card shows the circle\'s own amounts, with no SUI label', () => {
    const contribution = cardCell('Contribution');
    const deposit = cardCell('Security deposit');
    expect(contribution).toMatch(/renderCircleAmount\(circle, 'contribution'/);
    expect(deposit).toMatch(/renderCircleAmount\(circle, 'deposit'/);
    expect(dashboard).not.toMatch(/CurrencyDisplay/);
    expect(dashboard).not.toMatch(/\{formattedSui\} SUI/);
    expect(dashboard).not.toMatch(/\(0 SUI\)/);
  });

  it('the phone row and detail sheet show the same, not the recorded amount defaulted to $0', () => {
    expect(dashboard).toMatch(/const contributionView = circleAmountView\(/);
    expect(dashboard).toMatch(/renderCircleAmount\(selectedMobileCircle, 'contribution'/);
    expect(dashboard).toMatch(/renderCircleAmount\(selectedMobileCircle, 'deposit'/);
    expect(dashboard).not.toMatch(/formatCurrency\(\s*(?:circle|selectedMobileCircle)\.(?:contributionAmountUsd|securityDepositUsd)/);
  });
});
