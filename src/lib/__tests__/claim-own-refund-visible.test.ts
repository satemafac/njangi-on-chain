import { claimOwnRefundVisible } from '../claim-own-refund-visible';

const base = { signedIn: true, recoveryRawState: 2, hasStopVote: false, deposit: null } as const;

describe('claimOwnRefundVisible', () => {
  it('keeps the old rule: stopped, no vote on record', () => {
    expect(claimOwnRefundVisible(base)).toBe(true);
    expect(claimOwnRefundVisible({ ...base, deposit: 'returned' })).toBe(true);
  });

  it('shows after a stop by vote when the deposit is still held', () => {
    expect(claimOwnRefundVisible({ ...base, hasStopVote: true, deposit: 'held' })).toBe(true);
    expect(claimOwnRefundVisible({ ...base, recoveryRawState: 3, hasStopVote: true, deposit: 'held' })).toBe(true);
    expect(claimOwnRefundVisible({ ...base, recoveryRawState: 3, deposit: 'held' })).toBe(true);
  });

  it('stays hidden after a stop by vote when nothing is held or the record is unread', () => {
    for (const deposit of ['returned', 'none', null] as const) {
      expect(claimOwnRefundVisible({ ...base, hasStopVote: true, deposit })).toBe(false);
    }
  });

  it('never shows on a circle the contract would refuse: not stopped', () => {
    for (const recoveryRawState of [0, 1, null, undefined]) {
      expect(claimOwnRefundVisible({ ...base, recoveryRawState, hasStopVote: true, deposit: 'held' })).toBe(false);
      expect(claimOwnRefundVisible({ ...base, recoveryRawState, deposit: 'held' })).toBe(false);
    }
  });

  it('never shows signed out', () => {
    expect(claimOwnRefundVisible({ ...base, signedIn: false, hasStopVote: true, deposit: 'held' })).toBe(false);
  });
});
