/**
 * launch-limits.ts reads the registry's invite list and amount limits before a
 * member signs. The contract enforces them, so the two failures that matter are
 * telling an invited member they are not (a wrong parse), and blocking someone
 * because a read failed.
 */
import {
  createCircleRefusal,
  mostFundsHeld,
  readLaunchLimits,
  tryReadLaunchLimits,
} from '../launch-limits';
import {
  CIRCLE_FUNDS_OVER_LIMIT_MESSAGE,
  CONTRIBUTION_OVER_LIMIT_MESSAGE,
  LIMITS_NOT_SET_MESSAGE,
  NOT_INVITED_MESSAGE,
} from '../launch-limits-copy';
import { moveAbortUserMessage } from '../user-error-messages';
import { listDynamicFields, readDynamicFieldObject, readObject } from '../sui-read';

jest.mock('../sui-read', () => ({
  listDynamicFields: jest.fn(),
  readDynamicFieldObject: jest.fn(),
  readObject: jest.fn(),
}));

const list = listDynamicFields as jest.Mock;
const field = readDynamicFieldObject as jest.Mock;
const object = readObject as jest.Mock;

const PKG = `0x${'a'.repeat(64)}`;
const ACCOUNT = `0x${'b'.repeat(64)}`;
const USDC = `0x${'c'.repeat(64)}::usdc::USDC`;
const args = { registryId: '0x1', account: ACCOUNT, coinType: USDC, network: 'testnet' as const };
const entry = (key: string, objectId: string, value: unknown = {}) => ({
  name: { type: `${PKG}::njangi_price_validator::${key}`, value }, objectId,
});
const usdcBytes = Array.from(Buffer.from(USDC.slice(2)));
const limitsValue = { max_contribution: '100000000', max_circle_funds: '1000000000' };

beforeEach(() => {
  jest.resetAllMocks();
  object.mockImplementation(async (id: string) => ({
    data: { content: { fields: { value: id === '0xlist' ? { fields: { id: { id: '0xtable' }, size: '1' } } : { fields: limitsValue } } } },
  }));
});

describe('readLaunchLimits', () => {
  it.each([
    ['byte list', usdcBytes],
    ['base64', Buffer.from(USDC.slice(2)).toString('base64')],
  ])('reads an invited account and its limits when the coin key is a %s', async (_label, coin) => {
    list.mockResolvedValue([entry('InviteListKey', '0xlist'), entry('AssetLimitsKey', '0xlimits', { coin_type: coin })]);
    field.mockResolvedValue({ data: { objectId: '0xe' } });
    await expect(readLaunchLimits(args)).resolves.toEqual({
      mayCommit: true, limits: { maxContribution: 100_000_000n, maxCircleFunds: 1_000_000_000n },
    });
    expect(field).toHaveBeenCalledWith('0xtable', { type: 'address', value: ACCOUNT }, { network: 'testnet' });
  });

  it('an account absent from the list is not invited', async () => {
    list.mockResolvedValue([entry('InviteListKey', '0xlist')]);
    field.mockResolvedValue({ error: { code: 'dynamicFieldNotFound' } });
    await expect(readLaunchLimits(args)).resolves.toEqual({ mayCommit: false, limits: null });
  });

  it('reads an unconfigured registry the way the contract does: closed', async () => {
    list.mockResolvedValue([]);
    await expect(readLaunchLimits(args)).resolves.toEqual({ mayCommit: false, limits: null });
  });

  it('open access needs no invite list', async () => {
    list.mockResolvedValue([entry('OpenAccessKey', '0xopen')]);
    await expect(readLaunchLimits(args)).resolves.toMatchObject({ mayCommit: true });
    expect(field).not.toHaveBeenCalled();
  });

  it('throws, rather than saying "not invited", when the list cannot be read', async () => {
    list.mockResolvedValue([entry('InviteListKey', '0xlist')]);
    field.mockResolvedValue({ error: { code: 'unknown' } });
    await expect(readLaunchLimits(args)).rejects.toThrow('could not be read');
  });
});

describe('tryReadLaunchLimits', () => {
  const KEY = 'NEXT_PUBLIC_LAUNCH_LIMITS_ENABLED';
  const original = process.env[KEY];
  afterEach(() => {
    if (original === undefined) delete process.env[KEY];
    else process.env[KEY] = original;
  });

  it('reads nothing while the flag is off', async () => {
    delete process.env[KEY];
    await expect(tryReadLaunchLimits(args)).resolves.toBeNull();
    expect(list).not.toHaveBeenCalled();
  });

  it('a failed read is unknown, not a refusal', async () => {
    process.env[KEY] = 'true';
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    list.mockRejectedValue(new Error('down'));
    await expect(tryReadLaunchLimits(args)).resolves.toBeNull();
    warn.mockRestore();
  });
});

describe('createCircleRefusal', () => {
  const usd = (n: number) => BigInt(n) * 1_000_000n;
  const reading = { mayCommit: true, limits: { maxContribution: usd(100), maxCircleFunds: usd(1000) } };
  const circle = (contribution: number, deposit: number, members: number) => ({ contribution: usd(contribution), deposit: usd(deposit), members });

  it('matches the contract at and past each limit', () => {
    // The same cases as move/tests/njangi_launch_limits_tests.move.
    expect(mostFundsHeld(usd(100), usd(50), 7)).toBe(usd(950));
    expect(createCircleRefusal(reading, circle(100, 120, 5))).toBeNull();
    expect(createCircleRefusal(reading, circle(101, 51, 3))).toBe(CONTRIBUTION_OVER_LIMIT_MESSAGE);
    expect(createCircleRefusal(reading, circle(100, 50, 8))).toBe(CIRCLE_FUNDS_OVER_LIMIT_MESSAGE);
    expect(createCircleRefusal({ ...reading, mayCommit: false }, circle(1, 1, 3))).toBe(NOT_INVITED_MESSAGE);
    expect(createCircleRefusal({ ...reading, limits: null }, circle(1, 1, 3))).toBe(LIMITS_NOT_SET_MESSAGE);
  });

  it('a refusal by the contract reads the same as one by the app', () => {
    const abort = (code: number) =>
      `MoveAbort(MoveLocation { module: ModuleId { address: ${PKG.slice(2)}, name: Identifier("njangi_price_validator") }, function: 1, instruction: 1, function_name: Some("f") }, ${code}) in command 0`;
    expect([113, 114, 115, 116].map((code) => moveAbortUserMessage(abort(code)))).toEqual([
      NOT_INVITED_MESSAGE, LIMITS_NOT_SET_MESSAGE, CONTRIBUTION_OVER_LIMIT_MESSAGE, CIRCLE_FUNDS_OVER_LIMIT_MESSAGE,
    ]);
  });
});
