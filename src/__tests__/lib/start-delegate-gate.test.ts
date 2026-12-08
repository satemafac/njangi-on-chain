/**
 * A failed read of the away settings is never "no delegate needed".
 *
 * Before this, the manage page's Start (Activate Circle) judged the delegate
 * from whatever snapshot it had. A failed refresh set an error flag but kept
 * the older snapshot, and nothing on the Start path looked at the flag, so
 * Start could go ahead on stale settings and meet the contract's delegate
 * aborts (68/71). These pin the hold, the plain wording and the retry.
 *
 * Synthetic addresses only; no network.
 */
import { readFileSync } from 'fs';
import path from 'path';
import {
  DELEGATE_SETTINGS_UNREAD,
  startDelegateGate,
  type StartDelegateGateInput,
} from '@/lib/start-delegate-step';

const repoRoot = path.resolve(__dirname, '../../..');
const read = (relative: string) => readFileSync(path.join(repoRoot, relative), 'utf8');

const ADDR = (digit: string) => '0x' + digit.repeat(64);
const ORGANIZER = ADDR('a');
const MEMBER = ADDR('b');

const ready: StartDelegateGateInput = {
  circleIsActive: false,
  settingsKnown: true,
  awayProtectionOn: true,
  configuredDelegate: MEMBER,
  organizerAddress: ORGANIZER,
  choosableMemberAddresses: [MEMBER],
  loading: false,
  readFailed: false,
};

describe('startDelegateGate', () => {
  it('is clear with current settings and a valid delegate', () => {
    expect(startDelegateGate(ready)).toEqual({ kind: 'clear' });
  });

  it('holds Start when the last read failed, even over a snapshot that looked fine', () => {
    expect(startDelegateGate({ ...ready, readFailed: true })).toEqual({ kind: 'unread' });
    expect(startDelegateGate({ ...ready, readFailed: true, awayProtectionOn: false })).toEqual({ kind: 'unread' });
  });

  it('holds Start when no settings were read back at all', () => {
    expect(startDelegateGate({ ...ready, settingsKnown: false })).toEqual({ kind: 'unread' });
  });

  it('holds Start while a read is in flight', () => {
    expect(startDelegateGate({ ...ready, loading: true })).toEqual({ kind: 'checking' });
    expect(startDelegateGate({ ...ready, loading: true, settingsKnown: false })).toEqual({ kind: 'checking' });
  });

  it('passes current settings on to the delegate step', () => {
    const gate = startDelegateGate({ ...ready, configuredDelegate: null });
    expect(gate.kind).toBe('step');
    expect(gate.kind === 'step' && gate.step.reason).toBe('none-set');
    expect(startDelegateGate({ ...ready, awayProtectionOn: false })).toEqual({ kind: 'clear' });
  });

  it('no longer applies once the circle has started', () => {
    expect(startDelegateGate({ ...ready, circleIsActive: true, readFailed: true })).toEqual({ kind: 'clear' });
  });

  it('speaks plainly', () => {
    for (const text of Object.values(DELEGATE_SETTINGS_UNREAD)) {
      expect(text).not.toMatch(
        /recovery|configuration|\bcycle|custody|admin|liveness|heart ?beat|next[- ]in[- ]command|auto[- ]?release|activat|snapshot/i,
      );
    }
    expect(DELEGATE_SETTINGS_UNREAD.title).toBe('We couldn’t check your delegate settings');
    expect(DELEGATE_SETTINGS_UNREAD.retryLabel).toBe('Retry');
  });
});

describe('the manage page holds Start on a failed read', () => {
  const page = read('src/pages/circle/[id]/manage/index.tsx');

  it('canActivate refuses while the last read has failed', () => {
    const start = page.indexOf('const canActivate = useMemo(');
    const body = page.slice(start, page.indexOf('\n  }, [', start));
    expect(body).toContain('if (recoveryStatusError) {');
    const deps = page.slice(page.indexOf('\n  }, [', start), page.indexOf(']);', start));
    expect(deps).toContain('recoveryStatusError');
  });

  it('a page refresh that reads the settings clears an earlier failure', () => {
    // Otherwise one transient failure keeps a healthy circle held behind
    // "We couldn't check your delegate settings" until Retry or the next poll.
    const start = page.indexOf('const fetchCircleDetails = async');
    const body = page.slice(start, page.indexOf('const fetchRecoveryStatus = useCallback', start));
    const writes = body.match(/setRecoveryStatus\(/g) ?? [];
    expect(writes.length).toBeGreaterThan(0);
    const cleared =
      body.match(/setRecoveryStatus\([^;]*\);\s*(?:\/\/[^\n]*\n\s*)*setRecoveryStatusError\(false\);/g) ?? [];
    expect(cleared).toHaveLength(writes.length);
    expect(body).not.toContain('setRecoveryStatusError(true)');
  });

  it('feeds the gate the read state', () => {
    const call = page.slice(page.indexOf('const delegateStartGate = startDelegateGate({'));
    const args = call.slice(0, call.indexOf('});'));
    expect(args).toContain('loading: loadingRecoveryStatus');
    expect(args).toContain('readFailed: recoveryStatusError');
  });

  it('Start refuses on unread or loading settings before the confirmation, and reads again', () => {
    const handler = page.slice(page.indexOf('const handleActivateCircle'));
    const guard = handler.indexOf("if (delegateStartGate.kind === 'unread' || delegateStartGate.kind === 'checking') {");
    const stepGuard = handler.indexOf('if (delegateStartStep) {');
    const confirm = handler.indexOf('setConfirmationModal(');
    expect(guard).toBeGreaterThan(-1);
    expect(stepGuard).toBeGreaterThan(guard);
    expect(confirm).toBeGreaterThan(stepGuard);
    const block = handler.slice(guard, stepGuard);
    expect(block).toContain('void fetchRecoveryStatus();');
    expect(block).toContain('return;');
  });

  it('shows the plain notice with Retry above Start, and the delegate step only on current settings', () => {
    const card = page.indexOf('data-testid="start-delegate-unread"');
    const stepCard = page.indexOf('data-testid="start-delegate-step"');
    const startButton = page.indexOf('onClick={handleActivateCircle}');
    expect(card).toBeGreaterThan(-1);
    expect(stepCard).toBeGreaterThan(card);
    expect(startButton).toBeGreaterThan(stepCard);
    const cardSource = page.slice(card, stepCard);
    expect(cardSource).toContain('{DELEGATE_SETTINGS_UNREAD.title}');
    expect(cardSource).toContain('onClick={() => void fetchRecoveryStatus()}');
    expect(cardSource).toContain('{DELEGATE_SETTINGS_UNREAD.retryLabel}');
    expect(page.slice(card - 400, card)).toContain("delegateStartGate.kind === 'unread'");
    expect(page.slice(stepCard - 400, stepCard)).toContain("delegateStartGate.kind === 'step'");
  });

  it('says why Start waits in plain words, not "recovery configuration"', () => {
    expect(page).not.toContain('Recovery configuration is still loading.');
    expect(page).not.toContain('Recovery configuration could not be loaded.');
    const message = page.slice(page.indexOf('const getActivationRequirementMessage = () => {'));
    const head = message.slice(0, message.indexOf('if (circle.isActive)'));
    expect(head).toContain('return DELEGATE_SETTINGS_UNREAD.checking;');
    expect(head).toContain('if (recoveryStatusError || !recoveryStatus) {');
    expect(head).toContain('return DELEGATE_SETTINGS_UNREAD.short;');
  });
});
