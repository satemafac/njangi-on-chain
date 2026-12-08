/**
 * NJA-4877 follow-up: a failed per-circle reading (join requests, deposit,
 * round) is read once more a few seconds later, since after a load the list
 * may never change again.
 *
 * The hook cannot be mounted here, so its wiring is checked in source; the
 * rule is unit-tested in src/lib/__tests__/id-keyed-reads-retry.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');
const readings = read('src/hooks/useIdKeyedReadings.ts');

describe('per-circle reading retries', () => {
  it('run reads through runIdReads with the latest read and isFailed', () => {
    expect(readings).toMatch(/void runIdReads\(tracked, reads, \{/);
    expect(readings).toMatch(/read: \(id\) => readRef\.current\(id\),/);
    expect(readings).toMatch(/isFailed: \(reading\) => isFailedRef\.current\(reading\),/);
  });

  it('drop a pending retry on unmount and when the member or network changes', () => {
    expect(readings).toMatch(/isCurrent: \(\) => mounted\.current && seen\.current\?\.resetKey === resetKey,/);
    expect(readings).toMatch(/if \(reset\) \{\s*tracked\.reset\(\);\s*for \(const timer of timers\) clearTimeout\(timer\);\s*timers\.clear\(\);/);
    expect(readings).toMatch(/return \(\) => \{\s*mounted\.current = false;\s*for \(const timer of timers\) clearTimeout\(timer\);\s*timers\.clear\(\);/);
  });
});
