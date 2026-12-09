/**
 * After the organizer's planned close (`complete_circle`, which stops the
 * circle with trigger role ADMIN_COMPLETION, then returns every deposit), the
 * manage page said:
 * - "Path · Members' vote": the label only knew vote or auto-release;
 * - "Circle stopped · Refunds sent", under "Emergency Stop": the stop's words;
 * - "Deposit pending" twice on every member card: the returned deposit
 *   clears the flag the badge reads, and the status badge repeated it.
 * It also kept offering "Edit Rotation Order" and the away-period card.
 * Synthetic ids only.
 */
import { readFileSync } from 'fs';
import path from 'path';
import { loadRecoveryExecutionStatus } from '@/lib/recovery-execution';
import { STOP_PATH_LABEL, stopPathLabel } from '@/lib/organizer-away-copy';
import { safetyTile } from '@/lib/manage-page-copy';

const root = path.resolve(__dirname, '../../..');
const manage = readFileSync(path.join(root, 'src/pages/circle/[id]/manage/index.tsx'), 'utf8');
const between = (text: string, from: string, to: string): string => {
  const start = text.indexOf(from);
  const end = text.indexOf(to, start + from.length);
  return start >= 0 && end > start ? text.slice(start, end) : '';
};

describe('the stop path follows the stop event\'s trigger role', () => {
  it('reads trigger role 3 as the organizer\'s close', async () => {
    const page = (data: unknown[]) => ({ data, hasNextPage: false, nextCursor: null });
    const client = {
      queryEvents: jest
        .fn()
        .mockResolvedValueOnce(
          page([
            {
              timestampMs: '1000',
              parsedJson: {
                circle_id: '0xc1',
                timestamp: '1000',
                executor: '0xa1',
                member_count: '3',
                total_sui_refund: '0',
                total_stablecoin_refund: '150000',
                used_auto_release: false,
                trigger_role: '3',
              },
            },
          ]),
        )
        .mockResolvedValueOnce(page([]))
        .mockResolvedValueOnce(page([])),
    };
    const status = await loadRecoveryExecutionStatus({ client: client as never, packageId: '0x1', circleId: '0xc1' });
    expect(status?.triggerRole).toBe('admin_completion');
    expect(stopPathLabel(status!)).toBe('Closed by the organizer');
  });

  it.each([
    ['admin_completion', false, STOP_PATH_LABEL.organizerClosed],
    ['vote_execution', false, STOP_PATH_LABEL.memberVote],
    ['delegate', true, STOP_PATH_LABEL.organizerAway],
    ['member_fallback', true, STOP_PATH_LABEL.organizerAway],
    [null, true, STOP_PATH_LABEL.organizerAway],
    [null, false, STOP_PATH_LABEL.memberVote],
  ] as const)('%s (auto-release %s) → %s', (triggerRole, usedAutoRelease, label) => {
    expect(stopPathLabel({ triggerRole, usedAutoRelease })).toBe(label);
  });

  it('the manage page uses it', () => {
    expect(manage).toContain('{stopPathLabel(recoveryExecution)}');
    expect(manage).not.toContain('recoveryExecution.usedAutoRelease ? STOP_PATH_LABEL');
  });
});

describe('a closed circle is said as closed, not as an emergency stop', () => {
  const running = { statusKnown: true, loadError: false, rawState: 0, proposal: null };

  it('the Safety tile', () => {
    expect(safetyTile({ ...running, rawState: 3, closedByOrganizer: true })).toEqual({
      eyebrow: 'Safety',
      title: 'Circle closed',
      detail: 'Deposits returned',
    });
    expect(safetyTile({ ...running, rawState: 2, closedByOrganizer: true }).title).toBe('Circle closed');
    expect(safetyTile({ ...running, rawState: 3 })).toEqual({ eyebrow: 'Safety', title: 'Circle stopped', detail: 'Refunds sent' });
  });

  it('reads the close record as the circle page does, once the circle is stopped', () => {
    const effect = between(manage, 'readCircleCompletion(getReadingSuiClient(), id)', '}, [id, recoveryStopped]);');
    expect(effect).toContain('setCompletionRecord(record)');
    expect(manage).toContain('closedByOrganizer: completionRecord !== null,');
  });

  it('the section heading, its sentence and the banner', () => {
    expect(manage).toContain("{completionRecord ? 'Circle closed' : 'Emergency Stop'}");
    expect(manage).toMatch(
      /The organizer closed this circle on \{new Date\(completionRecord\.completedAtMs\)\.toLocaleDateString\(\)\}\{' '\}\s*after lap \{completionRecord\.cycleNo\}\. Every security deposit goes back to the member who paid it,\s*and no new round can be opened\./,
    );
    expect(manage).toContain("{completionRecord ? 'The circle is closed.' : 'The circle has stopped.'}");
  });
});

describe('member cards', () => {
  const statusFn = between(manage, 'const getMemberContributionState = useCallback(', 'const refundedMemberAddresses = useMemo(');

  it('the status badge never repeats the deposit badge', () => {
    expect(statusFn.length).toBeGreaterThan(0);
    expect(statusFn).not.toContain("'Deposit pending'");
    expect(statusFn).toContain("label: completionRecord ? 'Circle closed' : 'Circle stopped',");
    expect(statusFn).toContain("label: 'Not started',");
  });

  it('on a stopped circle the deposit badge says "Deposit returned" only with a refund event, else nothing', () => {
    const badge = between(manage, '{recoveryStopped === true ? (', "{member.depositPaid ? 'Deposit paid' : 'Deposit pending'}");
    expect(badge).toContain('refundedMemberAddresses.has(member.address.toLowerCase()) && (');
    expect(badge).toContain('Deposit returned');
    expect(badge).not.toContain('Deposit pending');
  });
});

describe('controls that only make sense on a running circle', () => {
  it('"Edit Rotation Order" is not offered once the circle is stopped', () => {
    expect(manage).toContain('{!isEditingRotation && recoveryStopped !== true && (');
  });

  it('the away-period card is not shown once the circle is stopped', () => {
    const gate = between(manage, '{recoveryStopped !== true && (', '<p className={sectionEyebrowClass}>{ORGANIZER_AWAY_EYEBROW_FOR_ORGANIZER}</p>');
    expect(gate).toContain('<div className={panelCardClass}>');
  });

  it('the refund totals show the circle\'s own coin, and the other only when it was refunded', () => {
    expect(manage).toContain('{(refundCoinIsSui !== false || recoveryExecution.totalSuiRefundRaw > 0n) && (');
    expect(manage).toContain('{(refundCoinIsSui !== true || recoveryExecution.totalStablecoinRefundRaw > 0n) && (');
  });
});
