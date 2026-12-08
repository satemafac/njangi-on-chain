/**
 * NJA-4811 — active circles showed "Next payout Oct 19, 2026", weeks in the
 * past: every page printed the circle object's next_payout_time, which the
 * escrow-round model never advances. nextPayoutView (src/lib/next-payout.ts)
 * says only what the chain state read supports: the circle's lifecycle and
 * its current round. These are its rules, as behaviour; readCurrentRound is
 * run with discovery and the escrow read stubbed. No network.
 */
import {
  formatPayoutDate,
  nextPayoutView,
  readCurrentRound,
  type CurrentRoundFacts,
  type CurrentRoundReading,
  type NextPayoutInput,
} from '../../lib/next-payout';
import { findCurrentCycleEscrow, readCycleEscrowState } from '../../lib/cycle-escrow-discovery';
import { readChainClockMs } from '../../lib/chain-clock';

jest.mock('../../lib/cycle-escrow-discovery', () => ({
  findCurrentCycleEscrow: jest.fn(),
  readCycleEscrowState: jest.fn(),
}));
jest.mock('../../lib/chain-clock', () => ({
  readChainClockMs: jest.fn(),
}));

const findMock = findCurrentCycleEscrow as unknown as jest.Mock;
const stateMock = readCycleEscrowState as unknown as jest.Mock;
const clockMock = readChainClockMs as unknown as jest.Mock;

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 7, 23, 0, 0);

const facts = (overrides: Partial<CurrentRoundFacts> = {}): CurrentRoundFacts => ({
  roundNumber: 3,
  contributorsSoFar: 1,
  requiredContributors: 2,
  finalized: false,
  claimed: false,
  refunded: false,
  dueAtMs: NOW + 5 * DAY,
  claimExpiresAtMs: 0,
  ...overrides,
});

const round = (overrides: Partial<CurrentRoundFacts> = {}, chainNowMs: number | null = NOW): CurrentRoundReading => ({
  status: 'round',
  round: facts(overrides),
  chainNowMs,
});

const active = (r: NextPayoutInput['round']): NextPayoutInput => ({
  isActive: true,
  pausedAfterCycle: false,
  started: 'started',
  round: r,
});

/** Every "Month D, YYYY" date a view prints. */
const datesIn = (text: string): number[] =>
  Array.from(text.matchAll(/[A-Z][a-z]{2} \d{1,2}, \d{4}/g)).map((m) => Date.parse(`${m[0]} UTC`));

describe('nextPayoutView: never a past date', () => {
  it('an open round shows its progress and a due date still ahead on the chain clock', () => {
    const view = nextPayoutView(active(round()));
    expect(view.headline).toBe('Round 3 open: 1 of 2 paid');
    expect(view.detail).toBe(`Paid out once everyone has paid. Shares are due ${formatPayoutDate(NOW + 5 * DAY)}.`);
  });

  it('a due date that has passed is not shown at all', () => {
    const view = nextPayoutView(active(round({ dueAtMs: NOW - 49 * DAY })));
    expect(view.headline).toBe('Round 3 open: 1 of 2 paid');
    expect(view.detail).toBe('Paid out once everyone has paid.');
  });

  it('an unreadable chain clock shows no date, rather than judge one on the device clock', () => {
    const view = nextPayoutView(active(round({}, null)));
    expect(`${view.headline} ${view.detail}`).not.toMatch(/\d{4}/);
  });

  it('no view, in any state, prints a date before now', () => {
    const states: NextPayoutInput[] = [
      active(round()),
      active(round({ dueAtMs: NOW - DAY })),
      active(round({ claimed: true, finalized: true, dueAtMs: NOW - 60 * DAY })),
      active(round({ finalized: true, claimExpiresAtMs: NOW - DAY })),
      active(round({ finalized: true, claimExpiresAtMs: NOW + 20 * DAY })),
      active(round({ refunded: true })),
      active({ status: 'none' }),
      active({ status: 'unknown' }),
      active('loading'),
      { isActive: true, pausedAfterCycle: true, started: 'started', round: 'loading' },
      { isActive: false, pausedAfterCycle: false, started: 'never-started', round: 'loading' },
      { isActive: false, pausedAfterCycle: false, started: 'started', round: 'loading' },
      { isActive: null, pausedAfterCycle: null, started: 'unknown', round: 'loading' },
    ];
    for (const state of states) {
      const view = nextPayoutView(state);
      for (const date of datesIn(`${view.headline} ${view.detail ?? ''}`)) {
        expect(date).toBeGreaterThan(NOW - DAY);
      }
    }
  });
});

