// start-delegate-step.ts — the manage page's "Choose a delegate first" step.
//
// A circle created with the away-period protection on cannot start without a
// delegate. `activate_circle` refuses it three ways (njangi_circles.move,
// activate_circle):
//
//   - no delegate set at all            → abort ERecoveryDelegateRequired (68)
//   - the delegate is the organizer     → abort EInvalidRecoveryDelegate (71)
//   - the delegate is not an active
//     member of the circle              → abort EInvalidRecoveryDelegate (71)
//
// Every member in the table counts as active (suspension and exit abort
// EDeprecated), so "active member" here means "a member of this circle who is
// not the organizer", the same list the delegate picker offers.
//
// The step is shown before Start so an organizer never reaches the abort: it
// names what is missing and leads to the picker. When nobody can be chosen yet
// (no approved members), it says so and leads to the member list instead.

import { normalizeRecoveryDelegateAddress } from './recovery-delegate';

export const START_DELEGATE_STEP_TITLE = 'Choose a delegate first';

export type StartDelegateStepReason = 'none-set' | 'is-organizer' | 'not-a-member' | 'no-members';

export interface StartDelegateStepAction {
  /** `pick` opens the delegate picker; `members` goes to the member list. */
  kind: 'pick' | 'members';
  label: string;
}

export interface StartDelegateStep {
  reason: StartDelegateStepReason;
  title: typeof START_DELEGATE_STEP_TITLE;
  body: string;
  action: StartDelegateStepAction;
}

export interface StartDelegateStepInput {
  /** The circle has already started: the step no longer applies. */
  circleIsActive: boolean;
  /** The away settings have been read. Unknown settings never block. */
  settingsKnown: boolean;
  /** The away-period protection is on for this circle. */
  awayProtectionOn: boolean;
  /** The delegate the circle has on chain, or null. */
  configuredDelegate: string | null | undefined;
  organizerAddress: string | null | undefined;
  /** Members other than the organizer: the people who can be chosen. */
  choosableMemberAddresses: readonly string[];
}

const PICK: StartDelegateStepAction = { kind: 'pick', label: 'Choose a delegate' };
const MEMBERS: StartDelegateStepAction = { kind: 'members', label: 'See your members' };

// The picker's own normalizer: lower case, 0x-prefixed, padded to 64 hex.
const norm = normalizeRecoveryDelegateAddress;

export function startDelegateStep(input: StartDelegateStepInput): StartDelegateStep | null {
  if (input.circleIsActive || !input.settingsKnown || !input.awayProtectionOn) return null;

  const delegate = norm(input.configuredDelegate);
  const organizer = norm(input.organizerAddress);
  const choosable = input.choosableMemberAddresses
    .map(norm)
    .filter((address): address is string => address !== null && address !== organizer);

  if (delegate && delegate !== organizer && choosable.includes(delegate)) return null;

  const base = { title: START_DELEGATE_STEP_TITLE } as const;

  if (choosable.length === 0) {
    return {
      ...base,
      reason: 'no-members',
      body:
        'This circle can’t start without a delegate, and your delegate has to be one of your members. Approve at least one member, then choose your delegate.',
      action: MEMBERS,
    };
  }

  if (!delegate) {
    return {
      ...base,
      reason: 'none-set',
      body:
        'This circle protects your members if you’re away, so it can’t start without a delegate: the member who gets the first chance to stop the circle if you’re away too long.',
      action: PICK,
    };
  }

  if (delegate === organizer) {
    return {
      ...base,
      reason: 'is-organizer',
      body: 'You can’t be your own delegate. Choose one of your members before you start.',
      action: PICK,
    };
  }

  return {
    ...base,
    reason: 'not-a-member',
    body: 'Your delegate is no longer a member of this circle. Choose another member before you start.',
    action: PICK,
  };
}

// ---------------------------------------------------------------------------
// When the away settings cannot be read.
//
// `startDelegateStep` only judges settings it has. A read that failed, or has
// not finished, says nothing about whether the circle needs a delegate: it is
// never "no delegate needed". The manage page holds Start in both cases, says
// so in plain words, and offers a retry, so an organizer never presses Start
// on a guess and meets the contract's delegate aborts (68/71).

export const DELEGATE_SETTINGS_UNREAD = {
  title: 'We couldn’t check your delegate settings',
  body:
    'You can’t start the circle until they load, so it never starts without the delegate it needs. ' +
    'Check your connection and try again.',
  short: 'We couldn’t check your delegate settings. Check your connection and try again.',
  checking: 'Checking your delegate settings…',
  retryLabel: 'Retry',
} as const;

export type StartDelegateGate =
  | { kind: 'clear' }
  | { kind: 'checking' }
  | { kind: 'unread' }
  | { kind: 'step'; step: StartDelegateStep };

export interface StartDelegateGateInput extends StartDelegateStepInput {
  /** A read of the away settings is in flight. */
  loading: boolean;
  /** The last read of the away settings failed (any snapshot is stale). */
  readFailed: boolean;
}

/** What stands between the organizer and Start, as far as the delegate goes. */
export function startDelegateGate(input: StartDelegateGateInput): StartDelegateGate {
  if (input.circleIsActive) return { kind: 'clear' };
  // A failed read wins over an older snapshot: the delegate may have changed.
  if (input.readFailed) return { kind: 'unread' };
  if (input.loading) return { kind: 'checking' };
  // Every circle has its settings on chain; none read back is a failed read.
  if (!input.settingsKnown) return { kind: 'unread' };
  const step = startDelegateStep(input);
  return step ? { kind: 'step', step } : { kind: 'clear' };
}
