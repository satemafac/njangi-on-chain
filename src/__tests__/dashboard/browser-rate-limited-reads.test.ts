/**
 * NJA-4877 (re-walk finding R2): on a first load in a browser, Sui GraphQL's
 * 429s arrived without CORS headers, read as "Failed to fetch", and the
 * per-package event queries gave up after waits shorter than the limit.
 * The first load's three per-package event queries now go through the
 * circle-list read limiter, which retries with the rate limit's waits and
 * counts a browser's unreadable answer as a possible rate limit
 * (read-limiter.ts, unit-tested in src/lib/__tests__/read-limiter-browser).
 *
 * The page is too large to mount here, so the wiring is checked in source.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const dashboard = readFileSync(join(process.cwd(), 'src/pages/dashboard.tsx'), 'utf8');

describe('first-load event queries', () => {
  it('run through the circle-list read limiter', () => {
    expect(dashboard).toMatch(
      /const withCircleListEventReads = \(client: SuiClient\): SuiClient =>\s*\(\{\s*queryEvents: \(input: Parameters<SuiClient\['queryEvents'\]>\[0\]\) =>\s*circleListReads\.run\(\(\) => client\.queryEvents\(input\)\),/,
    );
    expect(dashboard).toContain('const eventClient = withCircleListEventReads(client);');
  });

  it('let the limiter do the retrying for all three event types', () => {
    for (const eventType of ['CircleCreated', 'MemberJoined', 'MemberRemoved']) {
      expect(dashboard).toMatch(
        new RegExp(
          `batchQueryEvents\\(\\s*packageIdsToCheck,\\s*'${eventType}',\\s*eventClient,\\s*\\{[^}]*throwOnFailure: true,\\s*maxAttempts: 1,`,
        ),
      );
    }
  });
});
