// The goal calls against the Move signatures: with launch limits on, `open_goal`
// and `contribute_to_goal` with the registry; off (a package older than them),
// the entry points they replaced.
import { Transaction } from '@mysten/sui/transactions';
import type { SuiClient } from '@mysten/sui/client';
import { buildContributeToPoolTx, buildOpenGoalPoolTx } from '@/services/goal-pool-service';

const ID = (digit: string) => `0x${digit.repeat(64)}`;
const REGISTRY = ID('9');

jest.mock('@/services/network-config', () => ({ getPackageIdForNetwork: () => `0x${'1'.repeat(64)}` }));
jest.mock('@/lib/payment-coin-builder', () => ({
  preparePaymentCoin: jest.fn(async ({ txb }: { txb: Transaction }) => ({ coinArg: txb.object(`0x${'5'.repeat(64)}`) })),
}));

const env = { ...process.env };
afterEach(() => { process.env = { ...env }; });
const limits = (on: boolean, registry = REGISTRY) => {
  process.env.NEXT_PUBLIC_LAUNCH_LIMITS_ENABLED = String(on);
  process.env.NEXT_PUBLIC_MAINNET_NJANGI_ASSET_REGISTRY_ID = registry;
};

const base = { network: 'mainnet' as const, coinType: '0x2::sui::SUI' };
const openParams = {
  ...base, name: 'Roof', beneficiary: ID('b'), goalKind: 0, targetAmount: 1n, targetDateMs: 0n, deadlineMs: 5n,
};

/** function name, and each argument as the object id it names ('pure' for a value). */
function lastCall(txb: Transaction) {
  const data = txb.getData();
  const call = data.commands.at(-1)?.MoveCall;
  const args = call?.arguments.map((arg) => {
    const input = arg.$kind === 'Input' ? data.inputs[arg.Input] : null;
    return input?.UnresolvedObject?.objectId ?? (input?.Pure ? 'pure' : '?');
  });
  return { fn: call?.function, args };
}
const CLOCK = `0x${'6'.padStart(64, '0')}`;
const PURE = Array(6).fill('pure');

describe('opening a goal', () => {
  const build = (params: Parameters<typeof buildOpenGoalPoolTx>[0]) => {
    const txb = new Transaction();
    buildOpenGoalPoolTx(params)(txb);
    return lastCall(txb);
  };
  it('passes the registry to open_goal, before the clock', () => {
    limits(true);
    expect(build(openParams)).toEqual({ fn: 'open_goal', args: [...PURE, REGISTRY, CLOCK] });
    expect(build({ ...openParams, withComplianceGate: true, complianceConfigId: ID('c') })).toEqual({
      fn: 'open_goal_with_gate', args: [...PURE, ID('c'), REGISTRY, CLOCK],
    });
  });
  it('calls the older entry point while launch limits are off', () => {
    limits(false);
    expect(build(openParams)).toEqual({ fn: 'open', args: [...PURE, CLOCK] });
  });
  it('refuses to build without a registry id rather than fall back to the older one', () => {
    limits(true, '');
    expect(() => buildOpenGoalPoolTx(openParams)).toThrow('not set up on this network');
  });
});

describe('chipping in', () => {
  const build = async (extra = {}) => {
    const txb = new Transaction();
    await buildContributeToPoolTx({ ...base, poolId: ID('a'), amount: 1n, ownerAddress: ID('d'), ...extra })(txb, {} as SuiClient);
    return lastCall(txb);
  };
  it('passes the registry and the clock to contribute_to_goal', async () => {
    limits(true);
    expect(await build()).toEqual({ fn: 'contribute_to_goal', args: [ID('a'), ID('5'), REGISTRY, CLOCK] });
    expect(await build({ attestationObjectId: ID('e'), complianceConfigId: ID('c') })).toEqual({
      fn: 'contribute_to_goal_with_attestation', args: [ID('a'), ID('5'), ID('e'), ID('c'), REGISTRY, CLOCK],
    });
  });
  it('calls the older entry point while launch limits are off', async () => {
    limits(false);
    expect(await build()).toEqual({ fn: 'contribute', args: [ID('a'), ID('5')] });
  });
});
