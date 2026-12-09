/**
 * `activate_circle` starts a circle only from the ACTIVE recovery state; it
 * aborts with E_RECOVERY_NOT_ACTIVE once the circle is stopped or refunded,
 * or while a stop proposal is pending. The manage page says that in words
 * when Start is refused, under the code the contract defines.
 *
 * Source-text assertions because jest runs `testEnvironment: 'node'` with
 * `testMatch: ['**\/__tests__\/**\/*.test.ts']`: no jsdom and `.tsx` is not
 * matched.
 */
import { readFileSync } from 'fs';
import path from 'path';

const ROOT = path.resolve(__dirname, '../../..');
const move = readFileSync(path.join(ROOT, 'move/sources/njangi_circles.move'), 'utf8');
const page = readFileSync(path.join(ROOT, 'src/pages/circle/[id]/manage/index.tsx'), 'utf8');

/** The manage page's switch for activate_circle aborts. */
const activateSwitch = (() => {
  const start = page.indexOf("functionName === 'activate_circle'");
  const end = page.indexOf('default:', start);
  return start >= 0 && end > start ? page.slice(start, end) : '';
})();

/** activate_circle's body, up to the next public function. */
const activateBody = (() => {
  const start = move.indexOf('public fun activate_circle(');
  const end = move.indexOf('public fun ', start + 1);
  return start >= 0 && end > start ? move.slice(start, end) : '';
})();

describe('Start refused outside the ACTIVE recovery state', () => {
  const code = Number(move.match(/const E_RECOVERY_NOT_ACTIVE: u64 = (\d+);/)?.[1]);

  it('the contract defines the code and activate_circle asserts it', () => {
    expect(Number.isSafeInteger(code)).toBe(true);
    expect(activateBody).toMatch(
      /assert!\(\s*config::get_recovery_state\(&circle\.id\) == config::recovery_state_active\(\),\s*E_RECOVERY_NOT_ACTIVE\s*\);/,
    );
  });

  it('the manage page explains that code when Start is refused', () => {
    expect(activateSwitch).not.toBe('');
    const line = activateSwitch.split('\n').find((text) => text.includes(`case ${code}:`)) ?? '';
    expect(line).toContain("This circle can't be started: it has been stopped, or a stop has been proposed.");
  });
});
