// safety-disclosure.ts — when the safety cards (away period, delegate,
// emergency stop) show in full, and when they fold into one line.
//
// Phone walks found a brand-new, healthy circle opening with screens of
// "what if the organizer disappears" and "stop the circle": true, and
// worth knowing, but nothing anyone had to act on. Before Start and while
// everything is running normally, the circle page and the manage page now
// show one calm line, with the full cards one tap away. They show in full,
// unasked, whenever they matter: a stop vote is open or passed, the circle
// is stopped or its refunds are running, or the organizer's away period has
// run out (the delegate or the members can stop the circle now).
//
// Only what was read counts. While the circle's settings are loading the
// line says it is checking; when the read failed it says it couldn't check,
// with a retry. Neither is ever shown as "nothing needs you".

export type SafetyFullReason =
  | 'vote-open'
  | 'vote-passed'
  | 'stopped'
  | 'refunds-running'
  | 'refunded'
  | 'away-period-over'
  | 'state-unknown';

export type SafetyView =
  | { kind: 'checking' }
  | { kind: 'unread' }
  | { kind: 'quiet' }
  | { kind: 'full'; reason: SafetyFullReason };

export interface SafetyViewInput {
  /** The circle's settings (its recovery state) have been read. */
  statusKnown: boolean;
  /** The last read of the circle's settings failed. */
  readFailed: boolean;
  /** The contract's recovery state: 0 running, 1 vote open, 2 stopped, 3 refunded. */
  rawState: number | null;
  /** The latest stop vote's phase, if there is one. */
  proposalPhase: 'pending' | 'passed' | 'failed' | null;
  /** Refunds after a stop have begun. */
  refundsStarted: boolean;
  /** The away period has run out: the circle can be stopped without a vote. */
  awayPeriodOver: boolean;
}

export function safetyView(input: SafetyViewInput): SafetyView {
  // What a read did find still counts: a stop or a vote is shown in full
  // even when a later refresh failed.
  if (input.rawState === 2) return { kind: 'full', reason: input.refundsStarted ? 'refunds-running' : 'stopped' };
  if (input.rawState === 3) return { kind: 'full', reason: 'refunded' };
  if (input.refundsStarted) return { kind: 'full', reason: 'refunds-running' };
  if (input.proposalPhase === 'pending' || input.rawState === 1) return { kind: 'full', reason: 'vote-open' };
  if (input.proposalPhase === 'passed') return { kind: 'full', reason: 'vote-passed' };
  if (input.readFailed) return { kind: 'unread' };
  if (!input.statusKnown || input.rawState === null) return { kind: 'checking' };
  if (input.rawState !== 0) return { kind: 'full', reason: 'state-unknown' };
  if (input.awayPeriodOver) return { kind: 'full', reason: 'away-period-over' };
  // Running (or not started yet), no vote open, the away period not run out.
  // A vote that failed is over and needs nothing.
  return { kind: 'quiet' };
}

/** The i18n keys of the one-line summary (SafetySummary). */
export const SAFETY_SUMMARY_KEYS = [
  'safety.summary.eyebrow',
  'safety.summary.quiet',
  'safety.summary.show',
  'safety.summary.hide',
  'safety.summary.checking',
  'safety.summary.unread',
  'safety.summary.retry',
] as const;
