// address-balance.ts: money a member holds as a Sui address balance (credited
// by `send_funds`, no Coin object) is shown and spendable, not only money in
// Coin objects. Every client here is a stub; nothing reaches the network.

import { Transaction } from '@mysten/sui/transactions';
import {
  addressBalanceBackedCoin,
  balanceParts,
  COIN_WITH_BALANCE_INTENT,
  planCoinFunding,
  readAddressBalance,
  usesAddressBalanceIntent,
  walletTotalBalance,
} from '@/lib/address-balance';
import { toJsonRpcBalance } from '@/lib/v2-tx-mapping';

const OWNER = `0x${'1'.repeat(64)}`;
const USDC = `0x${'ab'.repeat(32)}::usdc::USDC`;

/** A getBalance answer as the signing and reading clients serve it (2.x, mapped). */
const v2Answer = (coinBalance: string, addressBalance: string) =>
  toJsonRpcBalance({
    coinType: USDC,
    coinBalance,
    addressBalance,
    balance: String(BigInt(coinBalance) + BigInt(addressBalance)),
  } as never);

describe('balanceParts: what a getBalance answer holds', () => {
  it('adds the address balance to the coins for the 2.x answer, whose totalBalance stays the coins only', () => {
    const answer = v2Answer('0', '5000000');
    expect(answer.totalBalance).toBe('0');
    expect(balanceParts(answer)).toEqual({ coinBalance: 0n, addressBalance: 5_000_000n, totalBalance: 5_000_000n });
    expect(walletTotalBalance(answer)).toBe(5_000_000n);
  });

  it('reads the mixed case: some coins plus an address balance', () => {
    expect(balanceParts(v2Answer('2000000', '4000000'))).toEqual({
      coinBalance: 2_000_000n,
      addressBalance: 4_000_000n,
      totalBalance: 6_000_000n,
    });
  });

  it("reads JSON-RPC's answer, whose totalBalance already includes fundsInAddressBalance", () => {
    expect(balanceParts({ totalBalance: '7000000', fundsInAddressBalance: '4000000' })).toEqual({
      coinBalance: 3_000_000n,
      addressBalance: 4_000_000n,
      totalBalance: 7_000_000n,
    });
  });

  it('leaves the address balance unknown, not zero, when the answer does not say', () => {
    expect(balanceParts({ totalBalance: '7000000' })).toEqual({
      coinBalance: 7_000_000n,
      addressBalance: null,
      totalBalance: 7_000_000n,
    });
  });

  it('throws on an unreadable answer rather than reading it as zero', () => {
    expect(() => balanceParts(undefined)).toThrow();
    expect(() => balanceParts({ totalBalance: 'n/a' })).toThrow();
    expect(() => balanceParts({ coinBalance: '1', addressBalance: '-2' })).toThrow();
    expect(() => balanceParts({ totalBalance: '1', fundsInAddressBalance: '2' })).toThrow();
  });
});

describe('readAddressBalance', () => {
  it('reads the address balance through the client', async () => {
    const client = { getBalance: jest.fn().mockResolvedValue(v2Answer('0', '5000000')) };
    await expect(readAddressBalance(client, OWNER, USDC)).resolves.toBe(5_000_000n);
    expect(client.getBalance).toHaveBeenCalledWith({ owner: OWNER, coinType: USDC });
  });

  it('is null for a client that cannot read balances', async () => {
    await expect(readAddressBalance({}, OWNER, USDC)).resolves.toBeNull();
  });

  it('lets a failed read throw: a failed read is not an empty address balance', async () => {
    const client = { getBalance: jest.fn().mockRejectedValue(new Error('UNAVAILABLE')) };
    await expect(readAddressBalance(client, OWNER, USDC)).rejects.toThrow('UNAVAILABLE');
  });
});

describe('planCoinFunding: coins first, the address balance only for what they lack', () => {
  const plan = (coinTotal: bigint, client: object, amount = 5_000_000n) =>
    planCoinFunding({ client, owner: OWNER, coinType: USDC, amount, coinTotal });

  it('uses the coins alone when they cover the amount, without reading the address balance', async () => {
    const client = { getBalance: jest.fn() };
    await expect(plan(7_000_000n, client)).resolves.toEqual({ kind: 'coins' });
    expect(client.getBalance).not.toHaveBeenCalled();
  });

  it('draws on the address balance when it holds the whole amount and there are no coins', async () => {
    await expect(plan(0n, { getBalance: async () => v2Answer('0', '5000000') })).resolves.toEqual({
      kind: 'address-balance',
      available: 5_000_000n,
    });
  });

  it('draws on the address balance for the part the coins lack (mixed)', async () => {
    await expect(plan(2_000_000n, { getBalance: async () => v2Answer('2000000', '4000000') })).resolves.toEqual({
      kind: 'address-balance',
      available: 6_000_000n,
    });
  });

  it('is short, counting both, when coins and address balance together fall short', async () => {
    await expect(plan(1_000_000n, { getBalance: async () => v2Answer('1000000', '1000000') })).resolves.toEqual({
      kind: 'short',
      available: 2_000_000n,
    });
  });

  it('is short on the coins alone for a client that cannot read (or spend) an address balance', async () => {
    await expect(plan(1n, {})).resolves.toEqual({ kind: 'short', available: 1n });
  });
});

describe('addressBalanceBackedCoin', () => {
  it("adds the SDK's CoinWithBalance intent for the exact amount, never drawing on the gas coin", () => {
    const txb = new Transaction();
    const coin = addressBalanceBackedCoin(txb, USDC, 5_000_000n);
    const [command] = txb.getData().commands;
    expect(command.$Intent?.name).toBe(COIN_WITH_BALANCE_INTENT);
    expect(command.$Intent?.data).toEqual({ type: USDC, balance: 5_000_000n });
    expect(coin).toEqual({ $kind: 'Result', Result: 0 });
    expect(usesAddressBalanceIntent(txb.getData())).toBe(true);
  });

  it('a transaction without it is not reported as using it', () => {
    const txb = new Transaction();
    txb.splitCoins(txb.gas, [1]);
    expect(usesAddressBalanceIntent(txb.getData())).toBe(false);
  });
});
