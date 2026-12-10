// organizer-next-step.ts — the "What's next" card at the top of the manage
// page: one next action for the organizer, and a short list of the steps
// around it.
//
// Phone walks found the organizer carrying the whole circle with no thread
// through it: invite, approve, set the order, wait for deposits, choose a
// delegate, Start, then open each round, wait for the pot, and at the end of
// a lap start the next one or close the circle. Every one of those already
// has its own control somewhere on the page. This file only decides which
// one comes next, from the values the page already reads (the same ones
// Start's own checks use, start-blocked-reason.ts and start-delegate-step.ts,
// and the round panel's stage), and says it in plain words.
//
// A value the page could not read is never taken as done: the card says it
// could not check, with the page's own retry, or that it is still checking.
// Nothing here signs anything; every action either scrolls to the control
// that does it or calls the same handler that control calls.

import type { EscrowStage } from './cycle-escrow-collect';
import { START_MIN_MEMBERS } from './start-blocked-reason';

/** Where a step's button goes, or the page handler it calls. */
export type OrganizerActionTarget =
  | 'invite'
  | 'approvals'
  | 'retry-requests'
  | 'members'
  | 'delegate'
  | 'retry-settings'
  | 'start'
  | 'rounds'
  | 'lap'
  | 'safety';

export type OrganizerStepKey =
  | 'invite'
  | 'approve'
  | 'order'
  | 'deposits'
  | 'delegate'
  | 'start'
  | 'round'
  | 'lap'
  | 'close';

/** 'checking' while its read is out; 'unknown' when the read failed. */
export type OrganizerStepStatus = 'done' | 'current' | 'upcoming' | 'checking' | 'unknown';

export interface OrganizerStep {
  key: OrganizerStepKey;
  /** i18n key of the step's short name. */
  labelKey: string;
  vars?: Record<string, string | number>;
  status: OrganizerStepStatus;
}

/**
 * The next action. Its words are i18n keys, except where the page already
 * holds the sentence (the delegate step, the away-settings notice, Start's
 * held reason): those come in as `text` and are shown as they are.
 */
export interface OrganizerNextAction {
  key: OrganizerStepKey | 'checking' | 'ended';
  title: { key: string; vars?: Record<string, string | number> } | { text: string };
  body: { key: string; vars?: Record<string, string | number> } | { text: string } | null;
  action: { label: { key: string } | { text: string }; target: OrganizerActionTarget } | null;
  /** 'unknown' when the card says it could not check, so it is never read as fine. */
  tone: 'next' | 'waiting' | 'unknown' | 'ended';
}

export interface OrganizerPlan {
  steps: OrganizerStep[];
  next: OrganizerNextAction;
}

export interface OrganizerNextStepInput {
  circleIsActive: boolean;
  /** Stopped or refunded as read; null while unread or when the read failed. */
  stopped: boolean | null;
  /** The circle's settings read is still out. */
  settingsLoading: boolean;
  /** The last read of the circle's settings failed. */
  settingsReadFailed: boolean;
  currentMembers: number;
  maxMembers: number;
  /** Join requests waiting: a count, 'checking' before the first answer, 'failed' when it did not read. */
  pendingRequests: number | 'checking' | 'failed';
  rotationSet: boolean;
  allDepositsPaid: boolean;
  /** Members with a security deposit in, and how many members there are. */
  depositsPaid: number;
  /**
   * The delegate, as Start's delegate gate sees it: 'not-needed' when the
   * circle has no away period or a valid delegate is set, else the step the
   * page shows (its own words), 'checking' or 'unread'.
   */
  delegate:
    | { kind: 'not-needed' }
    | { kind: 'step'; title: string; body: string; actionLabel: string }
    | { kind: 'checking'; text: string }
    | { kind: 'unread'; title: string; body: string; retryLabel: string };
  /** The away period needs a delegate: the step shows in the list. */
  delegateRequired: boolean;
  /** Start is held for a reason the list has no step for (where the circle stands). */
  startHeldReason: string | null;
  /** Start's own check passes. */
  canStart: boolean;
  /** Paused at the end of a lap (is_paused_after_cycle). */
  pausedAfterLap: boolean;
  /** The round panel's stage, and the round it shows; null before it reports. */
  round: { stage: EscrowStage; roundNo: number | null } | null;
  /** The planned close is available on this network. */
  closeAvailable: boolean;
  /** The organizer closed the circle (its close record), rather than a stop. */
  closedByOrganizer: boolean;
}

