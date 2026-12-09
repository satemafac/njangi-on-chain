/**
 * The gas sponsor now pays from an address balance: its TransactionData has
 * no gas coins, the sponsor as gas owner, and a `ValidDuring` expiration
 * (BCS tag 2). @mysten/sui 1.x could not read that tag, so every sponsored
 * transaction fell back to self-paid gas without a visible error.
 *
 * FIXTURE_2X below was serialized by @mysten/sui 2.36.0 (`@mysten/sui-v2`,
 * `bcs.TransactionData`) from the contribute kind built here, with synthetic
 * addresses only. It pins the layout the checker reads. The tampered cases
 * keep 2.x's gas-and-expiration tail and change only what the checker must
 * catch.
 */
import { Transaction } from '@mysten/sui/transactions';
import type { SuiClient } from '@mysten/sui/client';
import { fromBase64, fromHex, toBase64 } from '@mysten/sui/utils';
import {
  checkSponsoredTransactionBytes,
  SponsoredBytesRejected,
  type SponsoredBytesRejection,
} from '@/lib/sponsored-tx-data';
import { trySponsoredExecute } from '@/lib/sponsored-tx-client';
import { signTransactionBytes } from '@/lib/zklogin-client-signer';

jest.mock('@sentry/nextjs', () => ({ captureMessage: jest.fn() }));
jest.mock('@/lib/zklogin-client-signer', () => ({
  loadSignerSession: jest.fn(() => null),
  signTransactionBytes: jest.fn(async () => 'stub-signature'),
}));

const { captureMessage } = jest.requireMock('@sentry/nextjs') as { captureMessage: jest.Mock };

const USER = '0x' + 'a'.repeat(64);
const OTHER = '0x' + 'b'.repeat(64);
const PKG = '0x' + '1'.repeat(64);
const client = {} as SuiClient;

/** Sender USER; gas: no coins, owner 0xcc…cc, price 1000, budget 50000000; ValidDuring epochs 900–901, nonce 7. */
const FIXTURE_2X =
  'AAACAQDu7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7gEAAAAAAAAAIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQD//////////////////////////////////////////wEAAAAAAAAAIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQARERERERERERERERERERERERERERERERERERERERERERNuamFuZ2lfY3ljbGVfZXNjcm93CmNvbnRyaWJ1dGUBBwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACA3N1aQNTVUkAAgEAAAEBAKqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqAMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzM6AMAAAAAAACA8PoCAAAAAAIBhAMAAAAAAAABhQMAAAAAAAAAACAiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIgcAAAA=';

function objRef(id: string) {
  return { objectId: id, version: '1', digest: '11111111111111111111111111111111' };
}

function contributeCall(txb: Transaction, coin = '0x' + 'f'.repeat(64)) {
  txb.moveCall({
    target: `${PKG}::njangi_cycle_escrow::contribute`,
    typeArguments: ['0x2::sui::SUI'],
    arguments: [txb.objectRef(objRef('0x' + 'e'.repeat(64))), txb.objectRef(objRef(coin))],
  });
}

async function buildKind(fill: (txb: Transaction) => void): Promise<Uint8Array> {
  const txb = new Transaction();
  fill(txb);
  return txb.build({ client, onlyTransactionKind: true });
}

const fixture = fromBase64(FIXTURE_2X);
let kind: Uint8Array;
/** GasData (49 bytes with no coins) then the expiration, exactly as 2.x wrote them. */
let tail: Uint8Array;
const GAS_DATA_LENGTH = 1 + 32 + 8 + 8;

/** TransactionData::V1 = tag 0, kind, sender, then gas data and expiration. */
function sponsored(kindBytes: Uint8Array, sender = USER, rest = tail): Uint8Array {
  return Uint8Array.from([0, ...kindBytes, ...fromHex(sender.slice(2)), ...rest]);
}

function rejection(fn: () => void): SponsoredBytesRejection | 'accepted' {
  try {
    fn();
    return 'accepted';
  } catch (err) {
    if (err instanceof SponsoredBytesRejected) return err.reason;
    throw err;
  }
}

beforeAll(async () => {
  kind = await buildKind((txb) => contributeCall(txb));
  tail = fixture.slice(1 + kind.length + 32);
});

