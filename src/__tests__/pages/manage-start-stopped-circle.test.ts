/**
 * The manage page offers no Start on a circle that is stopped or closed
 * (recovery_state STOPPED or REFUNDED): Start is refused, no confirmation
 * opens and no transaction is built, and the Start area shows one line
 * instead of the Start step. A circle whose state did not read is held the
 * way #236 holds an unread delegate setting: no Start, the couldn't-check
 * notice and Retry. A circle in the ACTIVE state starts as before.
 *
 * Source-text assertions because jest runs `testEnvironment: 'node'` with
 * `testMatch: ['**\/__tests__\/**\/*.test.ts']`: no jsdom and `.tsx` is not
 * matched. The state itself is read with circle-recovery-state.ts, run here
 * as behaviour.
 */
import { readFileSync } from 'fs';
import path from 'path';
import { isRecoveryStopped, parseRecoveryStateValue } from '@/lib/circle-recovery-state';

const page = readFileSync(path.resolve(__dirname, '../../pages/circle/[id]/manage/index.tsx'), 'utf8');

const between = (from: string, to: string, text: string = page): string => {
  const start = text.indexOf(from);
  const end = text.indexOf(to, start + from.length);
  return start >= 0 && end > start ? text.slice(start, end) : '';
};

const fetchCircleDetails = between('const fetchCircleDetails = async', 'const fetchRecoveryStatus = useCallback');
const fetchRecoveryStatus = between('const fetchRecoveryStatus = useCallback', '}, [');
const handleActivate = between('const handleActivateCircle = async', 'const saveRotationOrder = async');
const canActivate = between('const canActivate = useMemo(', '}, [circle, allDepositsPaid');
const startArea = between('{/* Circle Management Actions */}', '{/* Circle Token Routing Configuration */}');

describe('the circle state behind Start', () => {
  it('STOPPED and REFUNDED read as stopped, ACTIVE and a pending proposal do not, a missing state is unread', () => {
    expect(isRecoveryStopped(parseRecoveryStateValue({ recovery_state: '2' }))).toBe(true);
    expect(isRecoveryStopped(parseRecoveryStateValue({ recovery_state: 3 }))).toBe(true);
    expect(isRecoveryStopped(parseRecoveryStateValue({ recovery_state: '0' }))).toBe(false);
    expect(isRecoveryStopped(parseRecoveryStateValue({ recovery_state: 1 }))).toBe(false);
    expect(isRecoveryStopped(parseRecoveryStateValue({}))).toBeNull();
    expect(isRecoveryStopped(parseRecoveryStateValue(null))).toBeNull();
  });

  it('both reads of the circle settings record it with those helpers', () => {
    const read = /setRecoveryStopped\(isRecoveryStopped\(parseRecoveryStateValue\((?:resolvedConfigFields|configFields)\)\)\);/;
    expect(fetchCircleDetails).toMatch(read);
    expect(fetchRecoveryStatus).toMatch(read);
    // No settings read back: unknown, never "not stopped".
    expect(fetchCircleDetails).toMatch(/setRecoveryStatus\(null\);\s*setRecoveryStatusError\(false\);\s*setRecoveryStopped\(null\);/);
    expect(page).toMatch(/useState<boolean \| null>\(null\);/);
    expect(page).not.toMatch(/setRecoveryStopped\(false\)/);
  });
});

describe('Start on a stopped or closed circle', () => {
  it('canActivate refuses unless the state read as not stopped', () => {
    expect(canActivate).toMatch(/if \(recoveryStopped !== false\) \{\s*return false;\s*\}/);
  });

  it('handleActivateCircle refuses before any confirmation or transaction', () => {
    const refusal = handleActivate.indexOf('if (recoveryStopped === true)');
    const confirmation = handleActivate.indexOf('setConfirmationModal(');
    const transaction = handleActivate.indexOf('.activateCircle(');
    expect(refusal).toBeGreaterThan(-1);
    expect(confirmation).toBeGreaterThan(refusal);
    expect(transaction).toBeGreaterThan(refusal);
    expect(handleActivate.slice(refusal, confirmation)).toMatch(
      /if \(recoveryStopped === true\) \{\s*toast\.error\(START_STOPPED_LINE\);\s*return;\s*\}/,
    );
  });

  it('the Start area shows one line instead of the Start step', () => {
    const stoppedBranch = between('{!circle.isActive && recoveryStopped === true ? (', ') : (', startArea);
    expect(stoppedBranch).toContain('{START_STOPPED_LINE}');
    expect(stoppedBranch).not.toContain('Start circle');
    expect(stoppedBranch).not.toContain('onClick');
    // The Start button lives only in the other branch.
    const button = startArea.indexOf('onClick={handleActivateCircle}');
    expect(button).toBeGreaterThan(startArea.indexOf('{!circle.isActive && recoveryStopped === true ? ('));
    expect(button).toBeGreaterThan(startArea.indexOf(') : ('));
  });

  it('the line promises nothing beyond the circle not starting again', () => {
    const line = page.match(/const START_STOPPED_LINE = "([^"]+)";/)?.[1] ?? '';
    expect(line).toBe("This circle is no longer running, so it can't be started again.");
    expect(line).not.toMatch(/pay|refund|deposit|return|back|money|fund/i);
  });

  it('the round controls say the same instead of pointing at Start', () => {
    const roundControls = between('{/* Round Controls', '<CycleEscrowPanel');
    const stoppedBox = between('{!circle.isActive && recoveryStopped === true ? (', ') : !circle.isActive ? (', roundControls);
    expect(stoppedBox).toContain('{START_STOPPED_LINE}');
    expect(stoppedBox).not.toContain('Start circle');
  });

  it('the Actions tile does not say "Before you start"', () => {
    expect(page).toContain("{circle.isActive ? 'Payout flow' : recoveryStopped === true ? 'No longer running' : 'Before you start'}");
  });

  it('the requirement message says the same, not a missing step', () => {
    const requirements = between('const getActivationRequirementMessage = () => {', 'if (circle.currentMembers < 3)');
    expect(requirements).toMatch(/if \(recoveryStopped === true\) \{\s*return START_STOPPED_LINE;\s*\}/);
  });
});

describe('an unread state holds Start', () => {
  it('the delegate gate treats it as a failed read: the couldn’t-check notice and Retry', () => {
    expect(page).toMatch(/readFailed: recoveryStatusError \|\| \(recoveryStatusKnown && recoveryStopped === null\),/);
  });

  it('handleActivateCircle holds it and reads again, before any confirmation', () => {
    const hold = handleActivate.indexOf('if (recoveryStopped !== false)');
    expect(hold).toBeGreaterThan(-1);
    expect(handleActivate.indexOf('setConfirmationModal(')).toBeGreaterThan(hold);
    expect(handleActivate.slice(hold)).toMatch(
      /if \(recoveryStopped !== false\) \{\s*toast\.error\(DELEGATE_SETTINGS_UNREAD\.title\);\s*void fetchRecoveryStatus\(\);\s*return;\s*\}/,
    );
  });

  it('the requirement message says it could not check', () => {
    const requirements = between('const getActivationRequirementMessage = () => {', 'if (circle.currentMembers < 3)');
    expect(requirements).toMatch(/if \(recoveryStopped === null\) \{\s*return DELEGATE_SETTINGS_UNREAD\.short;\s*\}/);
  });
});