const step = (
  key: OrganizerStepKey,
  status: OrganizerStepStatus,
  vars?: Record<string, string | number>,
): OrganizerStep => ({ key, labelKey: `organizer.step.${key}`, status, ...(vars ? { vars } : {}) });

function setupSteps(input: OrganizerNextStepInput, current: OrganizerStepKey | null): OrganizerStep[] {
  const mark = (key: OrganizerStepKey, done: boolean, unread: 'checking' | 'unknown' | null = null): OrganizerStep =>
    step(key, key === current ? 'current' : done ? 'done' : unread ?? 'upcoming');
  const requestsUnread =
    input.pendingRequests === 'checking' ? 'checking' : input.pendingRequests === 'failed' ? 'unknown' : null;
  const steps = [
    mark('invite', input.currentMembers >= START_MIN_MEMBERS),
    mark('approve', input.pendingRequests === 0, requestsUnread),
    mark('order', input.rotationSet),
    mark('deposits', input.allDepositsPaid),
  ];
  if (input.delegateRequired) {
    steps.push(
      mark(
        'delegate',
        input.delegate.kind === 'not-needed',
        input.delegate.kind === 'checking' ? 'checking' : input.delegate.kind === 'unread' ? 'unknown' : null,
      ),
    );
  }
  steps.push(mark('start', false));
  return steps;
}

function runningSteps(input: OrganizerNextStepInput): OrganizerStep[] {
  const roundNo = input.round?.roundNo ?? null;
  const steps = [
    { ...step('start', 'done'), labelKey: 'organizer.step.started' },
    roundNo === null
      ? step('round', input.pausedAfterLap ? 'done' : 'current')
      : { ...step('round', input.pausedAfterLap ? 'done' : 'current', { round: roundNo }), labelKey: 'organizer.step.roundN' },
    step('lap', input.pausedAfterLap ? 'current' : 'upcoming'),
  ];
  if (input.closeAvailable) steps.push(step('close', 'upcoming'));
  return steps;
}

const keyed = (key: string, vars?: Record<string, string | number>) => (vars ? { key, vars } : { key });

function setupNext(input: OrganizerNextStepInput): { current: OrganizerStepKey | null; next: OrganizerNextAction } {
  // Requests first: approving them is how members arrive.
  if (typeof input.pendingRequests === 'number' && input.pendingRequests > 0) {
    return {
      current: 'approve',
      next: {
        key: 'approve',
        title: keyed('organizer.next.approve.title'),
        body: keyed(
          input.pendingRequests === 1 ? 'organizer.next.approve.bodyOne' : 'organizer.next.approve.bodyMany',
          { count: input.pendingRequests },
        ),
        action: { label: keyed('organizer.next.approve.action'), target: 'approvals' },
        tone: 'next',
      },
    };
  }
  if (input.pendingRequests === 'failed') {
    return {
      current: 'approve',
      next: {
        key: 'approve',
        title: keyed('organizer.next.requestsUnread.title'),
        body: keyed('organizer.next.requestsUnread.body'),
        action: { label: keyed('organizer.next.retry'), target: 'retry-requests' },
        tone: 'unknown',
      },
    };
  }
  if (input.currentMembers < START_MIN_MEMBERS) {
    return {
      current: 'invite',
      next: {
        key: 'invite',
        title: keyed('organizer.next.invite.title'),
        body: keyed('organizer.next.invite.body', {
          count: input.currentMembers,
          min: START_MIN_MEMBERS,
          max: input.maxMembers,
        }),
        action: { label: keyed('organizer.next.invite.action'), target: 'invite' },
        tone: 'next',
      },
    };
  }
  if (!input.rotationSet) {
    return {
      current: 'order',
      next: {
        key: 'order',
        title: keyed('organizer.next.order.title'),
        body: keyed('organizer.next.order.body'),
        action: { label: keyed('organizer.next.order.action'), target: 'members' },
        tone: 'next',
      },
    };
  }
  if (!input.allDepositsPaid) {
    return {
      current: 'deposits',
      next: {
        key: 'deposits',
        title: keyed('organizer.next.deposits.title'),
        body: keyed('organizer.next.deposits.body', { paid: input.depositsPaid, total: input.currentMembers }),
        action: { label: keyed('organizer.next.deposits.action'), target: 'members' },
        tone: 'waiting',
      },
    };
  }
  switch (input.delegate.kind) {
    case 'checking':
      return {
        current: 'delegate',
        next: { key: 'checking', title: { text: input.delegate.text }, body: null, action: null, tone: 'waiting' },
      };
    case 'unread':
      return {
        current: 'delegate',
        next: {
          key: 'delegate',
          title: { text: input.delegate.title },
          body: { text: input.delegate.body },
          action: { label: { text: input.delegate.retryLabel }, target: 'retry-settings' },
          tone: 'unknown',
        },
      };
    case 'step':
      return {
        current: 'delegate',
        next: {
          key: 'delegate',
          title: { text: input.delegate.title },
          body: { text: input.delegate.body },
          action: { label: { text: input.delegate.actionLabel }, target: 'delegate' },
          tone: 'next',
        },
      };
    default:
      break;
  }
  if (!input.canStart) {
    // Start is held for a reason no step above covers: say it as Start does.
    return {
      current: 'start',
      next: {
        key: 'start',
        title: keyed('organizer.next.startHeld.title'),
        body: input.startHeldReason ? { text: input.startHeldReason } : null,
        action: null,
        tone: 'waiting',
      },
    };
  }
  return {
    current: 'start',
    next: {
      key: 'start',
      title: keyed('organizer.next.start.title'),
      body: keyed('organizer.next.start.body'),
      action: { label: keyed('organizer.next.start.action'), target: 'start' },
      tone: 'next',
    },
  };
}

