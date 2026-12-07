/**
 * NJA-4950 — the member's security-deposit prompt as behaviour
 * (src/lib/member-deposit-prompt.ts): an approved member of a circle that has
 * never started (not active, current_cycle 0), with an unpaid deposit, sees
 * "Pay your <amount> <coin> security deposit" linking to the contribute page.
 * A circle that started, stopped or finished shows no prompt, even with
 * deposit_paid false; so does a member who has paid, the organizer, or any
 * read that did not parse (the started state, the deposit state or the coin
 * terms): never a prompt built on a guess. The circle and members-table reads
 * are stubbed: nothing here touches the network.
 */
import { readDynamicFieldObject, readObject } from '../../lib/sui-read';
import {
  memberDepositPromptFor,
  memberDepositPromptsFor,
  readMemberDeposit,
  type MemberDepositReading,
} from '../../lib/member-deposit-prompt';
import type { CircleCoinTerms } from '../../lib/circle-coin-terms';

jest.mock('../../lib/sui-read', () => ({
  readObject: jest.fn(),
  readDynamicFieldObject: jest.fn(),
  isGoneObjectResponse: (response: { error?: { code?: string } | null } | null | undefined) =>
    response?.error?.code === 'deleted' || response?.error?.code === 'notExists',
  isDynamicFieldMissingResponse: (response: { error?: { code?: string } | null } | null | undefined) =>
    response?.error?.code === 'dynamicFieldNotFound',
}));

const readObjectMock = readObject as unknown as jest.Mock;
const readFieldMock = readDynamicFieldObject as unknown as jest.Mock;

const CIRCLE = '0xc1';
const TABLE = '0xtable';
const MEMBER = '0xmember';

/** The circle object as read: its lifecycle fields and its members table. */
const circleObject = (lifecycle: Record<string, unknown>) => ({
  data: {
    content: {
      dataType: 'moveObject',
      fields: { ...lifecycle, members: { fields: { id: { id: TABLE } } } },
    },
  },
});
const neverStarted = circleObject({ is_active: false, current_cycle: '0' });
const memberEntry = (fields: Record<string, unknown>) => ({
  data: { content: { dataType: 'moveObject', fields: { value: { fields } } } },
});
const notInTable = { error: { code: 'dynamicFieldNotFound', parent_object_id: TABLE } };

/** Pinned terms as describeCircleCoinTerms gives them; a null label is a coin the app does not support. */
const pinned = (depositLabel: string | null): CircleCoinTerms => ({
  status: 'pinned',
  coinType: '0x2::usdc::USDC',
  symbol: depositLabel === null ? null : 'USDC',
  contributionLabel: null,
  depositLabel,
  contributionAmount: 100_000n,
  securityDeposit: 50_000n,
  decimals: 6,
});

