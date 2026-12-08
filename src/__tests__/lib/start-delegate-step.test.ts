/**
 * "Choose a delegate first": with the away-period protection on (now the
 * default), a circle cannot start until it has a delegate the contract
 * accepts. These pin the step's rules to activate_circle's own checks and
 * keep the manage page from ever sending Start into the abort.
 *
 * Synthetic addresses only; no network.
 */
import { readFileSync } from 'fs';
import path from 'path';
import {
  START_DELEGATE_STEP_TITLE,
  startDelegateStep,
  type StartDelegateStepInput,
} from '@/lib/start-delegate-step';

const repoRoot = path.resolve(__dirname, '../../..');
const read = (relative: string) => readFileSync(path.join(repoRoot, relative), 'utf8');

const ADDR = (digit: string) => '0x' + digit.repeat(64);
const ORGANIZER = ADDR('a');
const MEMBER_1 = ADDR('b');
const MEMBER_2 = ADDR('c');
const STRANGER = ADDR('d');

const base: StartDelegateStepInput = {
  circleIsActive: false,
  settingsKnown: true,
  awayProtectionOn: true,
  configuredDelegate: null,
  organizerAddress: ORGANIZER,
  choosableMemberAddresses: [MEMBER_1, MEMBER_2],
};

describe('startDelegateStep', () => {
  it('asks for a delegate when none is set, and leads to the picker', () => {
    const step = startDelegateStep(base);
    expect(step).not.toBeNull();
    expect(step!.reason).toBe('none-set');
    expect(step!.title).toBe('Choose a delegate first');
    expect(step!.action).toEqual({ kind: 'pick', label: 'Choose a delegate' });
  });

  it('clears once a member is the delegate', () => {
    expect(startDelegateStep({ ...base, configuredDelegate: MEMBER_2 })).toBeNull();
  });

  it('matches addresses however they are written', () => {
    const upperCase = '0x' + 'B'.repeat(64);
    expect(startDelegateStep({ ...base, configuredDelegate: upperCase })).toBeNull();
  });

  it('refuses the organizer as their own delegate (contract abort 71)', () => {
    const step = startDelegateStep({ ...base, configuredDelegate: ORGANIZER });
    expect(step?.reason).toBe('is-organizer');
    expect(step?.action.kind).toBe('pick');
  });

  it('refuses a delegate who is no longer a member (contract abort 71)', () => {
    const step = startDelegateStep({ ...base, configuredDelegate: STRANGER });
    expect(step?.reason).toBe('not-a-member');
    expect(step?.action.kind).toBe('pick');
  });

  it('never offers the organizer as someone to choose', () => {
    const step = startDelegateStep({
      ...base,
      configuredDelegate: ORGANIZER,
      choosableMemberAddresses: [ORGANIZER],
    });
    expect(step?.reason).toBe('no-members');
  });

  it('leads to the member list when nobody can be chosen yet', () => {
    const step = startDelegateStep({ ...base, choosableMemberAddresses: [] });
    expect(step?.reason).toBe('no-members');
    expect(step?.action).toEqual({ kind: 'members', label: 'See your members' });
    expect(step?.body).toMatch(/Approve at least one member/);
  });

  it('does not apply when the protection is off, the circle has started, or the settings are unread', () => {
    expect(startDelegateStep({ ...base, awayProtectionOn: false })).toBeNull();
    expect(startDelegateStep({ ...base, circleIsActive: true })).toBeNull();
    expect(startDelegateStep({ ...base, settingsKnown: false })).toBeNull();
  });

  it('speaks plainly', () => {
    const steps = [
      startDelegateStep(base),
      startDelegateStep({ ...base, configuredDelegate: ORGANIZER }),
      startDelegateStep({ ...base, configuredDelegate: STRANGER }),
      startDelegateStep({ ...base, choosableMemberAddresses: [] }),
    ];
    for (const step of steps) {
      for (const text of [step!.title, step!.body, step!.action.label]) {
        expect(text).not.toMatch(
          /\bcycle|custody|admin|liveness|heart ?beat|next[- ]in[- ]command|auto[- ]?release|activat|Delegate required/i,
        );
      }
    }
  });
});

describe('the step follows the contract’s start checks', () => {
  it('activate_circle still refuses a missing delegate, the organizer, and a non-member', () => {
    const move = read('move/sources/njangi_circles.move');
    const start = move.indexOf('if (config::is_auto_release_enabled(&circle.id)) {');
    expect(start).toBeGreaterThan(-1);
    const block = move.slice(start, move.indexOf('circle.is_active = true;', start));
    expect(block).toContain('config::assert_auto_release_delegate_requirement(true, &next_in_command);');
    expect(block).toContain('assert!(delegate != circle.admin, EInvalidRecoveryDelegate);');
    expect(block).toContain(
      'assert!(can_active_member_trigger_auto_release(circle, delegate), EInvalidRecoveryDelegate);',
    );
  });
});

describe('the manage page shows the step before Start', () => {
  const page = read('src/pages/circle/[id]/manage/index.tsx');

  it('computes the step from the circle’s away settings and its members', () => {
    expect(page).toContain("import { startDelegateStep, type StartDelegateStep } from '@/lib/start-delegate-step';");
    const call = page.slice(page.indexOf('const delegateStartStep = startDelegateStep({'));
    const args = call.slice(0, call.indexOf('});'));
    expect(args).toContain('awayProtectionOn: recoveryStatus?.autoReleaseEnabled === true');
    expect(args).toContain('configuredDelegate: recoveryStatus?.nextInCommand ?? null');
    expect(args).toContain('organizerAddress: circle?.admin');
    expect(args).toContain('eligibleRecoveryDelegateMembers.map((member) => member.address)');
  });

  it('Start refuses before the confirmation, and leads to the picker instead', () => {
    const handler = page.slice(page.indexOf('const handleActivateCircle'));
    const guard = handler.indexOf('if (delegateStartStep) {');
    const lead = handler.indexOf('followDelegateStartStep(delegateStartStep);');
    const confirm = handler.indexOf('setConfirmationModal(');
    expect(guard).toBeGreaterThan(-1);
    expect(lead).toBeGreaterThan(guard);
    expect(confirm).toBeGreaterThan(lead);
    expect(handler.slice(guard, confirm)).toContain('return;');
  });

  it('the visible step sits above the Start button and its action opens the picker', () => {
    const card = page.indexOf('data-testid="start-delegate-step"');
    const startButton = page.indexOf('onClick={handleActivateCircle}');
    expect(card).toBeGreaterThan(-1);
    expect(startButton).toBeGreaterThan(card);
    const cardSource = page.slice(card, startButton);
    expect(cardSource).toContain('{delegateStartStep.title}');
    expect(cardSource).toContain('onClick={() => followDelegateStartStep(delegateStartStep)}');

    const follow = page.slice(page.indexOf('const followDelegateStartStep'));
    const body = follow.slice(0, follow.indexOf('\n  };\n'));
    expect(body).toContain("scrollToManageSection('members')");
    expect(body).toContain('setIsEditingRecoveryDelegate(true)');
    expect(body).toContain("document.getElementById('manage-recovery-delegate')");
    expect(body).toContain("picker.scrollIntoView({ behavior: 'smooth', block: 'center' })");
    expect(body).toContain('picker.focus(');
    expect(body).toContain("scrollToManageSection('recovery')");
    expect(page).toContain('id="manage-recovery-delegate"');
  });

  it('uses the exact title', () => {
    expect(START_DELEGATE_STEP_TITLE).toBe('Choose a delegate first');
  });
});
