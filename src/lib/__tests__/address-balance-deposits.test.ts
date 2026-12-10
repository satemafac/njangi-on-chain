// The security deposit (both builders) and a wallet send draw on a Sui
// address balance when the member's Coin objects fall short. Before, all three
// read getCoins only, so USDC credited by `send_funds` (no Coin object) could
// not be spent. Clients are stubs in the signing client's shapes; nothing
// reaches the network.

jest.mock('@/lib/circle-config', () => ({
  // 500 cents: a 5 USDC deposit.
  getCircleConfigFields: jest.fn(async () => ({ security_deposit_usd: 500 })),
}));

import { Transaction } from '@mysten/sui/transactions';
import { COIN_WITH_BALANCE_INTENT } from '@/lib/address-balance';
import { buildSecurityDepositTx, InsufficientDepositBalanceError } from '@/lib/security-deposit-tx';
import { buildSendTokensTx, InsufficientTokenBalanceError } from '@/lib/send-tokens-tx';
import {
  buildPostSecurityDepositTx,
  InsufficientCoinBalanceError,
  type V11CircleAssetPolicy,
} from '@/lib/v11-circle-tx';
import { toJsonRpcBalance } from '@/lib/v2-tx-mapping';

const ADDR = (hex: string) => `0x${hex.repeat(64)}`;
const PKG = ADDR('a');
const REGISTRY = ADDR('b');
const CIRCLE = ADDR('c');
const WALLET = ADDR('d');
const MEMBER = ADDR('e');
const RECIPIENT = ADDR('f');
const USDC = `0x${'ab'.repeat(32)}::usdc::USDC`;
const DEPOSIT = 5_000_000n;

function stubClient(coinBalances: string[], addressBalance: string) {
  const coinTotal = coinBalances.reduce((sum, b) => sum + BigInt(b), 0n);
  return {
    getCoins: jest.fn().mockResolvedValue({
      data: coinBalances.map((balance, i) => ({
        coinType: USDC,
        coinObjectId: ADDR(String(i + 2)),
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

const intentData = (txb: Transaction) =>
  txb
    .getData()
    .commands.filter((command) => command.$Intent?.name === COIN_WITH_BALANCE_INTENT)
    .map((command) => command.$Intent?.data);

const kinds = (txb: Transaction) => txb.getData().commands.map((command) => command.$kind);

const terms = { coinType: USDC, decimals: 6, contributionAmount: 10_000_000n, securityDeposit: DEPOSIT };
const v11Policy = {
  settlement: terms,
  assets: [terms],
  setAtMs: 0,
  walletId: WALLET,
  legacyLedgerEntries: 0,
} as V11CircleAssetPolicy;

describe('security deposit (member_deposit_security_deposit) with an address balance', () => {
  const deposit = (client: ReturnType<typeof stubClient>) => {
    const txb = new Transaction();
    txb.setSender(MEMBER);
    return buildSecurityDepositTx(txb, client as never, {
      packageId: PKG,
      circleId: CIRCLE,
      walletId: WALLET,
      userAddress: MEMBER,
      currency: 'USDC',
      usdcCoinType: USDC,
      suiCoinType: '0x2::sui::SUI',
    }).then(() => txb);
  };

  it('posts the deposit from USDC held only in the address balance', async () => {
    const txb = await deposit(stubClient([], '5000000'));
    expect(intentData(txb)).toEqual([{ type: USDC, balance: DEPOSIT }]);
    expect(kinds(txb)).toEqual(['$Intent', 'MoveCall']);
    expect(txb.getData().commands[1].MoveCall?.arguments[2]).toEqual({ $kind: 'Result', Result: 0 });
  });

  it('posts it from coins plus the address balance (mixed)', async () => {
    const txb = await deposit(stubClient(['2000000'], '4000000'));
    expect(intentData(txb)).toEqual([{ type: USDC, balance: DEPOSIT }]);
  });

  it('keeps the coin-only transaction when the coins cover the deposit', async () => {
    const client = stubClient(['3000000', '4000000'], '9000000');
    const txb = await deposit(client);
    expect(kinds(txb)).toEqual(['MergeCoins', 'SplitCoins', 'MoveCall']);
    expect(client.getBalance).not.toHaveBeenCalled();
  });

  it('refuses before signing, counting both, when together they fall short', async () => {
    const error = await deposit(stubClient(['1000000'], '1000000')).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(InsufficientDepositBalanceError);
    expect((error as InsufficientDepositBalanceError).available).toBe(2_000_000n);
  });
});

describe('v11 post_security_deposit<T> with an address balance', () => {
  const post = (client: object) => {
    const txb = new Transaction();
    txb.setSender(MEMBER);
    return buildPostSecurityDepositTx(txb, client as never, {
      packageId: PKG,
      registryId: REGISTRY,
      circleId: CIRCLE,
      userAddress: MEMBER,
      policy: v11Policy,
    }).then((result) => ({ txb, result }));
  };

  it('posts the pinned deposit from USDC held only in the address balance', async () => {
    const { txb, result } = await post(stubClient([], '5000000'));
    expect(result).toEqual({ coinType: USDC, amount: DEPOSIT, usesGasCoinForValue: false });
    expect(intentData(txb)).toEqual([{ type: USDC, balance: DEPOSIT }]);
    expect(kinds(txb)).toEqual(['$Intent', 'MoveCall']);
    expect(txb.getData().commands[1].MoveCall?.arguments[3]).toEqual({ $kind: 'Result', Result: 0 });
  });

  it('posts it from coins plus the address balance (mixed)', async () => {
    const { txb } = await post(stubClient(['2000000'], '4000000'));
    expect(intentData(txb)).toEqual([{ type: USDC, balance: DEPOSIT }]);
  });

  it('refuses before signing, counting both, when together they fall short', async () => {
    const error = await post(stubClient(['1000000'], '1000000')).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(InsufficientCoinBalanceError);
    expect((error as InsufficientCoinBalanceError).available).toBe(2_000_000n);
  });
});

describe('wallet send with an address balance', () => {
  const send = (client: ReturnType<typeof stubClient>, amount = 3_000_000n) => {
    const txb = new Transaction();
    txb.setSender(MEMBER);
    return buildSendTokensTx(txb, client as never, {
      recipientAddress: RECIPIENT,
      amount,
      coinType: USDC,
      userAddress: MEMBER,
    }).then(() => txb);
  };

  it('sends USDC held only in the address balance', async () => {
    const txb = await send(stubClient([], '5000000'));
    expect(intentData(txb)).toEqual([{ type: USDC, balance: 3_000_000n }]);
    expect(kinds(txb)).toEqual(['$Intent', 'TransferObjects']);
  });

  it('sends from coins plus the address balance (mixed)', async () => {
    const txb = await send(stubClient(['1000000'], '4000000'));
    expect(intentData(txb)).toEqual([{ type: USDC, balance: 3_000_000n }]);
  });

  it('refuses before signing, counting both, when together they fall short', async () => {
    const error = await send(stubClient(['1000000'], '1000000')).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(InsufficientTokenBalanceError);
    expect((error as InsufficientTokenBalanceError).available).toBe(2_000_000n);
  });
});
