/**
 * Dashboard speed on a phone. An organizer's full list took about 19 s on a
 * mid phone: the circle event scans waited for a walk of the account's
 * history (about 8 s, only to find packages outside the app's lineage), and
 * then read CircleCreated, MemberJoined and MemberRemoved one after another.
 * Every object read also waited for @mysten/sui 2.x to download after the
 * first GraphQL answers.
 *
 * The page is too large to mount here, so the order is checked in source.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const dashboard = readFileSync(join(process.cwd(), 'src/pages/dashboard.tsx'), 'utf8');

function callbackBody(name: string): string {
  const start = dashboard.indexOf(`const ${name} = useCallback(`);
  expect(start).toBeGreaterThan(0);
  return dashboard.slice(start, dashboard.indexOf('\n  }, [', start));
}

describe('first-load circle discovery', () => {
  const body = callbackBody('queryInitialUserCircles');

  it("reads the lineage's events before the history walk answers", () => {
    const lineageScan = body.indexOf('const lineageScan = scanCircleEvents(lineagePackageIds);');
    const walk = body.indexOf('await getCachedUserPackageIds(userAddress)');
    expect(lineageScan).toBeGreaterThan(0);
    expect(walk).toBeGreaterThan(lineageScan);
    // Packages from the walk are only the ones outside the lineage.
    expect(body).toMatch(/\.filter\(\(packageId\) => !lineageSet\.has\(packageId\)\);/);
    expect(body).toMatch(
      /const \[lineageEvents, otherEvents\] = await Promise\.all\(\[\s*lineageScan,\s*otherPackageIds\.length > 0 \? scanCircleEvents\(otherPackageIds\)/,
    );
  });

  it('reads the three event types together', () => {
    expect(body).toMatch(
      /const scanCircleEvents = \(packageIdsToCheck: string\[\]\) =>\s*Promise\.all\(\[\s*batchQueryEvents\(\s*packageIdsToCheck,\s*'CircleCreated'/,
    );
    expect(body.match(/batchQueryEvents\(/g)).toHaveLength(3);
    expect(body).not.toMatch(/await batchQueryEvents\(/);
  });

  it("offers the user's created circles early, and leaves a failed scan to the load", () => {
    expect(body).toMatch(
      /lineageScan\s*\.then\(\(\[createdEvents\]\) => onEarlyEvents\?\.\(createdEvents\.filter\(isUserAdminEvent\)\)\)\s*\.catch\(/,
    );
    // The scan itself is still awaited: a failure still makes the load degraded.
    expect(body).toMatch(/results\.degraded = true;/);
    expect(dashboard).toContain(
      'const scan = await queryInitialUserCircles(client, userAddress, currentPackageId, INITIAL_LOAD_SIZE, offerEarlyCircleEvents);',
    );
  });

  it('still drops circles the user was removed from', () => {
    expect(body).toContain('const memberRemovedEventsData = [...lineageEvents[2], ...otherEvents[2]];');
    expect(body).toMatch(/const userRemovedEvents = memberRemovedEventsData\.filter\(/);
  });
});

describe('the 2.x reader loads with the page', () => {
  it('starts on mount, through the reader\'s own lazy import', () => {
    expect(dashboard).toMatch(/useEffect\(\(\) => \{\s*preloadV2Reads\(\);\s*\}, \[\]\);/);
    const source = readFileSync(join(process.cwd(), 'src/lib/v2-read-source.ts'), 'utf8');
    expect(source).toMatch(/export function preloadV2Reads\(\): void \{\s*loadV2\(\)\.catch\(\(\) => undefined\);\s*\}/);
    expect(source.match(/import\('\.\/v2-sui-client'\)/g)).toHaveLength(1);
  });
});
