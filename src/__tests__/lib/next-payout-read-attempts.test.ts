/**
 * NJA-4877 (re-walk R4b): a circle's current round is read through the page's
 * circle-reading limiter, which may run the read again before a failure
 * counts. readCurrentRound still never throws, and still runs once by default.
 */
import { readCurrentRound, type ReadAttempts } from '../../lib/next-payout';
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
const client = {} as never;
const NOW = 1_800_000_000_000;

const escrowState = {
  escrowId: '0xe1',
  cycleNo: 1,
  recipient: '0x2',
  contributionAmount: '100000',
  requiredContributors: 2,
  contributorsSoFar: 1,
  totalContributed: '100000',
  assetType: '0x2::sui::SUI',
  finalized: false,
  claimed: false,
  refunded: false,
  claimExpiresAtMs: NOW + 1_000,
  dueAtMs: NOW + 1_000,
  contributedMembers: [],
  members: ['0x1', '0x2'],
  requiresAttestation: false,
};

// Runs the read until it answers, at most `tries` times: a limiter's shape.
const upTo = (tries: number, attempts: unknown[]): ReadAttempts => async (read) => {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await read();
    } catch (error) {
      attempts.push(error);
      if (attempt >= tries) throw error;
    }
  }
};

describe('readCurrentRound with read attempts (NJA-4877)', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    clockMock.mockResolvedValue(NOW);
    stateMock.mockResolvedValue(escrowState);
  });

  it('reads the round on a later attempt when an earlier one threw', async () => {
    const refused = new Error('Failed to fetch');
    findMock.mockRejectedValueOnce(refused).mockResolvedValue({ escrowId: '0xe1' });
    const attempts: unknown[] = [];
    const reading = await readCurrentRound('testnet', '0xc1', client, upTo(3, attempts));
    expect(reading.status).toBe('round');
    expect(attempts).toEqual([refused]);
  });

  it('is "unknown" once the attempts run out, and never throws', async () => {
    findMock.mockRejectedValue(new Error('Failed to fetch'));
    const attempts: unknown[] = [];
    await expect(readCurrentRound('testnet', '0xc1', client, upTo(4, attempts))).resolves.toEqual({
      status: 'unknown',
    });
    expect(attempts).toHaveLength(4);
  });

  it('an answer is not retried: no escrow is "none" on the first attempt', async () => {
    findMock.mockResolvedValue(null);
    const attempts: unknown[] = [];
    let runs = 0;
    const counting: ReadAttempts = (read) => {
      runs += 1;
      return upTo(3, attempts)(read);
    };
    await expect(readCurrentRound('testnet', '0xc1', client, counting)).resolves.toEqual({ status: 'none' });
    expect(runs).toBe(1);
    expect(findMock).toHaveBeenCalledTimes(1);
  });

  it('runs the read once by default', async () => {
    findMock.mockRejectedValue(new Error('Failed to fetch'));
    await expect(readCurrentRound('testnet', '0xc1', client)).resolves.toEqual({ status: 'unknown' });
    expect(findMock).toHaveBeenCalledTimes(1);
  });
});
