/**
 * NJA-3969 (Sui reads 1c), beside pooled-client-reads-off-json-rpc.test.ts:
 * the pooled client's read methods keep the read layer's failures (a read
 * that fails is not answered from JSON-RPC instead), stay out of equality
 * checks and logs, and are installed only on a client carrying a 2.x read
 * source; and when every endpoint is benched for having retired JSON-RPC, the
 * cooldown error says so. The JSON-RPC transport is stubbed; nothing here
 * reaches the network.
 */

const mockJsonRpcRequest = jest.fn();

jest.mock('@mysten/sui/client', () => ({
  ...(jest.requireActual('@mysten/sui/client') as Record<string, unknown>),
  SuiHTTPTransport: function MockSuiHTTPTransport({ url }: { url: string }) {
    return {
      url,
      request: (input: unknown) => mockJsonRpcRequest(url, input),
      subscribe: async () => async () => true,
    };
  },
}));
jest.mock('../../services/network-config', () => ({
  getCurrentNetwork: () => 'testnet',
  getNetworkConfig: () => ({ rpcUrl: 'https://primary.rpc', rpcAltUrl: 'https://alt.rpc' }),
}));
jest.mock('../../lib/sui-graphql-reads', () => ({ fetchTypeLayout: jest.fn(), readAllEventsViaGraphql: jest.fn() }));
jest.mock('../../lib/v2-sui-client', () => ({ v2TxTransports: jest.fn(), v2Reads: jest.fn(), v2ListOwnedObjects: jest.fn() }));
jest.mock('../../lib/sui-read', () => ({
  readObject: jest.fn(),
  readObjects: jest.fn(),
  listDynamicFields: jest.fn(),
  readDynamicFieldObject: jest.fn(),
  queryEventsCached: jest.fn(),
}));

import { readObject } from '../../lib/sui-read';
import { attachedV2ReadSource } from '../../lib/v2-read-source';
import { clearSuiRpcClientPool, getPooledSuiClient } from '../../services/sui-rpc-failover';

const OBJECT_ID = `0x${'c1'.repeat(32)}`;
const RETIRED = 'Sui JSON-RPC endpoint has been deprecated. Please use the gRPC endpoint instead';

let warn: jest.SpyInstance;

beforeEach(() => {
  clearSuiRpcClientPool();
  mockJsonRpcRequest.mockReset();
  (readObject as jest.Mock).mockReset();
  warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  warn.mockRestore();
});

describe('the pooled Sui client off JSON-RPC, on failure paths (NJA-3969)', () => {
  it('passes a failed read on as it failed, never asking JSON-RPC instead', async () => {
    const failure = new Error('[sui-read] no source read it');
    (readObject as jest.Mock).mockRejectedValue(failure);
    const pooled = getPooledSuiClient({ network: 'testnet' });

    await expect(pooled.getObject({ id: OBJECT_ID })).rejects.toBe(failure);

    expect(readObject).toHaveBeenCalledWith(OBJECT_ID, {}, { network: 'testnet' });
    expect(mockJsonRpcRequest).not.toHaveBeenCalled();
  });

  it('carries its read methods as non-enumerable own properties', () => {
    const pooled = getPooledSuiClient({ network: 'testnet' });

    expect(Object.prototype.hasOwnProperty.call(pooled, 'getObject')).toBe(true);
    expect(Object.keys(pooled)).not.toContain('getObject');
    expect(Object.keys(pooled)).not.toContain('queryEvents');
  });

  it('leaves a client without a read source on JSON-RPC', async () => {
    const answer = { data: { objectId: OBJECT_ID, version: '1', digest: 'digest1' } };
    mockJsonRpcRequest.mockResolvedValue(answer);
    const other = getPooledSuiClient({ rpcUrl: 'https://elsewhere.rpc' });
    expect(attachedV2ReadSource(other)).toBeUndefined();

    await expect(other.getObject({ id: OBJECT_ID })).resolves.toEqual(answer);

    expect(mockJsonRpcRequest).toHaveBeenCalledWith(
      'https://elsewhere.rpc',
      expect.objectContaining({ method: 'sui_getObject' }),
    );
    expect(readObject).not.toHaveBeenCalled();
  });

  it('says JSON-RPC is retired when every endpoint is cooling down for that', async () => {
    mockJsonRpcRequest.mockRejectedValue(new Error(RETIRED));
    const pooled = getPooledSuiClient({ network: 'testnet' });

    // Not a read the layer serves, so it still asks JSON-RPC: every endpoint refuses and is benched.
    await expect(pooled.getLatestCheckpointSequenceNumber()).rejects.toThrow(RETIRED);
    await expect(pooled.getLatestCheckpointSequenceNumber()).rejects.toThrow(/have retired JSON-RPC/);
  });
});
