// transaction-history-labels.ts — what each entry in the dashboard's
// transaction history says it was (NJA-4877).
//
// The history lists only the transactions the signed-in address made
// (transaction-history-notices.ts), so a label names something that person
// did. Labels come from the Move functions the app itself calls. Paying a
// share and collecting a payout had no rule here: the round panel calls
// `contribute_timed*` / `contribute_with_attestation` and
// `finalize_and_redeem*` / `redeem_claim`, so most of a member's history
// read "Contract Interaction".
//
// One transaction can hold several calls (a collect chains the advance, a
// re-open chains `release_open_round`). The first rule that matches wins, so
// the order of HISTORY_LABEL_RULES is the precedence. A call no rule knows
// keeps the neutral HISTORY_LABEL_OTHER_CALL.

export type HistoryLabelDirection = 'received' | 'sent' | 'mixed' | 'neutral';

export interface HistoryLabelInput {
  /** Each Move call as `module::function`, in the order the transaction made them. */
  functions: readonly string[];
  /** The full type of every event the transaction emitted. */
  eventTypes: readonly string[];
  direction: HistoryLabelDirection;
}

export const HISTORY_LABEL_PAID_SHARE = 'Paid your share';
export const HISTORY_LABEL_COLLECTED_PAYOUT = 'Collected your payout';
export const HISTORY_LABEL_OTHER_CALL = 'Contract Interaction';

interface HistoryLabelRule {
  label: string;
  /** Function names, matched as the `::name` end of `module::function`. */
  functions: readonly string[];
  /** Event type fragments that also select this label. */
  events?: readonly string[];
}

const OPEN_ROUND_FUNCTIONS = [
  'open_cycle',
  'open_cycle_with_gate',
  'open_cycle_stable',
  'open_cycle_stable_with_gate',
  'open_cycle_indexed',
  'open_cycle_indexed_with_gate',
  'open_cycle_stable_indexed',
  'open_cycle_stable_indexed_with_gate',
  'open_round',
  'open_round_with_gate',
] as const;

export const HISTORY_LABEL_RULES: readonly HistoryLabelRule[] = [
  {
    label: 'Security Deposit',
    functions: ['member_deposit_security_deposit', 'post_security_deposit'],
  },
  {
    label: HISTORY_LABEL_PAID_SHARE,
    functions: [
      'contribute',
      'contribute_with_attestation',
      'contribute_timed',
      'contribute_timed_with_attestation',
      'contribute_round',
      'contribute_round_with_attestation',
      'contribute_stablecoin',
      'contribute_to_circle',
    ],
  },
  {
    label: 'Deposit Return',
    functions: ['refund_asset', 'claim_own_refund'],
    events: ['SecurityDepositReturned'],
  },
  {
    label: HISTORY_LABEL_COLLECTED_PAYOUT,
    functions: [
      'finalize_and_redeem',
      'finalize_and_redeem_with_attestation',
      'redeem_claim',
      'claim_payout',
    ],
  },
  // The permissionless legacy trigger: whoever signs it pays the recipient
  // from the circle, so it is not "your" payout.
  { label: 'Payout', functions: ['trigger_payout'] },
  { label: 'Opened a round', functions: OPEN_ROUND_FUNCTIONS },
  { label: 'Sent the contributions back', functions: ['refund_expired_claim'] },
  {
    label: 'Cancelled a round and sent the shares back',
    functions: ['cancel_unfinalized_escrow', 'cancel_unfinalized_escrow_for_recovery'],
  },
  { label: 'Moved to the next round', functions: ['advance_circle_after_claim'] },
  { label: 'Resumed the cycle', functions: ['resume_cycle'] },
  {
    label: 'Set the payout order',
    functions: ['reorder_rotation_positions_entry', 'set_rotation_position'],
  },
  { label: 'Create Circle', functions: ['create_circle', 'create_circle_with_asset'] },
  { label: 'Join Circle', functions: ['join_circle'] },
  // The organizer signs these: they let other people in, they join nothing.
  { label: 'Approved new members', functions: ['admin_approve_member', 'admin_approve_members'] },
  { label: 'Removed a member', functions: ['admin_remove_member', 'admin_remove_member_asset'] },
  { label: 'Proposed an emergency stop', functions: ['propose_emergency_stop'] },
  { label: 'Voted on an emergency stop', functions: ['vote_emergency_stop'] },
  { label: 'Delete Circle', functions: ['delete_circle'] },
  { label: 'Started the circle', functions: ['activate_circle'] },
];

const callsOneOf = (functions: readonly string[], names: readonly string[]): boolean =>
  functions.some((value) => names.some((name) => value.endsWith(`::${name}`)));

/** The label of one history entry. */
export function transactionHistoryLabel({ functions, eventTypes, direction }: HistoryLabelInput): string {
  for (const rule of HISTORY_LABEL_RULES) {
    const byEvent = rule.events?.some((fragment) => eventTypes.some((type) => type.includes(fragment))) ?? false;
    if (byEvent || callsOneOf(functions, rule.functions)) return rule.label;
  }

  if (
    functions.some(
      (value) => value.includes('swap') || value.endsWith('::deposit') || value.endsWith('::swap_b2a'),
    )
  ) {
    return 'Swap';
  }

  if (functions.length > 0) return HISTORY_LABEL_OTHER_CALL;
  if (direction === 'received') return 'Receive';
  if (direction === 'sent') return 'Send';
  return 'Transaction';
}