beforeEach(() => {
  readObjectMock.mockReset();
  readFieldMock.mockReset();
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('NJA-4950: the member deposit reader', () => {
  it("reads an approved member's unpaid deposit in a never-started circle from its members table", async () => {
    readObjectMock.mockResolvedValue(neverStarted);
    readFieldMock.mockResolvedValue(memberEntry({ deposit_paid: false }));

    await expect(readMemberDeposit(CIRCLE, MEMBER)).resolves.toEqual({ status: 'unpaid' });
    expect(readObjectMock).toHaveBeenCalledTimes(1);
    expect(readFieldMock).toHaveBeenCalledWith(TABLE, { type: 'address', value: MEMBER });
  });

  it('reads a paid deposit as paid and a confirmed absence as not a member', async () => {
    readObjectMock.mockResolvedValue(neverStarted);
    readFieldMock.mockResolvedValueOnce(memberEntry({ deposit_paid: true }));
    await expect(readMemberDeposit(CIRCLE, MEMBER)).resolves.toEqual({ status: 'paid' });

    readFieldMock.mockResolvedValueOnce(notInTable);
    await expect(readMemberDeposit(CIRCLE, MEMBER)).resolves.toEqual({ status: 'not-member' });
  });

  it('a circle that started, stopped or finished is started: its deposit is not read', async () => {
    const started = [
      { is_active: false, current_cycle: '1' },
      { is_active: false, current_cycle: '4' },
      { is_active: true, current_cycle: '2' },
      { is_active: true, current_cycle: '0' },
      { is_active: false, current_cycle: 3 },
    ];
    for (const lifecycle of started) {
      readObjectMock.mockResolvedValueOnce(circleObject(lifecycle));
      await expect(readMemberDeposit(CIRCLE, MEMBER)).resolves.toEqual({ status: 'started' });
    }
    expect(readFieldMock).not.toHaveBeenCalled();
  });

  it('a started state that does not parse is unreadable, never never-started', async () => {
    const unparsed = [
      {},
      { is_active: false },
      { current_cycle: '0' },
      { is_active: 'false', current_cycle: '0' },
      { is_active: false, current_cycle: '-1' },
      { is_active: false, current_cycle: null },
    ];
    for (const lifecycle of unparsed) {
      readObjectMock.mockResolvedValueOnce(circleObject(lifecycle));
      await expect(readMemberDeposit(CIRCLE, MEMBER)).resolves.toEqual({ status: 'unreadable' });
    }
    expect(readFieldMock).not.toHaveBeenCalled();
  });

  it('a member entry that did not read is unreadable, never unpaid', async () => {
    readObjectMock.mockResolvedValue(neverStarted);
    const answers: unknown[] = [
      memberEntry({}),
      memberEntry({ deposit_paid: 'false' }),
      memberEntry({ deposit_paid: null }),
      { data: {} },
      { error: { code: 'unknownError' } },
    ];
    for (const answer of answers) {
      readFieldMock.mockResolvedValueOnce(answer);
      await expect(readMemberDeposit(CIRCLE, MEMBER)).resolves.toEqual({ status: 'unreadable' });
    }
    readFieldMock.mockRejectedValueOnce(new Error('members table read failed'));
    await expect(readMemberDeposit(CIRCLE, MEMBER)).resolves.toEqual({ status: 'unreadable' });
  });

  it('a circle that did not read, is gone or has no members table is unreadable, never unpaid', async () => {
    readObjectMock.mockRejectedValueOnce(new Error('circle read failed'));
    await expect(readMemberDeposit(CIRCLE, MEMBER)).resolves.toEqual({ status: 'unreadable' });

    readObjectMock.mockResolvedValueOnce({ error: { code: 'deleted' } });
    await expect(readMemberDeposit(CIRCLE, MEMBER)).resolves.toEqual({ status: 'unreadable' });

    readObjectMock.mockResolvedValueOnce({
      data: { content: { dataType: 'moveObject', fields: { is_active: false, current_cycle: '0' } } },
    });
    await expect(readMemberDeposit(CIRCLE, MEMBER)).resolves.toEqual({ status: 'unreadable' });

    expect(readFieldMock).not.toHaveBeenCalled();
  });
});

describe('NJA-4950: the prompt', () => {
  it('an approved member of a never-started circle with an unpaid deposit sees the amount, coin and link', () => {
    expect(memberDepositPromptFor(CIRCLE, false, { status: 'unpaid' }, pinned('0.05 USDC'))).toEqual({
      label: 'Pay your 0.05 USDC security deposit',
      href: '/circle/0xc1/contribute',
    });
  });

  it('a member of a circle that started, stopped or finished sees no prompt', () => {
    expect(memberDepositPromptFor(CIRCLE, false, { status: 'started' }, pinned('0.05 USDC'))).toBeNull();
  });

  it('a member who has paid, or the organizer, sees no prompt', () => {
    expect(memberDepositPromptFor(CIRCLE, false, { status: 'paid' }, pinned('0.05 USDC'))).toBeNull();
    expect(memberDepositPromptFor(CIRCLE, true, { status: 'unpaid' }, pinned('0.05 USDC'))).toBeNull();
    expect(memberDepositPromptFor(CIRCLE, false, { status: 'not-member' }, pinned('0.05 USDC'))).toBeNull();
  });

  it('an unreadable deposit state or unreadable terms show no prompt, never one built on a guess', () => {
    expect(memberDepositPromptFor(CIRCLE, false, { status: 'unreadable' }, pinned('0.05 USDC'))).toBeNull();
    expect(memberDepositPromptFor(CIRCLE, false, undefined, pinned('0.05 USDC'))).toBeNull();
    expect(memberDepositPromptFor(CIRCLE, null, { status: 'unpaid' }, pinned('0.05 USDC'))).toBeNull();
    const unreadableTerms: Array<CircleCoinTerms | null | undefined> = [
      null,
      undefined,
      { status: 'loading' },
      { status: 'unknown' },
      { status: 'unpinned' },
      pinned(null),
    ];
    for (const terms of unreadableTerms) {
      expect(memberDepositPromptFor(CIRCLE, false, { status: 'unpaid' }, terms)).toBeNull();
    }
  });

  it('end to end: a stopped circle whose deposit_paid reads false gives no prompt', async () => {
    readObjectMock.mockResolvedValueOnce(circleObject({ is_active: false, current_cycle: '2' }));
    readFieldMock.mockResolvedValue(memberEntry({ deposit_paid: false }));
    const reading = await readMemberDeposit(CIRCLE, MEMBER);
    expect(memberDepositPromptFor(CIRCLE, false, reading, pinned('0.05 USDC'))).toBeNull();

    readObjectMock.mockResolvedValueOnce(neverStarted);
    const unpaid = await readMemberDeposit(CIRCLE, MEMBER);
    expect(memberDepositPromptFor(CIRCLE, false, unpaid, pinned('0.05 USDC'))?.label).toBe(
      'Pay your 0.05 USDC security deposit',
    );
  });

  it('gives the round-prompt strip one prompt per circle at most, only for a readable unpaid deposit', () => {
    const deposits: Record<string, MemberDepositReading> = {
      '0xa': { status: 'unpaid' },
      '0xb': { status: 'unreadable' },
      '0xc': { status: 'unpaid' },
      '0xd': { status: 'unpaid' },
      '0xf': { status: 'started' },
    };
    const termsById: Record<string, CircleCoinTerms> = {
      '0xa': pinned('0.05 USDC'),
      '0xb': pinned('0.05 USDC'),
      '0xc': { status: 'unknown' },
      '0xd': pinned('0.05 USDC'),
      '0xf': pinned('0.05 USDC'),
    };
    expect(
      memberDepositPromptsFor(
        [
          { id: '0xa', name: 'Family', isAdmin: false },
          { id: '0xa', name: 'Family', isAdmin: false },
          { id: '0xb', name: 'Work', isAdmin: false },
          { id: '0xc', name: 'Church', isAdmin: false },
          { id: '0xd', name: 'Mine', isAdmin: true },
          { id: '0xe', name: 'Unread', isAdmin: false },
          { id: '0xf', name: 'Stopped', isAdmin: false },
        ],
        deposits,
        termsById,
      ),
    ).toEqual([
      {
        circleId: '0xa',
        circleName: 'Family',
        label: 'Pay your 0.05 USDC security deposit',
        href: '/circle/0xa/contribute',
      },
    ]);
  });
});