function roundNext(input: OrganizerNextStepInput): OrganizerNextAction {
  if (input.pausedAfterLap) {
    return {
      key: 'lap',
      title: keyed('organizer.next.lap.title'),
      body: keyed(input.closeAvailable ? 'organizer.next.lap.bodyWithClose' : 'organizer.next.lap.body'),
      action: { label: keyed('organizer.next.lap.action'), target: 'lap' },
      tone: 'next',
    };
  }
  const round = input.round;
  if (!round || round.stage === 'loading') {
    return { key: 'checking', title: keyed('organizer.next.roundChecking'), body: null, action: null, tone: 'waiting' };
  }
  const vars = round.roundNo === null ? undefined : { round: round.roundNo };
  const titled = (base: string) => keyed(round.roundNo === null ? `${base}.title` : `${base}.titleN`, vars);
  const seeRound = { label: keyed('organizer.next.seeRound'), target: 'rounds' as const };
  switch (round.stage) {
    case 'no-round-open':
      return {
        key: 'round',
        title: keyed('organizer.next.open.title'),
        body: keyed('organizer.next.open.body'),
        action: { label: keyed('organizer.next.open.action'), target: 'rounds' },
        tone: 'next',
      };
    case 'in-progress':
      return {
        key: 'round',
        title: titled('organizer.next.paying'),
        body: keyed('organizer.next.paying.body'),
        action: seeRound,
        tone: 'waiting',
      };
    case 'stalled':
      return {
        key: 'round',
        title: titled('organizer.next.stalled'),
        body: keyed('organizer.next.stalled.body'),
        action: seeRound,
        tone: 'next',
      };
    case 'full-waiting-for-claim':
      return {
        key: 'round',
        title: titled('organizer.next.full'),
        body: keyed('organizer.next.full.body'),
        action: seeRound,
        tone: 'waiting',
      };
    case 'claim-expired':
      return {
        key: 'round',
        title: titled('organizer.next.expired'),
        body: keyed('organizer.next.expired.body'),
        action: seeRound,
        tone: 'next',
      };
    case 'refunded':
      return {
        key: 'round',
        title: titled('organizer.next.refunded'),
        body: keyed('organizer.next.refunded.body'),
        action: { label: keyed('organizer.next.open.action'), target: 'rounds' },
        tone: 'next',
      };
    case 'completed':
      return {
        key: 'round',
        title: titled('organizer.next.done'),
        body: keyed('organizer.next.done.body'),
        action: seeRound,
        tone: 'next',
      };
    default:
      return { key: 'checking', title: keyed('organizer.next.roundChecking'), body: null, action: null, tone: 'waiting' };
  }
}