describe('checkSponsoredTransactionBytes, on address-balance gas', () => {
  it('builds the same kind 2.x was given, so the splice below reproduces the fixture', () => {
    expect(sponsored(kind)).toEqual(fixture);
    // The tail is gas data with no coins, then expiration tag 2 (ValidDuring).
    expect(tail[0]).toBe(0);
    expect(tail[GAS_DATA_LENGTH]).toBe(2);
  });

  it('accepts the bytes 2.x serialized: no gas coins, the sponsor as owner, a ValidDuring expiration', () => {
    expect(rejection(() => checkSponsoredTransactionBytes(fixture, kind, USER))).toBe('accepted');
  });

  it('accepts the older expirations too (None, Epoch) and the Validity variant', () => {
    const gas = tail.slice(0, GAS_DATA_LENGTH);
    const none = Uint8Array.from([...gas, 0]);
    const epoch = Uint8Array.from([...gas, 1, 0x84, 0x03, 0, 0, 0, 0, 0, 0]);
    // Validity = ValidDuring's fields, then an optional AllowedProposers (here none).
    const validity = Uint8Array.from([...gas, 3, ...tail.slice(GAS_DATA_LENGTH + 1), 0]);
    for (const rest of [none, epoch, validity]) {
      expect(rejection(() => checkSponsoredTransactionBytes(sponsored(kind, USER, rest), kind, USER))).toBe('accepted');
    }
  });

  it('refuses an added command', async () => {
    const withExtra = await buildKind((txb) => {
      contributeCall(txb);
      txb.moveCall({
        target: `${PKG}::njangi_circles::delete_circle`,
        arguments: [txb.objectRef(objRef('0x' + 'd'.repeat(64)))],
      });
    });
    expect(rejection(() => checkSponsoredTransactionBytes(sponsored(withExtra), kind, USER))).toBe('kind_mismatch');
  });

  it('refuses a changed argument', async () => {
    const otherCoin = await buildKind((txb) => contributeCall(txb, '0x' + '7'.repeat(64)));
    expect(rejection(() => checkSponsoredTransactionBytes(sponsored(otherCoin), kind, USER))).toBe('kind_mismatch');
  });

  it('refuses another sender', () => {
    expect(rejection(() => checkSponsoredTransactionBytes(sponsored(kind, OTHER), kind, USER))).toBe('sender_mismatch');
  });

  it('refuses bytes after the transaction', () => {
    const trailing = Uint8Array.from([...fixture, 0]);
    expect(rejection(() => checkSponsoredTransactionBytes(trailing, kind, USER))).toBe('not_canonical');
  });

  it('refuses an expiration it does not know, and says it could not read the bytes', () => {
    const unknown = Uint8Array.from(tail);
    unknown[GAS_DATA_LENGTH] = 9;
    expect(rejection(() => checkSponsoredTransactionBytes(sponsored(kind, USER, unknown), kind, USER))).toBe('unparseable');
  });
});

describe('trySponsoredExecute, when the sponsor pays from an address balance', () => {
  const session = {
    userAddress: USER,
    ephemeralPrivateKey: 'k',
    zkProofs: {},
    userSalt: '1',
    maxEpoch: 99,
  } as never;
  const DIGEST = 'sponsored-digest-1';

  function mockFetch(prepared: Record<string, unknown>) {
    const fetchMock = jest.fn(async (url: RequestInfo | URL) => {
      if (String(url).includes('/api/sponsor/prepare')) {
        return { ok: true, json: async () => prepared } as Response;
      }
      return { ok: true, json: async () => ({ digest: DIGEST }) } as Response;
    });
    global.fetch = fetchMock as unknown as typeof fetch;
    return fetchMock;
  }

  const run = () =>
    trySponsoredExecute({
      action: 'collectPayout',
      buildKind: (txb) => contributeCall(txb),
      client: { waitForTransaction: jest.fn().mockResolvedValue({ digest: DIGEST }) } as unknown as SuiClient,
      session,
    });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('signs and submits the 2.x bytes instead of falling back', async () => {
    const fetchMock = mockFetch({ sponsored: true, bytes: FIXTURE_2X, digest: DIGEST });

    await expect(run()).resolves.toEqual({ digest: DIGEST, sponsored: true, effects: undefined });
    expect(signTransactionBytes).toHaveBeenCalledWith(session, fixture);
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual(['/api/sponsor/prepare', '/api/sponsor/execute']);
    expect(captureMessage).not.toHaveBeenCalled();
  });

  it('reports a refusal to Sentry, without addresses, and pays its own gas', async () => {
    mockFetch({ sponsored: true, bytes: toBase64(sponsored(kind, OTHER)), digest: DIGEST });

    await expect(run()).resolves.toBeNull();
    expect(signTransactionBytes).not.toHaveBeenCalled();
    expect(captureMessage).toHaveBeenCalledTimes(1);
    const [message, context] = captureMessage.mock.calls[0];
    expect(message).toMatch(/refused before signing/);
    expect(context.tags).toEqual({
      feature: 'gas-sponsorship',
      sponsorship_outcome: 'verify_refused',
      reason: 'sender_mismatch',
      action: 'collectPayout',
    });
    expect(JSON.stringify(captureMessage.mock.calls)).not.toMatch(/aaaa|bbbb/);
  });

  it('reports bytes it cannot read, with the parser\'s message', async () => {
    const unknown = Uint8Array.from(tail);
    unknown[GAS_DATA_LENGTH] = 9;
    mockFetch({ sponsored: true, bytes: toBase64(sponsored(kind, USER, unknown)), digest: DIGEST });

    await expect(run()).resolves.toBeNull();
    expect(captureMessage.mock.calls[0][1].tags.reason).toBe('unparseable');
    expect(captureMessage.mock.calls[0][1].extra.detail).toMatch(/TransactionExpiration/);
  });

  it('does not report a sponsor that declined: that is policy, not a failure', async () => {
    mockFetch({ sponsored: false, reason: 'not_premium' });

    await expect(run()).resolves.toBeNull();
    expect(captureMessage).not.toHaveBeenCalled();
  });
});
