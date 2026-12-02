/**
 * NJA-3969 (Sui reads 1c): the shared pooled client reads through the working
 * 2.x layer when it carries a read source, not through the retired JSON-RPC.
 *
 * getPooledSuiClient() returns a 1.x SuiClient on the JSON-RPC failover
 * transport and attaches a 2.x read source (#175), but only
 * getReadingSuiClient() honours the source: the pooled client's own getObject
 * still asks JSON-RPC, which every testnet address now refuses. Here the
 * JSON-RPC transport (SuiHTTPTransport, as sui-rpc-failover constructs it) is
 * stubbed to answer HTTP 404 and the shared read layer (sui-read.ts
 * readObject) is stubbed to answer an object. The pooled client must return
 * the read layer's object, called as getReadingSuiClient() calls it, and never
 * ask the JSON-RPC transport. Nothing here reaches the network.
 */

/** What the stubbed JSON-RPC transport answers, by address: (url, request). */
const mockJsonRpcRequest = jest.fn();

jest.mock('@mysten/sui/client', () => ({
  ...(jest.requireActual('@mysten/sui/client') as Record<string, unknown>),
  // A real SuiClient over a stubbed HTTP transport: the retired JSON-RPC.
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
// The real v2-read-source.ts imports only these two; nothing here calls them.
jest.mock('../../lib/sui-graphql-reads', () => ({ fetchTypeLayout: jest.fn(), readAllEventsViaGraphql: jest.fn() }));
jest.mock('../../lib/v2-sui-client', () => ({ v2TxTransports: jest.fn(), v2Reads: jest.fn(), v2ListOwnedObjects: jest.fn() }));
// The shared read layer the pooled client must answer through.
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
const TYPE = '0xcore::njangi_circle::Circle';
const options = { showType: true, showContent: true };

/** The object as the read layer (readObject) answers it, in JSON-RPC's shape. */
const objectFromSource = {
  data: {
    objectId: OBJECT_ID,
    version: '7',
    digest: 'digest7',
    type: TYPE,
    content: { dataType: 'moveObject', type: TYPE, hasPublicTransfer: false, fields: { name: 'Njangi' } },
  },
};

beforeEach(() => {
  clearSuiRpcClientPool();
  // Every JSON-RPC address refuses every call.
  mockJsonRpcRequest.mockRejectedValue(new Error('Unexpected status code: 404'));
  (readObject as jest.Mock).mockResolvedValue(objectFromSource);
});

describe('the pooled Sui client reads off JSON-RPC when it carries a 2.x read source (NJA-3969)', () => {
  it('answers getObject with the read layer object, as getReadingSuiClient() does, never asking JSON-RPC', async () => {
    const pooled = getPooledSuiClient({ network: 'testnet' });
    // The source is attached (#175); the pooled client's own reads must honour it.
    expect(attachedV2ReadSource(pooled)).toBeDefined();

    // On main this rejects with 'Unexpected status code: 404': the read went to JSON-RPC.
    await expect(pooled.getObject({ id: OBJECT_ID, options })).resolves.toEqual(objectFromSource);

    expect(readObject).toHaveBeenCalledWith(OBJECT_ID, options, { network: 'testnet' });
    expect(mockJsonRpcRequest).not.toHaveBeenCalled();
  });
});
