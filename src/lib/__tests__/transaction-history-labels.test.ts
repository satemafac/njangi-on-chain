/**
 * NJA-4877: the transaction history named paying a share and collecting a
 * payout "Contract Interaction", because the label rules did not know the
 * Move functions the round panel calls. These pin each label to the real
 * entry names, and the precedence when one transaction makes several calls.
 */
import { SPONSORABLE_MOVE_FUNCTIONS } from '../gas-sponsorship';
import {
  HISTORY_LABEL_COLLECTED_PAYOUT,
  HISTORY_LABEL_OTHER_CALL,
  HISTORY_LABEL_PAID_SHARE,
  transactionHistoryLabel,
  type HistoryLabelDirection,
} from '../transaction-history-labels';

const PKG = `0x${'1'.repeat(64)}`;

const label = (
  calls: string[],
  { events = [], direction = 'sent' }: { events?: string[]; direction?: HistoryLabelDirection } = {},
) =>
  transactionHistoryLabel({
    functions: calls,
    eventTypes: events.map((name) => `${PKG}::njangi_circles::${name}`),
    direction,
  });

describe('transaction history labels', () => {
  it('names every share payment the round panel can make "Paid your share"', () => {
    for (const fn of [
      'contribute',
      'contribute_with_attestation',
      'contribute_timed',
      'contribute_timed_with_attestation',
      'contribute_round',
      'contribute_round_with_attestation',
    ]) {
      expect(label([`njangi_cycle_escrow::${fn}`])).toBe(HISTORY_LABEL_PAID_SHARE);
    }
    expect(HISTORY_LABEL_PAID_SHARE).toBe('Paid your share');
  });

  it('names a collect "Collected your payout", also when it chains the advance', () => {
    for (const fn of ['finalize_and_redeem', 'finalize_and_redeem_with_attestation', 'redeem_claim']) {
      expect(label([`njangi_cycle_escrow::${fn}`], { direction: 'received' })).toBe(HISTORY_LABEL_COLLECTED_PAYOUT);
      expect(
        label([`njangi_cycle_escrow::${fn}`, 'njangi_cycle_escrow::advance_circle_after_claim'], {
          direction: 'received',
        }),
      ).toBe(HISTORY_LABEL_COLLECTED_PAYOUT);
    }
    // redeem_claim's PTB reads the recipient first.
    expect(
      label(['njangi_cycle_escrow::recipient', 'njangi_cycle_escrow::redeem_claim'], { direction: 'received' }),
    ).toBe(HISTORY_LABEL_COLLECTED_PAYOUT);
    expect(label(['njangi_payments::claim_payout'], { direction: 'received' })).toBe(HISTORY_LABEL_COLLECTED_PAYOUT);
    expect(HISTORY_LABEL_COLLECTED_PAYOUT).toBe('Collected your payout');
  });

  it('gives every contribute, collect and open the app can have sponsored a label of its own', () => {
    const roundCalls = SPONSORABLE_MOVE_FUNCTIONS.filter((target) =>
      /::(contribute|finalize_and_redeem|redeem_claim|open_cycle|open_round)/.test(target),
    );
    expect(roundCalls.length).toBeGreaterThanOrEqual(15);
    for (const target of roundCalls) {
      expect([target, label([target])]).not.toEqual([target, HISTORY_LABEL_OTHER_CALL]);
    }
  });

  it('names the organizer round steps in plain words', () => {
    expect(label(['njangi_cycle_escrow::open_cycle_stable_indexed'])).toBe('Opened a round');
    expect(label(['njangi_cycle_escrow::open_round_with_gate'])).toBe('Opened a round');
    // A re-open after a refunded round chains the release ahead of the open.
    expect(label(['njangi_cycle_escrow::release_open_round', 'njangi_cycle_escrow::open_cycle'])).toBe(
      'Opened a round',
    );
    expect(label(['njangi_cycle_escrow::advance_circle_after_claim'])).toBe('Moved to the next round');
    expect(label(['njangi_circles::resume_cycle'])).toBe('Resumed the cycle');
    expect(label(['njangi_circles::reorder_rotation_positions_entry'])).toBe('Set the payout order');
    expect(label(['njangi_circles::set_rotation_position'])).toBe('Set the payout order');
    expect(label(['njangi_circles::admin_approve_members'])).toBe('Approved new members');
    expect(label(['njangi_circles::admin_approve_member'])).toBe('Approved new members');
    expect(label(['njangi_circles::admin_remove_member'])).toBe('Removed a member');
    expect(label(['njangi_circles::propose_emergency_stop'])).toBe('Proposed an emergency stop');
    expect(label(['njangi_circles::vote_emergency_stop'])).toBe('Voted on an emergency stop');
  });

  it('names the two ways a round sends shares back after the words on their buttons', () => {
    expect(label(['njangi_cycle_escrow::refund_expired_claim'])).toBe('Sent the contributions back');
    expect(label(['njangi_cycle_escrow::cancel_unfinalized_escrow'])).toBe(
      'Cancelled a round and sent the shares back',
    );
    expect(label(['njangi_cycle_escrow::cancel_unfinalized_escrow_for_recovery'])).toBe(
      'Cancelled a round and sent the shares back',
    );
  });

  it('keeps the labels that already read right', () => {
    expect(label(['njangi_circles::post_security_deposit'])).toBe('Security Deposit');
    expect(
      label(['njangi_circles::acknowledge_migration_state', 'njangi_circles::member_deposit_security_deposit']),
    ).toBe('Security Deposit');
    expect(label(['njangi_circles::refund_asset'], { direction: 'received' })).toBe('Deposit Return');
    expect(label(['njangi_circles::claim_own_refund'], { direction: 'received' })).toBe('Deposit Return');
    // A removal that hands the deposit back is a deposit return first.
    expect(
      label(['njangi_circles::admin_remove_member_asset'], { events: ['SecurityDepositReturned'] }),
    ).toBe('Deposit Return');
    expect(label(['njangi_payments::trigger_payout'])).toBe('Payout');
    expect(label(['njangi_circles::create_circle_with_asset'])).toBe('Create Circle');
    expect(label(['njangi_circles::join_circle'])).toBe('Join Circle');
    expect(label(['njangi_circles::delete_circle'])).toBe('Delete Circle');
    expect(label(['njangi_circles::activate_circle'])).toBe('Started the circle');
    expect(label(['some_dex::swap_a2b'])).toBe('Swap');
  });

  it('keeps a neutral label for a call it does not know, and never guesses', () => {
    expect(label(['njangi_circles::heartbeat_admin_liveness'])).toBe(HISTORY_LABEL_OTHER_CALL);
    expect(label(['njangi_circles::declare_migration_state'])).toBe(HISTORY_LABEL_OTHER_CALL);
    expect(label(['other_module::contribute_later'])).toBe(HISTORY_LABEL_OTHER_CALL);
    expect(label(['other_module::my_redeem_claim_helper'])).toBe(HISTORY_LABEL_OTHER_CALL);
  });

  it('falls back to the direction of the money when the transaction made no Move call', () => {
    expect(label([], { direction: 'received' })).toBe('Receive');
    expect(label([], { direction: 'sent' })).toBe('Send');
    expect(label([], { direction: 'neutral' })).toBe('Transaction');
    expect(label([], { direction: 'mixed' })).toBe('Transaction');
  });
});
