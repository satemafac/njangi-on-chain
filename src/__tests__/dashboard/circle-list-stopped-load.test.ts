/**
 * NJA-4877: when the full load throws after early cards were shown, the list
 * holds circles no finished load confirmed. Its counts must not read as the
 * user's totals ("12 total", "12 admin") next to the error panel.
 *
 * The page is too large to mount here, so these guards read its source, as
 * circle-read-failures.test.ts does. The states and words are unit-tested in
 * src/lib/__tests__/circle-list-loading.test.ts (the 'stopped' status) and
 * progressive-circle-load.test.ts (addsNewCircles).
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const SOURCE = readFileSync(join(process.cwd(), 'src/pages/dashboard.tsx'), 'utf8');

describe('dashboard circle list after a load that stopped', () => {
  it('marks early cards that add a circle the rendered list did not hold', () => {
    expect(SOURCE).toMatch(
      /if \(addsNewCircles\(renderedCircles\.current, found\)\) unconfirmedCircleCards\.current = true;/,
    );
    expect(SOURCE).toMatch(/renderedCircles\.current = circles;/);
  });

  it('only counts the running load: a superseded load never marks the list', () => {
    expect(SOURCE).toMatch(
      /earlyCircleReads !== null &&\s*activeCircleReads\.current === earlyCircleReads &&\s*unconfirmedCircleCards\.current/,
    );
  });

  it('marks the list stopped when the full load throws or ends degraded and empty', () => {
    expect(SOURCE).toMatch(
      /setError\(userMessage\);[\s\S]{0,200}if \(stoppedWithUnconfirmedCards\(\)\) setCircleListStopped\(true\);/,
    );
    expect(SOURCE).toMatch(
      /keeping cached circles'\);\s*if \(stoppedWithUnconfirmedCards\(\)\) setCircleListStopped\(true\);/,
    );
  });

  it('clears it whenever a finished load sets the list, and on a network switch', () => {
    expect(SOURCE).toMatch(/setCircles\(freshCirclesArray\);\s*setCircleListStopped\(false\);/);
    expect(SOURCE).toMatch(/return Array\.from\(byId\.values\(\)\);\s*\}\);\s*setCircleListStopped\(false\);/);
    expect(SOURCE).toMatch(/setCircleListStopped\(false\);\s*setCircles\(\[\]\);/);
  });

  it('feeds the stopped state to every count on the page', () => {
    expect(SOURCE).toMatch(
      /const circleListStatus = circleListLoadStatus\(loading, circles\.length, circleListStopped\);/,
    );
    // Every count goes through circleCountText / circleTotalChipText with that status.
    expect(SOURCE).not.toMatch(/\{circles\.length\} total/);
    expect(SOURCE).not.toMatch(/\{adminCircles\.length\}\s*admin/);
  });
});
