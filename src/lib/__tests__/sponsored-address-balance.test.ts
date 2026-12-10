// A payment that draws on a Sui address balance is not offered to the gas
// sponsor in this stage: its kind carries a FundsWithdrawal input that the
// sponsor checks (1.x on both sides) cannot read, and the sponsor's allowlist
// has no `0x2::coin::redeem_funds`. It goes straight to the member's own gas
// (coins or SUI address balance) instead of spending a kind build and an
// Enoki round trip on a certain decline. Nothing here reaches the network.

jest.mock('@/lib/zklogin-client-signer', () => ({
  loadSignerSession: jest.fn(() => null),
  signTransactionBytes: jest.fn(async () => 'stub-signature'),
}));

import type { SuiClient } from '@mysten/sui/client';
import type { Transaction } from '@mysten/sui/transactions';
import { addressBalanceBackedCoin } from '@/lib/address-balance';
import { trySponsoredExecute } from '@/lib/sponsored-tx-client';
import { TX_TRANSPORT_KEY, type TxTransport } from '@/lib/tx-transport';

const USER = `0x${'a'.repeat(64)}`;
const ESCROW = `0x${'e'.repeat(64)}`;
const USDC = `0x${'ab'.repeat(32)}::usdc::USDC`;
const session = { userAddress: USER, ephemeralPrivateKey: 'k', zkProofs: {}, userSalt: '1', maxEpoch: 99 } as never;

function clientWithTransport() {
  const transport: TxTransport = {
    name: 'stub',
    build: jest.fn(async () => new Uint8Array([1])),
    execute: jest.fn(),
    waitForTransaction: jest.fn(),
  };
  return { client: { [TX_TRANSPORT_KEY]: transport } as unknown as SuiClient, transport };
}

const payFromAddressBalance = (txb: Transaction) => {
  const coin = addressBalanceBackedCoin(txb, USDC, 5_000_000n);
  txb.moveCall({
    target: `0x${'9'.repeat(64)}::njangi_cycle_escrow::contribute`,
    typeArguments: [USDC],
    arguments: [txb.object(ESCROW), coin],
  });
};

describe('trySponsoredExecute with an address-balance payment', () => {
  it('pays its own gas without building a kind or asking the sponsor', async () => {
    const fetchSpy = jest.fn();
    global.fetch = fetchSpy as unknown as typeof fetch;
    const { client, transport } = clientWithTransport();

    const result = await trySponsoredExecute({ action: 'pay', buildKind: payFromAddressBalance, client, session });

    expect(result).toBeNull();
    // A count, not the calls: printing a 1.x Transaction runs its async toJSON.
    expect((transport.build as jest.Mock).mock.calls.length).toBe(0);
    expect(fetchSpy.mock.calls.length).toBe(0);
  });
});
