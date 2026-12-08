/**
 * NJA-4877 (part 2, item 3): the dashboard's routine progress logs go
 * through debugLog (development, or a browser switched on with
 * localStorage 'njangi.debug' = '1'), so a production load no longer prints
 * thousands of per-circle messages. Warnings and errors stay on the console.
 *
 * The page is too large to mount here, so the wiring is checked in its
 * source. The switch itself is unit-tested in src/lib/__tests__/debug-log.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const dashboard = readFileSync(join(process.cwd(), 'src/pages/dashboard.tsx'), 'utf8');

describe('dashboard logging', () => {
  it('routes routine logs through debugLog', () => {
    expect(dashboard).toMatch(/^import \{ debugLog \} from '@\/lib\/debug-log';$/m);
    expect((dashboard.match(/\bdebugLog\(/g) ?? []).length).toBeGreaterThan(100);
  });

  it('keeps console.log only for the once-per-load saved-list message', () => {
    const plainLogs = dashboard.match(/\bconsole\.log\([^\n]*/g) ?? [];
    expect(plainLogs).toEqual([
      "console.log('Using fresh cached data, skipping fetch');",
      "console.log('Using fresh cached data, skipping fetch');",
    ]);
  });

  it('keeps warnings and errors on the console', () => {
    expect(dashboard).toMatch(/\bconsole\.warn\(/);
    expect(dashboard).toMatch(/\bconsole\.error\(/);
    expect(dashboard).not.toMatch(/debugLog\.(warn|error)|const debugWarn|const debugError/);
  });
});
