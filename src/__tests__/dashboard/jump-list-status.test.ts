/**
 * NJA-4814 — the dashboard's "Jump to circle" list must show the same status
 * as the circle's card, from the same state, and that state must not stay on
 * a saved copy after the circle is activated.
 *
 * Source-level, like the other dashboard tests: jest runs in node with no
 * .tsx rendering. The behaviour of the reading and the label is covered in
 * src/__tests__/lib/circle-list-status.test.ts.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

const dashboard = stripComments(readFileSync(join(process.cwd(), 'src/pages/dashboard.tsx'), 'utf8'));

describe('dashboard circle status: one label, one state', () => {
  // The redesigned list draws each circle once (one row for every screen
  // size, where there were a desktop card and a phone row), and the "jump to
  // circle" select is gone: its `name • status` label is now the row link's
  // accessible name. So the row's label appears once, not twice, and the
  // tone lookup twice (row and details sheet), not three times.
  it('labels the row, its accessible name and the details sheet with listedCircleStatus and the fresh read', () => {
    // The row reads listedCircleStatus once and uses it for its badge, its
    // dot and its accessible name. A stop vote that was read as open or
    // passed (dashboard-stop-vote.ts) is the only thing that replaces the
    // label; an unread or unreadable vote leaves listedCircleStatus's.
    expect(dashboard).toContain('const listed = listedCircleStatus(circle, liveLifecycle[circle.id]);');
    expect(dashboard).toContain('const rowStatusLabel = stopVote ? stopVote.label : listed.label;');
    expect(dashboard).toContain('label={`${circle.name} • ${rowStatusLabel}`}');
    expect(dashboard).toContain('statusLabel={rowStatusLabel}');
    expect(dashboard.match(/listedCircleStatus\(circle, liveLifecycle\[circle\.id\]\)/g) ?? []).toHaveLength(1);
    expect(dashboard).toMatch(
      /\{stopVoteFor\(selectedMobileCircle\.id\)\?\.label \?\?\s+listedCircleStatus\(selectedMobileCircle, liveLifecycle\[selectedMobileCircle\.id\]\)\.label\}/,
    );
    expect(dashboard.match(/LISTED_CIRCLE_STATUS_CLASS\[/g) ?? []).toHaveLength(2);
  });

  it('declares nothing on the page that would shadow the imported helper', () => {
    // A component-scope const of the same name would make every call above
    // a call on that value: merges cleanly as text, fails to compile.
    expect(dashboard).not.toMatch(/\b(?:const|let|var|function)\s+listedCircleStatus\b/);
  });

  it('keeps no status label of its own anywhere on the page', () => {
    expect(dashboard).not.toMatch(/isActive \? ' • Active' : ' • Inactive'/);
    expect(dashboard).not.toMatch(/isActive \? 'Active' : 'Inactive'/);
  });

  it('reads the listed circles\' lifecycle again after paint, into the list itself', () => {
    expect(dashboard).toContain("import { useLiveCircleLifecycle } from '@/hooks/useLiveCircleLifecycle';");
    expect(dashboard).toContain('const liveLifecycle = useLiveCircleLifecycle(circles, setCircles, network);');
  });

  it('reads through the helper that retries failed reads once, cancelled with the effect', () => {
    const hook = stripComments(
      readFileSync(join(process.cwd(), 'src/hooks/useLiveCircleLifecycle.ts'), 'utf8'),
    );
    expect(hook).toMatch(/return readLifecyclesWithOneRetry\(ids, getReadingSuiClient\(network\),/);
    expect(hook).not.toMatch(/readCircleLifecycles\(/);
  });

  it('feeds "Next payout" from the same reading: no round read and no status for a failed one', () => {
    expect(dashboard).toMatch(
      /circle\.isActive && !circle\.isPausedAfterCycle && liveLifecycle\[circle\.id\] !== 'unknown'/,
    );
    expect(dashboard).toContain("const statusUnread = liveLifecycle[circle.id] === 'unknown';");
    expect(dashboard).toContain('isActive: statusUnread ? null : circle.isActive,');
  });

  it('shows the phone sheet\'s circle from the live list, not the copy taken when it was tapped', () => {
    expect(dashboard).toContain(
      'const [selectedMobileCircleSnapshot, setSelectedMobileCircle] = useState<Circle | null>(null);',
    );
    expect(dashboard).toMatch(
      /const selectedMobileCircle = selectedMobileCircleSnapshot\s*\?\s*circles\.find\(\(circle\) => circle\.id === selectedMobileCircleSnapshot\.id\) \?\? selectedMobileCircleSnapshot\s*:\s*null;/,
    );
  });
});
