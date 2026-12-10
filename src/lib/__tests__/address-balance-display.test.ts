// What people see: a member's balance is their Coin objects PLUS their Sui
// address balance. USDC credited by `send_funds` creates no Coin object, so a
// coin-only figure showed such a member $0. The read layer and the pooled
// client are stubs; nothing reaches the network.

jest.mock('@/services/network-config', () => ({ getCurrentNetwork: () => 'testnet' }));
jest.mock('@/services/sui-rpc-failover', () => ({ getPooledSuiClient: jest.fn() }));
jest.mock('@/lib/v2-sui-client', () => ({ v2TxTransports: jest.fn(), v2Reads: jest.fn() }));
jest.mock('@/lib/sui-read', () => ({
  readObject: jest.fn(),
  readObjects: jest.fn(),
  listDynamicFields: jest.fn(),
  readDynamicFieldObject: jest.fn(),
  queryEventsCached: jest.fn(),
}));

import { getPooledSuiClient } from '@/services/sui-rpc-failover';
import { v2Reads } from '@/lib/v2-sui-client';
import { clearReadingSuiClients, readBalance } from '@/lib/reading-sui-client';
import { attachV2ReadSource, type V2ReadSource } from '@/lib/v2-read-source';
import { toJsonRpcBalance } from '@/lib/v2-tx-mapping';

const OWNER = `0x${'1'.repeat(64)}`;
const USDC = `0x${'ab'.repeat(32)}::usdc::USDC`;

const v2Balance = (coinBalance: string, addressBalance: string) => ({
  coinType: USDC,
  coinBalance,
  addressBalance,
  balance: String(BigInt(coinBalance) + BigInt(addressBalance)),
});

function serveBalance(coinBalance: string, addressBalance: string) {
  (getPooledSuiClient as jest.Mock).mockReturnValue(attachV2ReadSource({}, { network: 'testnet' } as V2ReadSource));
  (v2Reads as jest.Mock).mockReturnValue({
    getBalance: async () => toJsonRpcBalance(v2Balance(coinBalance, addressBalance) as never),
  });
}

beforeEach(() => {
  clearReadingSuiClients();
});

describe('toJsonRpcBalance', () => {
  it('carries both parts next to the coin-only totalBalance the builders read', () => {
    expect(toJsonRpcBalance(v2Balance('2000000', '4000000') as never)).toMatchObject({
      totalBalance: '2000000',
      coinBalance: '2000000',
      addressBalance: '4000000',
    });
  });
});

describe('readBalance: the balance a member is shown', () => {
  it('shows USDC held only in the address balance', async () => {
    serveBalance('0', '5000000');
    await expect(readBalance(OWNER, USDC, 'testnet')).resolves.toMatchObject({
      totalBalance: '5000000',
      coinBalance: '0',
      addressBalance: '5000000',
    });
  });

  it('shows coins plus the address balance (mixed)', async () => {
    serveBalance('2000000', '4000000');
    await expect(readBalance(OWNER, USDC, 'testnet')).resolves.toMatchObject({ totalBalance: '6000000' });
  });

  it('shows coins alone unchanged', async () => {
    serveBalance('7000000', '0');
    await expect(readBalance(OWNER, USDC, 'testnet')).resolves.toMatchObject({ totalBalance: '7000000' });
  });

  it('throws on an unreadable balance rather than showing zero', async () => {
    (getPooledSuiClient as jest.Mock).mockReturnValue(attachV2ReadSource({}, { network: 'testnet' } as V2ReadSource));
    (v2Reads as jest.Mock).mockReturnValue({ getBalance: async () => ({ coinType: USDC }) });
    await expect(readBalance(OWNER, USDC, 'testnet')).rejects.toThrow('could not be read');
  });
});
