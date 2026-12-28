/**
 * Manage page: join-request rows show when each request was sent (NJA-4812).
 *
 * The rule is unit-tested in src/__tests__/lib/join-request-time.test.ts.
 * These checks pin the wiring: both layouts of the pending list (phone cards
 * and the desktop table) format `request.created_at` with
 * formatJoinRequestTime and fall back to "Time unknown", never to the time
 * of the render.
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
  readFileSync(path.resolve(__dirname, '../../pages/circle/[id]/manage/index.tsx'), 'utf8'),
);

/** The pending-requests section: from its heading to the Round Controls card. */
const approvals = (() => {
  const start = page.indexOf('{pendingRequests.length > 0 && (');
  const end = page.indexOf('<CycleEscrowPanel', start);
  return start >= 0 && end > start ? page.slice(start, end) : '';
})();

describe('manage page: join-request times (NJA-4812)', () => {
  it('finds the pending-requests section', () => {
    expect(approvals).not.toBe('');
    expect(approvals).toMatch(/pendingRequests\.map/);
  });

  it("formats each request's own created_at, in the one list every screen size shows", () => {
    const uses = approvals.match(
      /formatJoinRequestTime\(request\.created_at\) \?\? JOIN_REQUEST_TIME_UNKNOWN/g,
    );
    expect(uses).toHaveLength(1);
  });

  it('never stands the time of the render in for a request time', () => {
    expect(page).not.toMatch(/created_at\s*\|\|\s*new Date\(\)/);
    expect(page).not.toMatch(/created_at\s*\?\?\s*new Date\(\)/);
    expect(approvals).not.toMatch(/new Date\(\)/);
    expect(approvals).not.toMatch(/Date\.now\(\)/);
  });
});