export function organizerPlan(input: OrganizerNextStepInput): OrganizerPlan {
  if (input.circleIsActive) {
    return { steps: runningSteps(input), next: roundNext(input) };
  }
  // Not running. Stopped or closed: nothing more to set up.
  if (input.stopped === true) {
    return {
      steps: [],
      next: {
        key: 'ended',
        title: keyed('organizer.next.ended.title'),
        body: keyed(input.closedByOrganizer ? 'organizer.next.ended.closed' : 'organizer.next.ended.stopped'),
        action: { label: keyed('organizer.next.ended.action'), target: 'safety' },
        tone: 'ended',
      },
    };
  }
  // Whether it was stopped did not read: never taken as "not started".
  if (input.stopped === null) {
    if (input.settingsReadFailed) {
      return {
        steps: [],
        next: {
          key: 'checking',
          title: keyed('organizer.next.unread.title'),
          body: keyed('organizer.next.unread.body'),
          action: { label: keyed('organizer.next.retry'), target: 'retry-settings' },
          tone: 'unknown',
        },
      };
    }
    return {
      steps: [],
      next: { key: 'checking', title: keyed('organizer.next.checking'), body: null, action: null, tone: 'waiting' },
    };
  }
  const { current, next } = setupNext(input);
  return { steps: setupSteps(input, current), next };
}

/** Every i18n key this file can hand the page, for the dictionary test. */
export const ORGANIZER_NEXT_STEP_KEYS: readonly string[] = [
  'organizer.next.heading',
  'organizer.next.retry',
  'organizer.next.checking',
  'organizer.next.unread.title',
  'organizer.next.unread.body',
  'organizer.next.ended.title',
  'organizer.next.ended.closed',
  'organizer.next.ended.stopped',
  'organizer.next.ended.action',
  'organizer.next.approve.title',
  'organizer.next.approve.bodyOne',
  'organizer.next.approve.bodyMany',
  'organizer.next.approve.action',
  'organizer.next.requestsUnread.title',
  'organizer.next.requestsUnread.body',
  'organizer.next.invite.title',
  'organizer.next.invite.body',
  'organizer.next.invite.action',
  'organizer.next.order.title',
  'organizer.next.order.body',
  'organizer.next.order.action',
  'organizer.next.deposits.title',
  'organizer.next.deposits.body',
  'organizer.next.deposits.action',
  'organizer.next.startHeld.title',
  'organizer.next.start.title',
  'organizer.next.start.body',
  'organizer.next.start.action',
  'organizer.next.lap.title',
  'organizer.next.lap.body',
  'organizer.next.lap.bodyWithClose',
  'organizer.next.lap.action',
  'organizer.next.roundChecking',
  'organizer.next.seeRound',
  'organizer.next.open.title',
  'organizer.next.open.body',
  'organizer.next.open.action',
  'organizer.next.paying.title',
  'organizer.next.paying.titleN',
  'organizer.next.paying.body',
  'organizer.next.stalled.title',
  'organizer.next.stalled.titleN',
  'organizer.next.stalled.body',
  'organizer.next.full.title',
  'organizer.next.full.titleN',
  'organizer.next.full.body',
  'organizer.next.expired.title',
  'organizer.next.expired.titleN',
  'organizer.next.expired.body',
  'organizer.next.refunded.title',
  'organizer.next.refunded.titleN',
  'organizer.next.refunded.body',
  'organizer.next.done.title',
  'organizer.next.done.titleN',
  'organizer.next.done.body',
  'organizer.step.invite',
  'organizer.step.approve',
  'organizer.step.order',
  'organizer.step.deposits',
  'organizer.step.delegate',
  'organizer.step.start',
  'organizer.step.started',
  'organizer.step.round',
  'organizer.step.roundN',
  'organizer.step.lap',
  'organizer.step.close',
  'organizer.step.status.done',
  'organizer.step.status.current',
  'organizer.step.status.upcoming',
  'organizer.step.status.checking',
  'organizer.step.status.unknown',
];
