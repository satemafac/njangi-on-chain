/**
 * NJA-4877 — the dashboard's round strip scans once per set of circles, not
 * once per render.
 *
 * NjangiRoundAlerts ran its scan in an effect keyed on the `circles` prop,
 * and the dashboard builds that array afresh on every render. Each re-render
 * re-ran the effect and cancelled the scan in flight, and the cancelled scan
 * still read every circle to the end before throwing its result away.
 * Measured on an organizer's dashboard: 16 scans started before one
 * finished, and the strip took about a minute to settle.
 *
 * The scan now hangs on `roundScanKey` (each circle's id and admin, the only
 * fields it reads), stops reading once a newer scan replaces it, and the
 * strip looks names up when it draws.
 *
 * A refresh of the same circles must still scan again: before, it did by
 * accident (a new array), so a member who tapped Refresh after the pot
 * filled saw "Collect". The dashboard counts its finished reads of the
 * circle list and passes the count as `refreshToken`: one scan per read,
 * never one per render.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { roundScanCircles, roundScanKey } from '@/lib/round-scan-key';

const code = (rel: string) =>
  readFileSync(join(process.cwd(), rel), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');

const circle = (id: string, admin: string, name: string) => ({ id, admin, name });

describe('roundScanKey', () => {
  it('is the same for a new array of the same circles, whatever their names', () => {
    const first = [circle('0xa', '0xadmin', 'Loading…'), circle('0xb', '0xother', 'Second')];
    const next = [circle('0xa', '0xadmin', 'Test Circle'), circle('0xb', '0xother', 'Second')];
    expect(next).not.toBe(first);
    expect(roundScanKey(next)).toBe(roundScanKey(first));
  });

  it('ignores the case of an admin address, as the scan does', () => {
    expect(roundScanKey([circle('0xa', '0xABC', 'x')])).toBe(roundScanKey([circle('0xa', '0xabc', 'x')]));
  });

  it('changes when a circle is added or removed, or its admin changes', () => {
    const one = [circle('0xa', '0xadmin', 'x')];
    expect(roundScanKey([...one, circle('0xb', '0xadmin', 'y')])).not.toBe(roundScanKey(one));
    expect(roundScanKey([])).not.toBe(roundScanKey(one));
    expect(roundScanKey([circle('0xa', '0xsomeone-else', 'x')])).not.toBe(roundScanKey(one));
  });

  it('keeps the order the strip lists its prompts in', () => {
    const ab = [circle('0xa', '0x1', 'x'), circle('0xb', '0x2', 'y')];
    expect(roundScanKey([...ab].reverse())).not.toBe(roundScanKey(ab));
  });

  it('gives back the circles it stands for, ids and admins only', () => {
    const circles = [circle('0xa', '0xAdmin', 'x'), circle('0xb', '0x2', 'y')];
    expect(roundScanCircles(roundScanKey(circles))).toEqual([
      { id: '0xa', admin: '0xadmin' },
      { id: '0xb', admin: '0x2' },
    ]);
    expect(roundScanCircles(roundScanKey([]))).toEqual([]);
  });
});

describe('the round strip scans on the key, not on the circles array', () => {
  const alerts = code('src/components/NjangiRoundAlerts.tsx');

  it('derives a stable list of circles from the key', () => {
    expect(alerts).toMatch(/const scanKey = roundScanKey\(circles\);/);
    expect(alerts).toMatch(/const scanCircles = useMemo\(\(\) => roundScanCircles\(scanKey\), \[scanKey\]\);/);
  });

  it('re-runs the scan only when that list, a refresh, the account or the network changes', () => {
    expect(alerts).toContain('}, [scanCircles, refreshToken, userAddress, network, t, reportYourTurn]);');
    expect(alerts).not.toMatch(/\}, \[circles[,\]]/);
    expect(alerts).toMatch(/for \(const circle of scanCircles\)/);
    expect(alerts).not.toMatch(/for \(const circle of circles\)/);
  });

  it('stops reading once a newer scan has replaced it', () => {
    expect(alerts).toMatch(/for \(const circle of scanCircles\) \{\s*if \(cancelled\) return;/);
  });

  it('looks names up when it draws, so a name never restarts a scan', () => {
    expect(alerts).not.toMatch(/circle\.name/);
    expect(alerts).not.toMatch(/a\.circleName/);
    expect(alerts).toMatch(/const circleNames = new Map\(circles\.map\(\(c\) => \[c\.id, c\.name\]\)\);/);
    expect(alerts.match(/circleNameOf\(a\.circleId\)/g)?.length).toBe(4);
  });
});

describe('a refresh of the circle list scans the strip again, once', () => {
  const alerts = code('src/components/NjangiRoundAlerts.tsx');
  const dashboard = code('src/pages/dashboard.tsx');

  it('the strip takes a refresh token, defaulting to 0 for other callers', () => {
    expect(alerts).toMatch(/refreshToken\?: number;/);
    expect(alerts).toMatch(/onYourTurnChange, refreshToken = 0 \}: NjangiRoundAlertsProps/);
  });

  it('the dashboard passes the count of finished circle-list reads, not a per-render value', () => {
    expect(dashboard).toMatch(/const \[circlesReadCount, setCirclesReadCount\] = useState\(0\);/);
    expect(dashboard).toMatch(/<NjangiRoundAlerts[\s\S]*?refreshToken=\{circlesReadCount\}[\s\S]*?\/>/);
  });

  it('the count goes up exactly where a read of the list finishes with circles', () => {
    const bumps = dashboard.match(/setCirclesReadCount\(\(count\) => count \+ 1\);/g) ?? [];
    expect(bumps).toHaveLength(2);
    // The full list, and a partial (degraded) read merged into what was shown.
    expect(dashboard).toMatch(
      /setCircles\(freshCirclesArray\);\s*setCircleListStopped\(false\);\s*setCirclesReadCount\(\(count\) => count \+ 1\);/,
    );
    expect(dashboard).toMatch(
      /return Array\.from\(byId\.values\(\)\);\s*\}\);\s*setCircleListStopped\(false\);\s*setCirclesReadCount\(\(count\) => count \+ 1\);/,
    );
  });
});
