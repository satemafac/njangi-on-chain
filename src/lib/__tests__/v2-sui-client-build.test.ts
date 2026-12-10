// The 2.x build transport (v2-sui-client.ts) receives the app's 1.x
// transaction as JSON. A payment that draws on a Sui address balance carries
// @mysten/sui's CoinWithBalance intent, which only the 2.x build can resolve
// (it redeems from the address balance with `0x2::coin::redeem_funds`). The
// intent must reach 2.x unresolved: 1.x's own resolver knows only Coin objects
// and cannot run without a client. The 2.x package is stubbed (ESM-only, never
// loaded in Jest); nothing reaches the network.

const fromCalls: string[] = [];
const buildCalls: unknown[] = [];

jest.mock('@mysten/sui-v2/grpc', () => ({ SuiGrpcClient: function SuiGrpcClient() { return { core: {} }; } }), {
  virtual: true,
});
jest.mock('@mysten/sui-v2/graphql', () => ({ SuiGraphQLClient: function SuiGraphQLClient() { return { core: {} }; } }), {
  virtual: true,
});
jest.mock(
  '@mysten/sui-v2/transactions',
  () => ({
    Transaction: {
      from(json: string) {
        fromCalls.push(json);
        return {
          async build(options: unknown) {
            buildCalls.push(options);
            return new Uint8Array([7]);
          },
        };
      },
    },
  }),
  { virtual: true },
);
jest.mock('@/services/network-config', () => ({
  getGraphqlUrlForNetwork: () => 'https://graphql.test.invalid/graphql',
}));

import { Transaction } from '@mysten/sui/transactions';
import { addressBalanceBackedCoin, COIN_WITH_BALANCE_INTENT } from '@/lib/address-balance';
import { transactionJsonForV2Build } from '@/lib/tx-transport';
import { v2TxTransports } from '@/lib/v2-sui-client';

const SENDER = `0x${'1'.repeat(64)}`;
const ESCROW = `0x${'e'.repeat(64)}`;
const USDC = `0x${'ab'.repeat(32)}::usdc::USDC`;

function shareFromAddressBalance(): Transaction {
  const txb = new Transaction();
  txb.setSender(SENDER);
  const coin = addressBalanceBackedCoin(txb, USDC, 5_000_000n);
  txb.moveCall({
    target: `0x${'9'.repeat(64)}::njangi_cycle_escrow::contribute`,
    typeArguments: [USDC],
    arguments: [txb.object(ESCROW), coin],
  });
  return txb;
}

const intentsIn = (json: string) =>
  (JSON.parse(json) as { commands: Array<{ $Intent?: { name: string; data: unknown } }> }).commands.filter(
    (command) => command.$Intent?.name === COIN_WITH_BALANCE_INTENT,
  );

beforeEach(() => {
  fromCalls.length = 0;
  buildCalls.length = 0;
});

describe('transactionJsonForV2Build', () => {
  it('keeps the CoinWithBalance intent unresolved, for 2.x to resolve against the address balance', async () => {
    const json = await transactionJsonForV2Build(shareFromAddressBalance());
    expect(intentsIn(json).map((command) => command.$Intent?.data)).toEqual([{ type: USDC, balance: '5000000' }]);
  });

  it('leaves a transaction without intents exactly as plain toJSON writes it', async () => {
    const txb = new Transaction();
    txb.setSender(SENDER);
    txb.splitCoins(txb.gas, [1]);
    expect(await transactionJsonForV2Build(txb)).toBe(await txb.toJSON());
  });
});

describe('v2 build transport', () => {
  it('hands a payment drawing on the address balance to the 2.x build with its intent intact', async () => {
    const [grpc] = await v2TxTransports('testnet');
    await expect(grpc.build(shareFromAddressBalance())).resolves.toEqual(new Uint8Array([7]));
    expect(fromCalls).toHaveLength(1);
    expect(intentsIn(fromCalls[0]).map((command) => command.$Intent?.data)).toEqual([
      { type: USDC, balance: '5000000' },
    ]);
  });

  it('passes onlyTransactionKind through, as before', async () => {
    const [, graphql] = await v2TxTransports('testnet');
    await graphql.build(shareFromAddressBalance(), { onlyTransactionKind: true });
    expect(buildCalls).toEqual([expect.objectContaining({ onlyTransactionKind: true })]);
  });
});
