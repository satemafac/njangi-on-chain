// v2CreatedObjects (v2-sui-client.ts): the objects a transaction created, read
// with @mysten/sui 2.x `core.getTransaction` on Sui gRPC first, GraphQL second.
// The SDK's clients are stubbed (the real package is ESM-only and never loads
// in Jest), so nothing here reaches the network.
//
// What must hold: Sui's fullnodes (gRPC) keep no history, so a "not found"
// there is not the answer: GraphQL is asked next. A transaction neither can
// read throws.

const grpcCore = { getTransaction: jest.fn() };
const graphqlCore = { getTransaction: jest.fn() };

jest.mock('@mysten/sui-v2/grpc', () => ({ SuiGrpcClient: jest.fn(() => ({ core: grpcCore })) }), { virtual: true });
jest.mock('@mysten/sui-v2/graphql', () => ({ SuiGraphQLClient: jest.fn(() => ({ core: graphqlCore })) }), { virtual: true });
jest.mock('@mysten/sui-v2/transactions', () => ({ Transaction: class {} }), { virtual: true });
jest.mock('@/services/network-config', () => ({
  getGraphqlUrlForNetwork: () => 'https://graphql.test.invalid/graphql',
}));

import { v2CreatedObjects } from '@/lib/v2-sui-client';

const CIRCLE = `0x${'c1'.repeat(32)}`;
const CIRCLE_TYPE = `0x${'89'.repeat(32)}::njangi_circles::Circle`;

const created = {
  $kind: 'Transaction',
  Transaction: {
    digest: 'DIGEST123',
    status: { success: true, error: null },
    effects: { changedObjects: [{ objectId: CIRCLE, idOperation: 'Created', outputVersion: '5', outputDigest: 'D', outputOwner: null }] },
    objectTypes: { [CIRCLE]: CIRCLE_TYPE },
  },
};

beforeEach(() => {
  grpcCore.getTransaction.mockReset();
  graphqlCore.getTransaction.mockReset();
});

describe('v2CreatedObjects', () => {
  it('answers from gRPC, asking for the effects and object types, and never asks GraphQL then', async () => {
    grpcCore.getTransaction.mockResolvedValue(created);

    await expect(v2CreatedObjects('testnet', 'DIGEST123')).resolves.toEqual([
      { type: 'created', objectId: CIRCLE, objectType: CIRCLE_TYPE },
    ]);
    expect(grpcCore.getTransaction).toHaveBeenCalledWith({
      digest: 'DIGEST123',
      include: { effects: true, objectTypes: true },
    });
    expect(graphqlCore.getTransaction).not.toHaveBeenCalled();
  });

  it('asks GraphQL when gRPC answers "not found": fullnodes keep no history', async () => {
    grpcCore.getTransaction.mockRejectedValue(new Error('Transaction DIGEST123 not found'));
    graphqlCore.getTransaction.mockResolvedValue(created);

    await expect(v2CreatedObjects('testnet', 'DIGEST123')).resolves.toEqual([
      { type: 'created', objectId: CIRCLE, objectType: CIRCLE_TYPE },
    ]);
    expect(graphqlCore.getTransaction).toHaveBeenCalledTimes(1);
  });

  it('throws when neither can read the transaction, never "created nothing"', async () => {
    grpcCore.getTransaction.mockRejectedValue(new Error('Transaction DIGEST123 not found'));
    graphqlCore.getTransaction.mockRejectedValue(new Error('graphql: transaction DIGEST123 not indexed'));

    await expect(v2CreatedObjects('testnet', 'DIGEST123')).rejects.toThrow(/not indexed/);
  });
});
