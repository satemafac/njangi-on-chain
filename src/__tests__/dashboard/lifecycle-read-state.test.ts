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
