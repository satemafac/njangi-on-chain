// preparePaymentCoin (payment-coin-builder.ts), the coin a share payment hands
// the escrow. A member whose USDC sits only in a Sui address balance (credited
// by `send_funds`, no Coin object) must be able to pay: before, getCoins found
// nothing and the builder threw "Insufficient … balance". The client is a stub
// answering in the signing client's own shapes; nothing reaches the network.

import { Transaction } from '@mysten/sui/transactions';
import { preparePaymentCoin } from '@/lib/payment-coin-builder';
import { COIN_WITH_BALANCE_INTENT } from '@/lib/address-balance';
import { toJsonRpcBalance } from '@/lib/v2-tx-mapping';

const OWNER = `0x${'1'.repeat(64)}`;
const ESCROW = `0x${'e'.repeat(64)}`;
const USDC = `0x${'ab'.repeat(32)}::usdc::USDC`;
const SHARE = 5_000_000n;

function stubClient(coinBalances: string[], addressBalance: string) {
  const coinTotal = coinBalances.reduce((sum, b) => sum + BigInt(b), 0n);
  return {
    getCoins: jest.fn().mockResolvedValue({
      data: coinBalances.map((balance, i) => ({
        coinType: USDC,
        coinObjectId: `0x${String(i + 2).repeat(64)}`,
        version: '1',
        digest: 'D',
        balance,
      })),
      hasNextPage: false,
      nextCursor: null,
    }),
    getBalance: jest.fn().mockResolvedValue(
      toJsonRpcBalance({
        coinType: USDC,
        coinBalance: String(coinTotal),
        addressBalance,
        balance: String(coinTotal + BigInt(addressBalance)),
      } as never),
    ),
  };
}

async function payShare(client: ReturnType<typeof stubClient>, amount = SHARE) {
  const txb = new Transaction();
  txb.setSender(OWNER);
  const result = await preparePaymentCoin({ txb, client: client as never, owner: OWNER, coinType: USDC, amount });
  txb.moveCall({
    target: `0x${'9'.repeat(64)}::njangi_cycle_escrow::contribute`,
    typeArguments: [USDC],
    arguments: [txb.object(ESCROW), result.coinArg],
  });
  return { txb, result };
}

const intentsOf = (txb: Transaction) =>
  txb.getData().commands.filter((command) => command.$Intent?.name === COIN_WITH_BALANCE_INTENT);

describe('preparePaymentCoin with an address balance', () => {
  it('pays a share from USDC held only in the address balance', async () => {
    const { txb, result } = await payShare(stubClient([], '5000000'));
    const [intent] = intentsOf(txb);
    expect(intent.$Intent?.data).toEqual({ type: USDC, balance: SHARE });
    // The escrow receives the intent's coin; no Coin object is an input.
    const contribute = txb.getData().commands.find((command) => command.MoveCall);
    expect(contribute?.MoveCall?.arguments[1]).toEqual({ $kind: 'Result', Result: 0 });
    expect(txb.getData().inputs.filter((input) => input.UnresolvedObject)).toHaveLength(1);
    expect(result.availableBalance).toBe(5_000_000n);
  });

  it('pays from coins plus the address balance when the coins alone fall short (mixed)', async () => {
    const client = stubClient(['2000000'], '4000000');
    const { txb, result } = await payShare(client);
    // The whole share is one intent: the 2.x build merges the member's coins
    // with what it redeems from the address balance, then splits the share.
    expect(intentsOf(txb).map((command) => command.$Intent?.data)).toEqual([{ type: USDC, balance: SHARE }]);
    expect(txb.getData().commands.some((command) => command.MergeCoins || command.SplitCoins)).toBe(false);
    expect(result.availableBalance).toBe(6_000_000n);
  });

  it('builds the same coin-only transaction as before when the coins cover the share', async () => {
    const client = stubClient(['3000000', '4000000'], '9000000');
    const { txb, result } = await payShare(client);
    expect(txb.getData().commands.map((command) => command.$kind)).toEqual(['MergeCoins', 'SplitCoins', 'MoveCall']);
    expect(intentsOf(txb)).toHaveLength(0);
    expect(client.getBalance).not.toHaveBeenCalled();
    expect(result.availableBalance).toBe(7_000_000n);
  });

  it('refuses before signing, counting coins and address balance, when both together fall short', async () => {
    await expect(payShare(stubClient(['1000000'], '1000000'))).rejects.toThrow(
      `Insufficient ${USDC} balance: need 5000000 but wallet holds 2000000.`,
    );
  });

  it('still splits a SUI share from the gas coin', async () => {
    const txb = new Transaction();
    const client = { getBalance: jest.fn().mockResolvedValue({ totalBalance: '9000000000' }), getCoins: jest.fn() };
    await preparePaymentCoin({ txb, client: client as never, owner: OWNER, coinType: '0x2::sui::SUI', amount: 1n });
    expect(txb.getData().commands.map((command) => command.$kind)).toEqual(['SplitCoins']);
    expect(client.getCoins).not.toHaveBeenCalled();
  });
});
