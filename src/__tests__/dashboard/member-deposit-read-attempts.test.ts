/**
 * NJA-4877: the dashboard reads a member's security deposit through the
 * page's circle-reading limiter, which may run the read again before a
 * failure counts. readMemberDeposit still never throws and still runs once
 * by default; a thrown read is what gets retried, an answer that does not
 * parse is returned at once.
 */
import { readDynamicFieldObject, readObject } from '../../lib/sui-read';
import { readMemberDeposit } from '../../lib/member-deposit-prompt';
import { createCircleReadingLimiter, type ReadAttempts } from '../../lib/circle-reading-limiter';

jest.mock('../../lib/sui-read', () => {
  const actual = jest.requireActual('../../lib/sui-read');
  return {
    ...actual,
    readObject: jest.fn(),
    readDynamicFieldObject: jest.fn(),
  };
});

const readObjectMock = readObject as unknown as jest.Mock;
const readFieldMock = readDynamicFieldObject as unknown as jest.Mock;
const { SuiReadError } = jest.requireActual('../../lib/sui-read');

const CIRCLE = `0x${'c1'.repeat(32)}`;
const TABLE = `0x${'7a'.repeat(32)}`;
const MEMBER = `0x${'ab'.repeat(32)}`;

const neverStarted = {
  data: {
    content: {
      dataType: 'moveObject',
      fields: { is_active: false, current_cycle: '0', members: { fields: { id: { id: TABLE } } } },
    },
  },
};
const unpaidEntry = {
  data: { content: { dataType: 'moveObject', fields: { value: { fields: { deposit_paid: false } } } } },
};

// Runs the read until it answers, at most `tries` times: a limiter's shape.
const upTo = (tries: number, failures: unknown[]): ReadAttempts => async (read) => {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await read();
    } catch (error) {
      failures.push(error);
      if (attempt >= tries) throw error;
    }
  }
};

const unanswered = () => new SuiReadError('no source read the object', 'unavailable');

beforeEach(() => {
  readObjectMock.mockReset();
  readFieldMock.mockReset();
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('readMemberDeposit with read attempts (NJA-4877)', () => {
  it('runs the reads once by default, and a thrown read is unreadable', async () => {
    readObjectMock.mockRejectedValue(unanswered());
    await expect(readMemberDeposit(CIRCLE, MEMBER)).resolves.toEqual({ status: 'unreadable' });
    expect(readObjectMock).toHaveBeenCalledTimes(1);
  });

  it('answers once a retried read gets through', async () => {
    readObjectMock.mockRejectedValueOnce(unanswered()).mockResolvedValue(neverStarted);
    readFieldMock.mockRejectedValueOnce(unanswered()).mockResolvedValue(unpaidEntry);
    const failures: unknown[] = [];
    await expect(readMemberDeposit(CIRCLE, MEMBER, upTo(3, failures))).resolves.toEqual({ status: 'unpaid' });
    expect(failures).toHaveLength(2);
  });

  it('is unreadable, never unpaid, when every attempt fails', async () => {
    readObjectMock.mockRejectedValue(unanswered());
    const failures: unknown[] = [];
    await expect(readMemberDeposit(CIRCLE, MEMBER, upTo(3, failures))).resolves.toEqual({ status: 'unreadable' });
    expect(failures).toHaveLength(3);
  });

  it('returns an answer that does not parse at once, without running the read again', async () => {
    readObjectMock.mockResolvedValue({ data: { content: { dataType: 'moveObject', fields: { is_active: 'maybe' } } } });
    const failures: unknown[] = [];
    await expect(readMemberDeposit(CIRCLE, MEMBER, upTo(3, failures))).resolves.toEqual({ status: 'unreadable' });
    expect(readObjectMock).toHaveBeenCalledTimes(1);
    expect(failures).toHaveLength(0);
  });

  it('waits out an unanswered read through the circle-reading limiter itself', async () => {
    const waits: number[] = [];
    const limiter = createCircleReadingLimiter(async (ms) => {
      waits.push(ms);
    });
    readObjectMock
      .mockRejectedValueOnce(unanswered())
      .mockRejectedValueOnce(unanswered())
      .mockResolvedValue(neverStarted);
    readFieldMock.mockResolvedValue(unpaidEntry);
    await expect(readMemberDeposit(CIRCLE, MEMBER, limiter.run)).resolves.toEqual({ status: 'unpaid' });
    expect(waits).toEqual([1_000, 3_000]);
  });
});