describe('nextPayoutView: what each round state says', () => {
  it('a paid-out round: the next round is not open yet', () => {
    expect(nextPayoutView(active(round({ finalized: true, claimed: true, roundNumber: 2 })))).toEqual({
      headline: 'Next round not open yet',
      detail: 'Round 2 was paid out. The circle admin opens the next round.',
    });
  });

  it('a full round inside its collect window is ready to collect', () => {
    expect(
      nextPayoutView(active(round({ finalized: true, contributorsSoFar: 2, claimExpiresAtMs: NOW + 20 * DAY }))),
    ).toEqual({ headline: 'Round 3 payout is ready to collect', detail: 'Everyone has paid.' });
  });

  it('a full round past its collect window says it was not collected in time', () => {
    expect(nextPayoutView(active(round({ finalized: true, claimExpiresAtMs: NOW - DAY }))).headline).toBe(
      "Round 3 payout wasn't collected in time",
    );
  });

  it('a full round with an unreadable clock claims neither ready nor expired', () => {
    expect(
      nextPayoutView(active(round({ finalized: true, claimExpiresAtMs: NOW + DAY }, null))),
    ).toEqual({ headline: 'Round 3: everyone has paid', detail: null });
  });

  it('a refunded round closed without a payout', () => {
    expect(nextPayoutView(active(round({ refunded: true }))).headline).toBe('Round 3 closed without a payout');
  });

  it('a round that cannot be numbered is "This round", never a lap number', () => {
    expect(nextPayoutView(active(round({ roundNumber: null }))).headline).toBe('This round open: 1 of 2 paid');
  });

  it('no round opened yet, a round still loading, and a round that could not be read', () => {
    expect(nextPayoutView(active({ status: 'none' })).headline).toBe('No round open yet');
    expect(nextPayoutView(active('loading'))).toEqual({ headline: 'Checking the current round…', detail: null });
    expect(nextPayoutView(active({ status: 'unknown' }))).toEqual({
      headline: "Couldn't read the current round",
      detail: 'Refresh to try again.',
    });
  });
});

describe('nextPayoutView: the lifecycle answers first', () => {
  it('a circle paused after its last member collected', () => {
    expect(
      nextPayoutView({ isActive: true, pausedAfterCycle: true, started: 'started', round: { status: 'unknown' } }),
    ).toEqual({
      headline: 'Everyone has been paid once',
      detail: 'The next round opens after the circle admin resumes the cycle.',
    });
  });

  it('a never-started circle has no payout and no estimated date', () => {
    expect(
      nextPayoutView({ isActive: false, pausedAfterCycle: false, started: 'never-started', round: 'loading' }),
    ).toEqual({
      headline: 'Not started yet',
      detail: 'The first round opens after the circle admin activates the circle.',
    });
  });

  it('a circle that started and is not running has no payout scheduled', () => {
    expect(
      nextPayoutView({ isActive: false, pausedAfterCycle: false, started: 'started', round: 'loading' }).headline,
    ).toBe('No payout scheduled');
  });

  it('an unreadable is_active is said so', () => {
    expect(
      nextPayoutView({ isActive: null, pausedAfterCycle: null, started: 'unknown', round: 'loading' }).headline,
    ).toBe("Couldn't read this circle's status");
  });
});

describe('readCurrentRound', () => {
  const client = {} as never;
  const escrowState = {
    escrowId: '0xe1',
    cycleNo: 1,
    recipient: '0x2',
    contributionAmount: '100000',
    requiredContributors: 2,
    contributorsSoFar: 2,
    totalContributed: '200000',
    assetType: '0x2::sui::SUI',
    finalized: true,
    claimed: true,
    refunded: false,
    claimExpiresAtMs: NOW + 20 * DAY,
    dueAtMs: NOW - 10 * DAY,
    contributedMembers: [],
    members: ['0x1', '0x2', '0x3'],
    requiresAttestation: false,
  };

  beforeEach(() => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  it('reads the round, numbers it circle-wide from its own snapshot, and carries the chain clock', async () => {
    findMock.mockResolvedValue({ escrowId: '0xe1' });
    stateMock.mockResolvedValue(escrowState);
    clockMock.mockResolvedValue(NOW);
    const reading = await readCurrentRound('testnet', '0xc1', client);
    expect(reading).toEqual({
      status: 'round',
      chainNowMs: NOW,
      round: {
        // Lap 1, second seat of three: round 2.
        roundNumber: 2,
        contributorsSoFar: 2,
        requiredContributors: 2,
        finalized: true,
        claimed: true,
        refunded: false,
        dueAtMs: NOW - 10 * DAY,
        claimExpiresAtMs: NOW + 20 * DAY,
      },
    });
  });

  it('no escrow found is "none"', async () => {
    findMock.mockResolvedValue(null);
    clockMock.mockResolvedValue(NOW);
    await expect(readCurrentRound('testnet', '0xc1', client)).resolves.toEqual({ status: 'none' });
  });

  it('a discovery that throws is "unknown", never "none"', async () => {
    findMock.mockRejectedValue(new Error('502'));
    clockMock.mockResolvedValue(NOW);
    await expect(readCurrentRound('testnet', '0xc1', client)).resolves.toEqual({ status: 'unknown' });
  });

  it('an escrow state that fails or is not ours is "unknown"', async () => {
    findMock.mockResolvedValue({ escrowId: '0xe1' });
    clockMock.mockResolvedValue(NOW);
    stateMock.mockRejectedValueOnce(new Error('timeout'));
    await expect(readCurrentRound('testnet', '0xc1', client)).resolves.toEqual({ status: 'unknown' });
    stateMock.mockResolvedValueOnce(null);
    await expect(readCurrentRound('testnet', '0xc1', client)).resolves.toEqual({ status: 'unknown' });
  });
});
