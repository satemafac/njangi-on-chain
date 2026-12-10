/**
 * The dashboard's round strip checked circles one after another and showed
 * nothing until the last answered: about 20 s for an organizer with 33
 * circles on a mid phone. It now checks a few at a time and shows each
 * circle's findings as it answers, without ever saying "nothing due" early.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { ROUND_SCAN_CONCURRENCY, mergeRoundFindings } from '../round-scan-progress';

type Alert = { circleId: string; kind: string };
const A = '0x' + 'a1'.repeat(32);
const B = '0x' + 'b2'.repeat(32);
const C = '0x' + 'c3'.repeat(32);

describe('mergeRoundFindings', () => {
  it("shows a checked circle's new findings and keeps the last scan's for the rest", () => {
    const previous: Alert[] = [
      { circleId: A, kind: 'share-due' },
      { circleId: C, kind: 'your-turn' },
    ];
    const found = new Map<string, Alert[]>([[A, []], [B, [{ circleId: B, kind: 'share-due' }]]]);
    expect(mergeRoundFindings([A, B, C], previous, found)).toEqual([
      { circleId: B, kind: 'share-due' },
      { circleId: C, kind: 'your-turn' },
    ]);
  });

  it("lists findings in the circles' order, whatever order they answered in", () => {
    const found = new Map<string, Alert[]>([
      [C, [{ circleId: C, kind: 'share-due' }]],
      [A, [{ circleId: A, kind: 'your-turn' }]],
    ]);
    expect(mergeRoundFindings([A, B, C], [], found).map((a) => a.circleId)).toEqual([A, C]);
  });

  it('drops findings for a circle no longer listed', () => {
    const previous: Alert[] = [{ circleId: C, kind: 'share-due' }];
    expect(mergeRoundFindings([A, B], previous, new Map())).toEqual([]);
  });

  it('checks a few circles at a time, not all at once', () => {
    expect(ROUND_SCAN_CONCURRENCY).toBeGreaterThan(1);
    expect(ROUND_SCAN_CONCURRENCY).toBeLessThanOrEqual(8);
  });
});

describe('the round strip checks circles a few at a time', () => {
  const alerts = readFileSync(join(process.cwd(), 'src/components/NjangiRoundAlerts.tsx'), 'utf8');

  it('starts a circle only while fewer than the limit are being checked', () => {
    expect(alerts).toMatch(/running\.add\(check\);\s*if \(running\.size >= ROUND_SCAN_CONCURRENCY\) await Promise\.race\(running\);/);
    expect(alerts).toMatch(/await Promise\.all\(running\);/);
  });

  it('shows each circle as it answers, and only from a scan still current', () => {
    expect(alerts).toMatch(
      /running\.delete\(check\);\s*if \(cancelled\) return;\s*if \(outcome\.unchecked\) failed \+= 1;\s*checked\.set\(circle\.id, outcome\.alerts\);\s*setAlerts\(\(previous\) => mergeRoundFindings\(circleIds, previous, checked\)\);/,
    );
  });

  it('says "nothing due" and reports whose turn it is only once every circle answered', () => {
    const end = alerts.slice(alerts.indexOf('await Promise.all(running);'));
    expect(end).toMatch(/^await Promise\.all\(running\);\s*if \(!cancelled\) \{\s*const collected = circleIds\.flatMap/);
    expect(end).toMatch(/setUnreadable\(failed\);\s*setLoading\(false\);/);
    // setLoading(false) appears nowhere else in the scan.
    expect(alerts.match(/setLoading\(false\)/g)).toHaveLength(1);
  });

  it('counts a failed check as unchecked, never as nothing due', () => {
    expect(alerts).toMatch(/const UNCHECKED: CircleCheck = \{ alerts: \[\], unchecked: true \};/);
    expect(alerts).toMatch(/console\.warn\('\[NjangiRoundAlerts\] circle scan failed', circle\.id, err\);\s*return UNCHECKED;/);
    expect(alerts).toMatch(/if \(next\.kind === 'unreadable'\) return UNCHECKED;/);
    expect(alerts).toMatch(/if \(windowClosed === null\) return UNCHECKED;/);
    expect(alerts).toMatch(/if \(!coin \|\| coin\.kind === 'unknown'\) return UNCHECKED;/);
    expect(alerts).not.toMatch(/\bcontinue;/);
  });
});
