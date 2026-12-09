/**
 * Two member-card claims on the manage page that a read could make false:
 * - "Not started" was shown whenever the circle was not active. A stopped or
 *   closed circle is not active either, so with its stop state unread (still
 *   loading, or the read failed) every card said "Not started" on a circle
 *   that ran.
 * - "Deposit returned" counted any refund. The emergency stop's refund event
 *   carries contributions and the deposit separately; contributions coming
 *   back is not the deposit coming back.
 * Synthetic ids only.
 */
import { readFileSync } from 'fs';
import path from 'path';
import {
  loadRecoveryExecutionDetail,
  loadRecoveryExecutionStatus,
  membersWithDepositReturned,
} from '@/lib/recovery-execution';
import { circleNotStarted, unreadMemberStatus } from '@/lib/manage-page-copy';

const root = path.resolve(__dirname, '../../..');
const manage = readFileSync(path.join(root, 'src/pages/circle/[id]/manage/index.tsx'), 'utf8');
const between = (text: string, from: string, to: string): string => {
  const start = text.indexOf(from);
  const end = text.indexOf(to, start + from.length);
  return start >= 0 && end > start ? text.slice(start, end) : '';
};

const refund = (member: string, contributions: string, deposit: string) => ({
  timestampMs: '2000',
  parsedJson: {
    circle_id: '0xc1',
    member,
    timestamp: '2000',
    sui_contributions_refunded: '0',
    sui_deposit_refunded: '0',
    stablecoin_contributions_refunded: contributions,
    stablecoin_deposit_refunded: deposit,
  },
});

const clientWith = () => ({
  queryEvents: jest.fn(async ({ query }: { query: { MoveEventType: string } }) => {
    const type = query.MoveEventType;
    const data = type.endsWith('::RecoveryExecutionStarted')
      ? [
          {
            timestampMs: '1000',
            parsedJson: {
              circle_id: '0xc1',
              timestamp: '1000',
              executor: '0xa0',
              member_count: '3',
              total_sui_refund: '0',
              total_stablecoin_refund: '400000',
              used_auto_release: false,
              trigger_role: '0',
            },
          },
        ]
      : type.endsWith('::RecoveryMemberRefunded')
        ? [refund('0xa1', '0', '50000'), refund('0xa2', '200000', '0'), refund('0xa3', '100000', '50000')]
        : [];
    return { data, hasNextPage: false, nextCursor: null };
  }),
});

describe('"Deposit returned" counts the deposit only', () => {
  it('keeps the status as it was and adds each member\'s deposit-only refund', async () => {
    const args = { packageId: '0x1', circleId: '0xc1' };
    const detail = await loadRecoveryExecutionDetail({ ...args, client: clientWith() as never });
    const status = await loadRecoveryExecutionStatus({ ...args, client: clientWith() as never });
    expect(detail?.status).toEqual(status);
    expect(status?.memberRefunds.map((entry) => [entry.member, entry.stablecoinRefundRaw])).toEqual([
      ['0xa1', 50000n],
      ['0xa2', 200000n],
      ['0xa3', 150000n],
    ]);
    expect(detail?.depositRefunds.map((entry) => [entry.member, entry.stablecoinDepositRaw])).toEqual([
      ['0xa1', 50000n],
      ['0xa2', 0n],
      ['0xa3', 50000n],
    ]);
  });

  it('a contributions-only refund gives no "Deposit returned"', async () => {
    const detail = await loadRecoveryExecutionDetail({ packageId: '0x1', circleId: '0xc1', client: clientWith() as never });
    const returned = membersWithDepositReturned(detail!.depositRefunds);
    expect(returned.has('0xa2')).toBe(false);
    expect([...returned]).toEqual(['0xa1', '0xa3']);
  });

  it('the manage page keys the badge on those amounts', () => {
    expect(manage).toContain('const detail = await loadRecoveryExecutionDetail({');
    expect(manage).toContain('setRecoveryDepositRefunds(detail?.depositRefunds ?? []);');
    expect(manage).toMatch(
      /const refundedMemberAddresses = useMemo\(\s*\(\) => membersWithDepositReturned\(recoveryDepositRefunds\),\s*\[recoveryDepositRefunds\],\s*\);/,
    );
  });
});

describe('"Not started" only for a circle that never started', () => {
  it('a circle not active after it ran is not "not started"', () => {
    expect(circleNotStarted({ isActive: false, currentCycle: 0 })).toBe(true);
    // Stopped or closed, with the stop state unread (null): not "Not started".
    expect(circleNotStarted({ isActive: false, currentCycle: 1 })).toBe(false);
    expect(circleNotStarted({ isActive: false, currentCycle: 4 })).toBe(false);
    expect(circleNotStarted({ isActive: true, currentCycle: 1 })).toBe(false);
    expect(circleNotStarted(null)).toBe(false);
  });

  it('says "Checking…" while the read is out and "Couldn’t check" after it failed', () => {
    expect(unreadMemberStatus(true)).toEqual({ label: 'Checking…', detail: 'Reading this circle’s status.' });
    expect(unreadMemberStatus(false)).toEqual({
      label: 'Couldn’t check',
      detail: 'Refresh to check this circle’s status.',
    });
  });

  it('the member cards use them, with the stop state unread', () => {
    const statusFn = between(manage, 'const getMemberContributionState = useCallback(', 'const refundedMemberAddresses = useMemo(');
    expect(statusFn).toMatch(/if \(circleNotStarted\(circle\)\) \{\s*return \{\s*label: 'Not started',/);
    expect(statusFn).not.toMatch(/!circle\.isActive \|\| contributionStatus\.currentCycle <= 0\) \{\s*return \{\s*label: 'Not started'/);
    expect(statusFn).toContain('const statusUnread = !circle || !circle.isActive;');
    expect(statusFn).toContain('? !circle || (loadingRecoveryStatus && !recoveryStatusError)');
    expect(statusFn).toContain(': !contributionStatusError;');
    expect(statusFn).toContain("return { ...unreadMemberStatus(checking), tone: 'stone', isRecipient: false };");
    // A stopped circle is still said first.
    expect(statusFn.indexOf('if (recoveryStopped === true) {')).toBeLessThan(statusFn.indexOf('if (circleNotStarted(circle)) {'));
  });
});
