/**
 * NJA-4877 follow-up: a circle counts as 'read' only while the list shows
 * what was read, so the saved list never takes an older copy's lifecycle
 * for a fresh one (the dashboard saves the circles whose state is 'read').
 *
 * The hook cannot be mounted here, so its wiring is checked in source; the
 * rule is unit-tested in src/lib/__tests__/circle-list-status-incremental.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');
const lifecycle = read('src/hooks/useLiveCircleLifecycle.ts');

describe('lifecycle state', () => {
  it("says 'read' only while the list shows the reading", () => {
    expect(lifecycle).toMatch(/return listedLifecycleStates\(\s*circles,/);
    expect(lifecycle).toMatch(/\}, \[circles, network, outcomes\]\);/);
  });
});

describe('a re-read that confirms the list', () => {
  // The returned states depend on the last readings (a ref): a landing that
  // changes neither the list nor any outcome must still re-render, or a
  // circle due for a re-read stays 'loading' after the re-read confirms it.
  it('always gives the outcomes a new object when readings land', () => {
    expect(lifecycle).toMatch(
      /setOutcomes\(\(current\) => \{\s*const byId: Record<string, ReadOutcome> = \{ \.\.\.\(current\.network === network \? current\.byId : \{\}\) \};\s*for \(const id of readIds\) byId\[id\] = readings\[id\] \? 'read' : 'unknown';\s*return \{ network, byId \};\s*\}\);/,
    );
    expect(lifecycle).not.toMatch(/changed \? \{ network, byId \} : current/);
  });
});
