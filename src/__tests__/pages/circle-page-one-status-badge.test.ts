/**
 * NJA-4810 — the circle page's header showed two contradicting badges,
 * "Awaiting activation" and "Active" (the recovery state's resting label).
 * The header now shows one badge from circleStatusBadge (run as behaviour in
 * src/__tests__/lib/circle-status-badge.test.ts), fed by the circle state the
 * page read: is_active and current_cycle from the circle object, and the
 * CircleConfig's recovery_state.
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

const page = stripComments(
  readFileSync(path.resolve(__dirname, '../../pages/circle/[id]/index.tsx'), 'utf8'),
);

/** The header row: from the "Back to dashboard" button to the end of its row. */
const header = (() => {
  const start = page.indexOf('Back to dashboard');
  const end = page.indexOf('{loading ? (', start);
  return start >= 0 && end > start ? page.slice(start, end) : '';
})();

describe('circle page header: one status badge', () => {
  it('finds the header row', () => {
    expect(header).not.toBe('');
  });

  it('shows the one badge circleStatusBadge gives, and no recovery badge beside it', () => {
    expect(header).toMatch(/\{headerStatus\.label\}/);
    expect(header).not.toMatch(/<RecoveryStateBadge/);
    expect(header).not.toMatch(/'Awaiting activation'/);
    expect(header).not.toMatch(/'Active circle'/);
  });

  it('derives the badge from the circle state the page read', () => {
    expect(page).toMatch(
      /circleStatusBadge\(\{\s*isActive: circle\.isActive,\s*started: circle\.started,\s*recoveryRawState: recoveryStatus\?\.rawState,/,
    );
    expect(page).toMatch(/started: circleStartedFromFields\(fields\),/);
  });

  it('the recovery card no longer labels the resting state "Active"', () => {
    expect(page).toMatch(/stateLabel=\{recoveryStateCardLabel\(recoveryStatus\?\.rawState, loadingRecoveryStatus\)\}/);
    expect(page).not.toMatch(/\(loadingRecoveryStatus \? 'Loading' : 'Active'\)/);
  });
});
