// sponsored-tx-data.ts — read the transaction bytes a gas sponsor hands back,
// and check them against the kind this client built.
//
// The sponsor (Enoki) returns full TransactionData for the browser to sign.
// Since about 2026-10-07 it pays gas from an address balance: `payment` is
// empty, `owner` is the sponsor, and the expiration is `ValidDuring` (BCS
// tag 2). @mysten/sui 1.x, which the app builds with, knows only `None` and
// `Epoch`, so `Transaction.from(bytes)` threw "Unknown value 2 for enum
// TransactionExpiration" on every sponsored transaction and each one fell
// back to self-paid gas.
//
// The schema below is Sui's TransactionData with every expiration variant,
// laid out exactly as @mysten/sui 2.x (`@mysten/sui-v2`, 2.36.0) defines it.
// A fixture serialized by 2.x pins the layout (sponsored-tx-data.test.ts).
// It is built from 1.x's BCS pieces rather than imported from 2.x, because
// 2.x is ESM-only and loads only lazily through v2-sui-client.ts, never in
// Jest. This check has to run in Jest against tampered bytes, and it needs no
// network.

import { bcs } from '@mysten/sui/bcs';
import { normalizeSuiAddress } from '@mysten/sui/utils';

const expiryWindow = {
  minEpoch: bcs.option(bcs.u64()),
  maxEpoch: bcs.option(bcs.u64()),
  minTimestamp: bcs.option(bcs.u64()),
  maxTimestamp: bcs.option(bcs.u64()),
  chain: bcs.ObjectDigest,
  nonce: bcs.u32(),
};

const ValidDuring = bcs.struct('ValidDuring', expiryWindow);

const Validity = bcs.struct('Validity', {
  ...expiryWindow,
  allowedProposers: bcs.option(
    bcs.struct('AllowedProposers', {
      epoch: bcs.u64(),
      proposers: bcs.vector(bcs.u32()),
    }),
  ),
});

/** In protocol order: the BCS tag is the position. */
const TransactionExpiration = bcs.enum('TransactionExpiration', {
  None: null,
  Epoch: bcs.u64(),
  ValidDuring,
  Validity,
});

const TransactionData = bcs.enum('TransactionData', {
  V1: bcs.struct('TransactionDataV1', {
    kind: bcs.TransactionKind,
    sender: bcs.Address,
    gasData: bcs.GasData,
    expiration: TransactionExpiration,
  }),
});

export type SponsoredBytesRejection =
  /** The bytes are not TransactionData this schema can read. */
  | 'unparseable'
  /** They read, but do not serialize back to the same bytes (trailing or non-canonical data). */
  | 'not_canonical'
  | 'sender_mismatch'
  | 'kind_mismatch';

/**
 * The sponsor's bytes were refused before signing. A security check, not a
 * "sponsorship unavailable" answer: the caller still pays its own gas, but the
 * refusal is reported (sponsored-tx-client.ts), because a comparator that
 * refuses honest bytes looks exactly like sponsorship never working.
 */
export class SponsoredBytesRejected extends Error {
  readonly reason: SponsoredBytesRejection;
  /** The parser's own message, for 'unparseable'. Carries no address. */
  readonly detail?: string;

  constructor(reason: SponsoredBytesRejection, message: string, detail?: string) {
    super(message);
    this.name = 'SponsoredBytesRejected';
    this.reason = reason;
    this.detail = detail;
  }
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * Throw unless `sponsoredBytes` is the kind we built, sent by us, with only
 * gas data and expiration added by the sponsor.
 *
 * - The whole TransactionData must parse and serialize back to the same
 *   bytes, so nothing hides in trailing or non-canonical data.
 * - The sender must be `expectedSender`.
 * - The kind, serialized again from the parsed data, must be byte-identical
 *   to `expectedKindBytes`. An added command, a changed argument or target,
 *   or a different object all change these bytes.
 */
export function checkSponsoredTransactionBytes(
  sponsoredBytes: Uint8Array,
  expectedKindBytes: Uint8Array,
  expectedSender: string,
): void {
  let data: ReturnType<typeof TransactionData.parse>;
  try {
    data = TransactionData.parse(sponsoredBytes);
  } catch (err) {
    const detail = err instanceof Error ? err.message.slice(0, 200) : String(err).slice(0, 200);
    throw new SponsoredBytesRejected(
      'unparseable',
      `Sponsored transaction bytes could not be read: ${detail}`,
      detail,
    );
  }

  const v1 = data.V1;
  if (!v1 || !sameBytes(TransactionData.serialize(data).toBytes(), sponsoredBytes)) {
    throw new SponsoredBytesRejected(
      'not_canonical',
      'Sponsored transaction bytes carry data beyond one transaction. Refusing to sign.',
    );
  }

  const sender = v1.sender ? normalizeSuiAddress(v1.sender) : null;
  if (!sender || sender !== normalizeSuiAddress(expectedSender)) {
    throw new SponsoredBytesRejected(
      'sender_mismatch',
      `Sponsored transaction sender ${sender ?? '(none)'} does not match this session (${expectedSender}).`,
    );
  }

  const kindBytes = bcs.TransactionKind.serialize(v1.kind).toBytes();
  if (!sameBytes(kindBytes, expectedKindBytes)) {
    throw new SponsoredBytesRejected(
      'kind_mismatch',
      'Sponsored transaction body does not match the transaction this client built. Refusing to sign.',
    );
  }
}
