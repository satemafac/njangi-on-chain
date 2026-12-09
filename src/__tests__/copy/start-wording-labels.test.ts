/**
 * The organizer's button says "Start circle". The labels that describe that
 * step say "start" too: the transaction history's entry for it, the circle
 * page's status badge, "Next payout" and the WhatsApp /status reply. None
 * of them says "activate" or "activation" any more.
 *
 * The WhatsApp reply's status word also tells a circle that never started
 * from one that ran and is no longer running (stopped or closed): before,
 * both read "Pending Activation".
 */
jest.mock('@/services/network-config', () => ({
  getNetworkConfig: jest.fn(() => ({ rpcUrl: 'http://localhost:9000' })),
}));
jest.mock('@/services/sui-rpc-failover', () => ({
  getPooledSuiClient: jest.fn(),
}));
jest.mock('@/lib/sui-read', () => ({
  readObject: jest.fn(),
  queryEventsCached: jest.fn(),
}));
jest.mock('@/lib/circle-chain', () => ({
  resolveCircleLifecycleState: jest.fn(),
}));
jest.mock('@/services/join-request-database', () => ({
  __esModule: true,
  default: { getUserByAddress: jest.fn(async () => null) },
}));

import { HISTORY_LABEL_RULES, transactionHistoryLabel } from '@/lib/transaction-history-labels';
import { circleStatusBadge, type CircleStatusInput } from '@/lib/circle-status-badge';
import { nextPayoutView } from '@/lib/next-payout';
import {
  type CircleStatusData,
  formatCircleStatusForWhatsApp,
  formatCircleStatusForWhatsAppWithNames,
  formatStatusText,
} from '@/services/circle-status.service';

const ACTIVATION = /activat/i;

const CIRCLE_ID = '0x' + 'c3'.repeat(32);
const ORGANIZER = '0x' + 'a1'.repeat(32);
const MEMBER = '0x' + 'b2'.repeat(32);

function status(overrides: Partial<CircleStatusData>): CircleStatusData {
  return {
    name: 'Test circle',
    admin: ORGANIZER,
    isActive: true,
    currentCycle: 1,
    currentRound: 1,
    maxMembers: 5,
    currentMembers: 2,
    contributionAmount: 10,
    contributionAmountUsd: 10,
    securityDeposit: 5,
    securityDepositUsd: 5,
    currencyType: 'USD',
    cycleLength: 0,
    cycleDay: 0,
    payoutDayType: 0,
    nextPayoutTime: 0,
    members: [
      { address: ORGANIZER, depositPaid: true, isAdmin: true },
      { address: MEMBER, depositPaid: true, isAdmin: false },
    ],
    rotationOrder: [ORGANIZER, MEMBER],
    ...overrides,
  };
}

/** The reply's "*Status:*" line. */
const statusLine = (reply: string): string => reply.split('\n').find((line) => line.startsWith('*Status:*')) ?? '';

describe('the transaction history', () => {
  it('no label says "activate"', () => {
    for (const rule of HISTORY_LABEL_RULES) {
      expect(rule.label).not.toMatch(ACTIVATION);
    }
  });

  it('starting the circle reads "Started the circle"', () => {
    const label = transactionHistoryLabel({
      functions: ['njangi_circles::activate_circle'],
      eventTypes: [],
      direction: 'neutral',
    });
    expect(label).toBe('Started the circle');
  });
});

describe("the circle page's status badge", () => {
  it('no label says "activation", whatever the circle state', () => {
    const lifecycles: Array<Pick<CircleStatusInput, 'isActive' | 'started'>> = [];
    for (const isActive of [true, false, null]) {
      for (const started of ['never-started', 'started', 'unknown'] as const) {
        lifecycles.push({ isActive, started });
      }
    }
    for (const lifecycle of lifecycles) {
      for (const recoveryRawState of [0, 1, 2, 3, null, undefined]) {
        for (const closedByOrganizer of [true, false, null, undefined]) {
          const badge = circleStatusBadge({ ...lifecycle, recoveryRawState, closedByOrganizer });
          expect(badge.label).not.toMatch(ACTIVATION);
        }
      }
    }
  });
});

describe('"Next payout" for a circle that is not running', () => {
  it('never says "activate"', () => {
    for (const started of ['never-started', 'started', 'unknown'] as const) {
      const view = nextPayoutView({ isActive: false, pausedAfterCycle: false, started, round: 'loading' });
      expect(view.headline).not.toMatch(ACTIVATION);
      expect(view.detail ?? '').not.toMatch(ACTIVATION);
    }
  });
});

describe('the WhatsApp /status reply', () => {
  it('says what each circle state is, in words that never say "activation"', () => {
    expect(formatStatusText({ isActive: true, currentCycle: 1 })).toBe('Active');
    expect(formatStatusText({ isActive: false, currentCycle: 0 })).toBe('Not started yet');
    // Ran, then stopped or closed: it did start.
    expect(formatStatusText({ isActive: false, currentCycle: 3 })).toBe('Not running');
  });

  it('both replies print that word on the Status line', async () => {
    const cases: Array<[Partial<CircleStatusData>, string]> = [
      [{ isActive: true, currentCycle: 1 }, '*Status:* Active'],
      [{ isActive: false, currentCycle: 0, currentRound: null }, '*Status:* Not started yet'],
      [{ isActive: false, currentCycle: 2 }, '*Status:* Not running'],
    ];
    for (const [overrides, expected] of cases) {
      const plain = formatCircleStatusForWhatsApp(status(overrides), CIRCLE_ID);
      const named = await formatCircleStatusForWhatsAppWithNames(status(overrides), CIRCLE_ID);
      expect(statusLine(plain)).toBe(expected);
      expect(statusLine(named)).toBe(expected);
      expect(statusLine(plain)).not.toMatch(ACTIVATION);
      expect(statusLine(named)).not.toMatch(ACTIVATION);
    }
  });
});
