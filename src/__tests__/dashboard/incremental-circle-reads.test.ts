/**
 * NJA-4877 (part 2, item 4): the dashboard's per-circle reads run for the
 * circles that need them, not for every circle each time the list changes;
 * the Active/Inactive counts leave out a circle whose status could not be
 * read; and the fresh lifecycle goes into the saved list.
 *
 * The page is too large to mount here, so the wiring is checked in its
 * source, as the other guards in this directory do. The rules themselves are
 * unit-tested in src/lib/__tests__ (id-keyed-reads,
 * circle-list-status-incremental).
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');
const dashboard = read('src/pages/dashboard.tsx');
const rounds = read('src/hooks/useCurrentRounds.ts');
const lifecycle = read('src/hooks/useLiveCircleLifecycle.ts');

describe('dashboard per-circle reads', () => {
  it('read pending join requests once per organizer circle', () => {
    expect(dashboard).toMatch(
      /const joinRequestReadings = useIdKeyedReadings<PendingJoinRequestsReading>\(\s*organizerCircleIds,\s*\(circleId\) => readPendingJoinRequests\(circleId\),\s*\{ isFailed: \(reading\) => !reading\.ok, resetKey: `\$\{userAddress \?\? ''\}\|\$\{network\}` \},/,
    );
    expect(dashboard).not.toMatch(/setJoinRequestReadings/);
  });

  it("read the member's deposits once per circle, dropping them for another member or network", () => {
    expect(dashboard).toMatch(
      /const memberDepositReadings = useIdKeyedReadings<MemberDepositReading>\(\s*memberDepositCircleIds,\s*\(circleId\) => readMemberDeposit\(circleId, userAddress \?\? '', circleReadings\.run\),\s*\{ isFailed: \(reading\) => reading\.status === 'unreadable', resetKey: `\$\{userAddress \?\? ''\}\|\$\{network\}` \},/,
    );
    expect(dashboard).not.toMatch(/setMemberDepositReadings/);
  });

  it('read current rounds once per circle, on one network', () => {
    expect(rounds).toMatch(/useIdKeyedReadings<CurrentRoundReading>\(/);
    expect(rounds).toMatch(/\{ isFailed: roundReadFailed, resetKey: network, refreshKey \}/);
    expect(rounds).not.toMatch(/Promise\.all/);
  });

  it('read a circle\'s lifecycle again only when it was not read, failed, or is listed otherwise', () => {
    expect(lifecycle).toMatch(/const ids = lifecycleIdsToRead\(/);
    expect(lifecycle).toMatch(/for \(const id of readIds\) known\.set\(id, readings\[id\] \?\? null\);/);
  });
});

describe('dashboard circle counts', () => {
  it('leave a circle with an unknown status out of Active and Inactive', () => {
    expect(dashboard).toContain(
      "const circlesWithKnownStatus = circles.filter((circle) => liveLifecycle[circle.id] !== 'unknown');",
    );
    expect(dashboard).toContain(
      'const activeCirclesCount = circlesWithKnownStatus.filter((circle) => circle.isActive).length;',
    );
    expect(dashboard).toContain('const inactiveCirclesCount = circlesWithKnownStatus.length - activeCirclesCount;');
    expect(dashboard).not.toMatch(/circles\.length - activeCirclesCount/);
  });
});

describe('dashboard saved list', () => {
  it('takes the fresh lifecycle, keeping the entry\'s time', () => {
    expect(dashboard).toMatch(
      /const freshlyRead = circles\.filter\(\(circle\) => liveLifecycle\[circle\.id\] === 'read'\);[\s\S]{0,200}updateCachedData<Circle\[\]>\(getCacheKey\(userAddress, 'circles'\), \(saved\) =>\s*Array\.isArray\(saved\) \? withFreshLifecycles\(saved, freshlyRead\) : saved,/,
    );
    // The rewrite keeps the saved entry's timestamp: no setCacheItem here.
    expect(dashboard).toMatch(/localStorage\.setItem\(key, JSON\.stringify\(\{ \.\.\.cacheItem, data \}\)\);/);
  });
});
