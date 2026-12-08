// cycle-escrow-discovery.ts — Auto-discover the live per-cycle escrow for a
// circle so members never have to copy/paste object ids.
//
// Two tiers, the durable one first, and every candidate VERIFIED before it
// is returned (the object exists, is a `njangi_cycle_escrow::CycleEscrow<T>`,
// and its `circle_id` points back at this circle):
//
//   1. the Circle's `escrow_history` dynamic field — a `vector<ID>` of every
//      escrow opened for the circle through the v1.1 indexed entries, oldest
//      first, so the LAST id is the current round. One object read, served
//      by every RPC endpoint, immune to event retention.
//
//      Tie-break: the NEWEST entry wins — never an older entry that happens
//      to be unfinalized. Production 2026-08-30 (circle 0xa3fada…675ed)
//      minted two escrows for one round 34 seconds apart; the newer one is
//      the admin's latest intent, and resolving to it converges every
//      member's page onto a single pot, while "prefer the unfinalized one"
//      would resurrect the empty orphan the moment the real round settled.
//      The orphan reads as abandoned and its funds (if any) go back through
//      the ordinary cancel path.
//
//      One exception, from Circle Record v1.2: the circle's open-round
//      marker. Every indexed open writes it, naming the escrow the contract
//      now holds the round open for, and the duplicate-open guard
//      (`E_ROUND_ALREADY_OPEN`) refuses a second open of that round. When
//      the newest history entry is a DIFFERENT escrow for the marked round
//      (same cycle, same recipient), the marker's escrow is the members'
//      round and the newer one is the duplicate, however it got into the
//      history. A marker for another round leaves newest-wins alone.
//   2. `CycleEscrowOpened` events — the historical path, kept as the fallback
//      for circles whose history field does not exist: they predate the
//      indexed opens, or their rounds were opened through the original
//      entries.
//
// Why the event scan could not stay primary: after Sui retired JSON-RPC on
// its public fullnodes, the configured primary (publicnode) prunes event
// history and answers EVERY `queryEvents` with "Could not find the
// referenced transaction events" — persistent, not transient — so the scan
// only ever succeeded on blockvision, which rations requests. Observed on
// production 2026-08-29/30: across one rotation lap of a three-member circle
// the contribute panel fell into its "couldn't reach the network" state four
// separate times, each clearing on reload, every one a 429 from the single
// endpoint that still served events.
//
// Doctrine (shared with custody-wallet-discovery.ts): a read that FAILED
// must surface as unknown — a thrown error here, which the panel renders as
// a retry — and must never be collapsed into "no escrow", which the panel
// renders as "this round hasn't been opened yet" and tells members to go
// chase an admin who already opened it.

import type { PaginatedEvents, SuiClient } from '@mysten/sui/client';
import type { NetworkType } from '../services/whatsapp-registry-service';
import { getNetworkConfig, getPackageIdForNetwork } from '../services/network-config';
import { getPublishedPackageMetadata } from './circle-chain';
import { appPackageIds } from './app-packages';
import { extractPackageIdFromMoveType } from './package-lineage';
import { getPooledSuiClient, withSuiRpcFailover } from '../services/sui-rpc-failover';
import type { CircleRotationPointer } from './cycle-round-progression';

/** Which discovery tier produced a summary. */
export type CycleEscrowDiscoverySource = 'escrow_history' | 'open_round' | 'events';

export interface CycleEscrowSummary {
  escrowId: string;
  circleId: string;
  cycleNo: number;
  recipient: string;
  contributionAmount: string;
  requiredContributors: number;
  assetType: string;
  openedAtMs: number;
  source: CycleEscrowDiscoverySource;
}

export interface CycleEscrowLiveState {
  escrowId: string;
  cycleNo: number;
  recipient: string;
  contributionAmount: string;
  requiredContributors: number;
  contributorsSoFar: number;
  totalContributed: string;
  assetType: string;
  finalized: boolean;
  claimed: boolean;
  /**
   * Terminal: refunds began (cancel of an unfinalized escrow, or an expired
   * claim). Contributions, finalize and redeem all abort on chain from
   * here, so the panel must stop offering "pay your share" and instead let
   * the admin open the round again — chaining `release_open_round` once the
   * duplicate-open guard is published, because the refunded escrow still
   * pins its round until released.
   */
  refunded: boolean;
  /**
   * When the claim window closes: the mirror of the minted Claim's expiry,
   * written at finalize (0 until then). After it, collecting aborts 211 and
   * `refund_expired_claim` sends the pot back to the contributors. Judge it
   * against the chain clock (chain-clock.ts), never the device's.
   */
  claimExpiresAtMs: number;
  /**
   * The round's due date from the frozen snapshot (`snapshot.due_at_ms`).
   * Seven days after it (the contract's CANCEL_GRACE_MS, mirrored in
   * cycle-escrow-collect.ts) an unfinalized round with contributions in it
   * can be cancelled by anyone, each share going back to the member who
   * paid it. Judge it against the chain clock, never the device's. 0 when
   * the snapshot carried none.
   */
  dueAtMs: number;
  contributedMembers: string[];
  /** Full rotation member list from the frozen snapshot (includes the
   *  recipient). The UI uses this to render a per-member progress ring. */
  members: string[];
  /** Phase 7: mirrors the on-chain `requires_attestation` flag. UI uses
   *  this to decide whether to route through the gated contribute/finalize
   *  paths that require a valid ComplianceAttestation. */
  requiresAttestation: boolean;
}

function packageIdFor(network: NetworkType): string {
  // Prefer the canonical resolver (handles legacy NEXT_PUBLIC_PACKAGE_ID
  // fallback). Browser bundles can return undefined from direct
  // process.env reads if the dev server was started before .env.local
  // was populated, which would silently break round discovery.
  const fromConfig = getPackageIdForNetwork(network);
  if (fromConfig && fromConfig.trim() !== '') return fromConfig;
  const envKey =
    network === 'mainnet'
      ? 'NEXT_PUBLIC_MAINNET_PACKAGE_ID'
      : 'NEXT_PUBLIC_TESTNET_PACKAGE_ID';
  const id = process.env[envKey];
  if (!id) {
    throw new Error(
      `Missing ${envKey}; cannot auto-discover CycleEscrow. Restart the dev server.`,
    );
  }
  return id;
}

// Move struct/event types are anchored to the package's ORIGINAL id, not the
// published-at, and that identity is preserved across upgrades. So a
// `MoveEventType` filter built from the (post-upgrade) published-at id matches
// nothing — querying `CycleEscrowOpened` events after a v1→v3 upgrade silently
// returned zero rows, which surfaced as a perpetual "round hasn't been opened
// yet" even though the open tx had landed. Prefer the original id for event
// queries; fall back to the published-at when no lineage is recorded.
export function eventTypePackageIdFor(network: NetworkType): string {
  const { originalId } = getPublishedPackageMetadata(network);
  if (originalId && originalId.trim() !== '') return originalId;
  return packageIdFor(network);
}

function decodeBytes(raw: unknown): Uint8Array {
  if (!raw) return new Uint8Array();
  if (raw instanceof Uint8Array) return raw;
  if (Array.isArray(raw)) return new Uint8Array(raw as number[]);
  if (typeof raw === 'string') {
    return /^[0-9a-fA-F]+$/.test(raw)
      ? new Uint8Array(Buffer.from(raw, 'hex'))
      : new Uint8Array(Buffer.from(raw, 'base64'));
  }
  return new Uint8Array();
}

function bytesToCanonicalType(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

// Pads as well as prefixing, so an id that arrives unpadded (a URL, an event
// payload) still compares equal to the 64-hex form the RPC returns. Not
// @mysten/sui's normalizeSuiObjectId, which does not strip an existing 0x —
// see custody-wallet-discovery.ts.
function normalizeAddress(value: string): string {
  return '0x' + value.trim().toLowerCase().replace(/^0x/, '').padStart(64, '0');
}

function matchesCircle(eventCircle: unknown, target: string): boolean {
  if (typeof eventCircle !== 'string') return false;
  return normalizeAddress(eventCircle) === normalizeAddress(target);
}

/** A nested Move struct arrives as `{ type, fields }` on most nodes and flattened on some. */
function unwrapStruct(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const inner = record.fields;
  if (inner && typeof inner === 'object' && !Array.isArray(inner)) {
    return inner as Record<string, unknown>;
  }
  return record;
}

// ---------------------------------------------------------------------------
// Tier 1 — the circle's own escrow history
// ---------------------------------------------------------------------------

/**
 * `njangi_circles::FIELD_ESCROW_HISTORY` is `b"escrow_history"`: the field is
 * keyed by the raw `vector<u8>`, not a `0x1::string::String`, so the lookup
 * name is the byte array — `{ type: "vector<u8>", value: [101, 115, …] }` —
 * and a `String`-typed lookup derives a different child id and finds
 * nothing. (circle-record.ts documents the same pitfall from the listing
 * side: the name comes BACK as a byte array too.)
 */
export const ESCROW_HISTORY_FIELD_NAME: { type: string; value: number[] } = {
  type: 'vector<u8>',
  value: Array.from(new TextEncoder().encode('escrow_history')),
};

export type CircleEscrowHistoryRead =
  /** Oldest first, as recorded on chain; never empty. */
  | { kind: 'found'; escrowIds: string[] }
  /** The field does not exist: no round was ever opened through the indexed entries. */
  | { kind: 'absent' }
  /** The read failed. Nothing may be inferred. */
  | { kind: 'unknown' };

/**
 * The circle's on-chain escrow history.
 *
 * Tri-state on purpose. `absent` is a real answer, but a narrower one than
 * it looks: the circle may predate the indexed opens, or its rounds may have
 * been opened through the original entries, so the caller must ask the event
 * scan before concluding "no round". `unknown` is not an answer at all.
 */
export async function readCircleEscrowHistory(
  client: SuiClient,
  circleId: string,
): Promise<CircleEscrowHistoryRead> {
  try {
    const field = await client.getDynamicFieldObject({
      parentId: circleId,
      name: ESCROW_HISTORY_FIELD_NAME,
    });
    if (field.error) {
      const code = (field.error as { code?: string }).code ?? '';
      return code === 'dynamicFieldNotFound' ? { kind: 'absent' } : { kind: 'unknown' };
    }
    const content = field.data?.content;
    if (!content || content.dataType !== 'moveObject') return { kind: 'unknown' };
    const value = (content.fields as { value?: unknown }).value;
    if (!Array.isArray(value)) return { kind: 'unknown' };
    const escrowIds = value.filter(
      (id): id is string => typeof id === 'string' && id.trim() !== '',
    );
    // The contract creates the field holding its first id, so an empty
    // vector cannot occur on chain; read one as "nothing recorded" anyway.
    return escrowIds.length === 0 ? { kind: 'absent' } : { kind: 'found', escrowIds };
  } catch (err) {
    console.warn('[cycle-escrow-discovery] escrow_history read failed', { circleId, err });
    return failedRead({ kind: 'unknown' }, err);
  }
}

// ---------------------------------------------------------------------------
// The error behind a failed read
// ---------------------------------------------------------------------------

// A read that failed is `unknown` (or a null verdict) and nothing more, so
// what callers compare stays as it was. The error that made it fail rides
// along here, so an error thrown because of it keeps the cause: a page can
// wait out a rate limit it can see (circle-reading-limiter.ts, NJA-4877).
const readFailures = new WeakMap<object, unknown>();

function failedRead<T extends object>(read: T, error: unknown): T {
  readFailures.set(read, error);
  return read;
}

/** The error behind a read that failed in this module, when it threw one. */
export function causeOfFailedRead(read: object | null | undefined): unknown {
  return read ? readFailures.get(read) : undefined;
}

// ---------------------------------------------------------------------------
// The open-round marker (Circle Record v1.2)
// ---------------------------------------------------------------------------

/**
 * `njangi_circles::FIELD_OPEN_ROUND` is `b"open_round"`, keyed by the raw
 * `vector<u8>` like `escrow_history`. Read it by name, never by type: its
 * `OpenRound` value type is anchored to the package version that introduced
 * it, not to the original id.
 */
export const OPEN_ROUND_FIELD_NAME: { type: string; value: number[] } = {
  type: 'vector<u8>',
  value: Array.from(new TextEncoder().encode('open_round')),
};

export type CircleOpenRoundRead =
  /**
   * The round the contract holds open: written by every indexed open and
   * cleared once that round pays out and rotates the circle
   * (`advance_circle_after_claim`) or is released (`release_open_round`).
   */
  | { kind: 'found'; cycleNo: number; recipient: string; escrowId: string }
  /** No marker: never written (older circles, un-indexed opens) or cleared. */
  | { kind: 'absent' }
  /** The read failed. Nothing may be inferred. */
  | { kind: 'unknown' };

/** The circle's open-round marker, tri-state like the escrow history. */
export async function readCircleOpenRound(
  client: SuiClient,
  circleId: string,
): Promise<CircleOpenRoundRead> {
  try {
    const field = await client.getDynamicFieldObject({
      parentId: circleId,
      name: OPEN_ROUND_FIELD_NAME,
    });
    if (field.error) {
      const code = (field.error as { code?: string }).code ?? '';
      return code === 'dynamicFieldNotFound' ? { kind: 'absent' } : { kind: 'unknown' };
    }
    const content = field.data?.content;
    if (!content || content.dataType !== 'moveObject') return { kind: 'unknown' };
    const marker = unwrapStruct((content.fields as { value?: unknown }).value);
    const cycleNo = Number(marker?.cycle_no);
    const recipient = marker?.recipient;
    const escrowId = marker?.escrow_id;
    if (!Number.isSafeInteger(cycleNo) || typeof recipient !== 'string' || typeof escrowId !== 'string') {
      return { kind: 'unknown' };
    }
    return { kind: 'found', cycleNo, recipient, escrowId };
  } catch (err) {
    console.warn('[cycle-escrow-discovery] open_round read failed', { circleId, err });
    return failedRead({ kind: 'unknown' }, err);
  }
}

/**
 * Newest wins, except against the marker: a different escrow for the round
 * the marker names (same cycle, same recipient) is a duplicate, and the
 * members' round is the marked one. Throws when that question cannot be
 * answered — an unreadable marker, or a marked escrow that cannot be
 * verified — rather than guessing that the newest entry is the round.
 * The marked escrow is judged against `network`'s packages: the network
 * discovery was asked about, never the ambient one.
 */
async function preferMarkedEscrow(
  client: SuiClient,
  circleId: string,
  newest: CycleEscrowSummary,
  marker: CircleOpenRoundRead,
  network: NetworkType,
): Promise<CycleEscrowSummary> {
  if (marker.kind === 'absent') return newest;
  if (marker.kind === 'unknown') {
    throw new Error(
      `[cycle-escrow-discovery] Could not read the open-round marker of ${circleId}, so whether its newest escrow is the open round is unknown.`,
      { cause: causeOfFailedRead(marker) },
    );
  }
  if (normalizeAddress(marker.escrowId) === normalizeAddress(newest.escrowId)) return newest;
  const sameRound =
    marker.cycleNo === newest.cycleNo &&
    normalizeAddress(marker.recipient) === normalizeAddress(newest.recipient);
  // A marker for another round says nothing about this one.
  if (!sameRound) return newest;

  const verified = await verifyCycleEscrowForCircle(client, marker.escrowId, circleId, network);
  if (verified.verdict === null) {
    throw new Error(
      `[cycle-escrow-discovery] Could not verify the escrow ${marker.escrowId} that the open-round marker of ${circleId} names.`,
      { cause: causeOfFailedRead(verified) },
    );
  }
  if (verified.verdict === false) {
    // Cannot happen by construction: only the package writes the marker,
    // naming an escrow it just minted for this circle.
    console.warn(
      '[cycle-escrow-discovery] open-round marker names an escrow that is not this circle’s; ignoring it',
      { circleId, escrowId: marker.escrowId },
    );
    return newest;
  }
  console.warn(
    '[cycle-escrow-discovery] newest escrow_history entry is a second escrow for the open round; following the open-round marker',
    { circleId, marked: marker.escrowId, newest: newest.escrowId },
  );
  return { ...verified.summary, source: 'open_round' };
}

// ---------------------------------------------------------------------------
// Verification — every candidate passes through here, whichever tier named it
// ---------------------------------------------------------------------------

// Generic over the coin type, so the marker is matched rather than a suffix.
const CYCLE_ESCROW_TYPE_MARKER = '::njangi_cycle_escrow::CycleEscrow<';

/**
 * Whose object a Move type names, for the one question this file asks: is
 * it this app's CycleEscrow? A type counts as ours only when its package is
 * one of this app's (app-packages.ts): anybody can publish a package with a
 * `njangi_cycle_escrow::CycleEscrow` struct, so the package-less marker
 * alone would accept a look-alike.
 *
 *  - 'ours': `<package>::njangi_cycle_escrow::CycleEscrow<T>` from one of
 *    this app's packages on `network` (the current network when omitted).
 *    The marker must follow the package directly, so a wrapper whose type
 *    parameter merely mentions it does not pass.
 *  - 'not-ours': read, decoded, and something else: another struct, or a
 *    CycleEscrow from a package that is not this app's.
 *  - 'unknown': nothing may be inferred: no type, a package that does not
 *    decode as an address, or this app's packages could not be resolved.
 *    Never 'not-ours': an undecodable type is no proof the object is not ours.
 */
type CycleEscrowTypeOwner = 'ours' | 'not-ours' | 'unknown';

function classifyCycleEscrowType(type: unknown, network?: NetworkType): CycleEscrowTypeOwner {
  if (typeof type !== 'string' || type.trim() === '') return 'unknown';
  const packageId = extractPackageIdFromMoveType(type);
  // `0x` and at most 32 bytes of hex; anything else is not an address.
  if (!packageId || packageId.length > 66) return 'unknown';
  if (!type.slice(packageId.length).startsWith(CYCLE_ESCROW_TYPE_MARKER)) return 'not-ours';
  let appPackages: string[];
  try {
    appPackages = appPackageIds(network);
  } catch (err) {
    console.warn('[cycle-escrow-discovery] could not resolve this app’s packages', { network, err });
    return 'unknown';
  }
  // An empty allow-list is a broken config, not a verdict on the object.
  if (!Array.isArray(appPackages) || appPackages.length === 0) return 'unknown';
  const ownPackage = normalizeAddress(packageId);
  return appPackages.some((id) => normalizeAddress(id) === ownPackage) ? 'ours' : 'not-ours';
}

export type CycleEscrowVerification =
  | { verdict: true; summary: Omit<CycleEscrowSummary, 'source'> }
  | { verdict: false }
  | { verdict: null };

/**
 * Reads a candidate and says whether it is this circle's escrow.
 *
 * Tri-state, mirroring `isCustodyWalletForCircle`: `false` must mean "read
 * it, and it is genuinely not this circle's escrow" (nonexistent, deleted,
 * some other object type, or a CycleEscrow whose `circle_id` points
 * elsewhere); `null` means "could not read". Collapsing a failed read to
 * `false` would reject a CORRECT candidate and push discovery down to a
 * weaker tier — or to "no round" — on the strength of a 429.
 *
 * On success the summary is built from the object itself rather than from
 * whatever named the candidate, so both tiers answer in the same shape from
 * the same source of truth.
 *
 * Only this app's CycleEscrow counts (app-packages.ts), judged against the
 * packages of `network`: the network the caller is reading, which every
 * discovery tier passes, and the current one only when it is omitted. A
 * CycleEscrow from any other package is "some other object type", whatever
 * it names as its circle. A Move type whose package does not decode, or
 * this app's packages failing to resolve, is a read that says nothing:
 * null, never false.
 */
export async function verifyCycleEscrowForCircle(
  client: SuiClient,
  escrowId: string,
  circleId: string,
  network?: NetworkType,
): Promise<CycleEscrowVerification> {
  try {
    const obj = await client.getObject({
      id: escrowId,
      options: { showType: true, showContent: true },
    });
    if (obj.error) {
      const code = (obj.error as { code?: string }).code ?? '';
      // A deleted/nonexistent object is a real answer; anything else is
      // an unknown.
      return code === 'deleted' || code === 'notExists' ? { verdict: false } : { verdict: null };
    }
    const type = obj.data?.type ?? '';
    if (!type) return { verdict: null };
    const owner = classifyCycleEscrowType(type, network);
    if (owner === 'unknown') {
      console.warn(
        '[cycle-escrow-discovery] could not tell from its Move type whether the candidate is this app’s CycleEscrow',
        { escrowId, type, network },
      );
      return { verdict: null };
    }
    // Read and decoded: some other struct, or a look-alike from another package.
    if (owner === 'not-ours') return { verdict: false };

    const content = obj.data?.content;
    if (!content || content.dataType !== 'moveObject') return { verdict: null };
    const fields = content.fields as Record<string, unknown>;
    const circleIdField = fields.circle_id;
    if (
      typeof circleIdField !== 'string' ||
      normalizeAddress(circleIdField) !== normalizeAddress(circleId)
    ) {
      return { verdict: false };
    }

    // Every CycleEscrow carries its frozen snapshot; a read without one is
    // not a readable escrow and must not pass as one.
    const snapshot = unwrapStruct(fields.snapshot);
    if (!snapshot) return { verdict: null };

    return {
      verdict: true,
      summary: {
        escrowId: obj.data?.objectId ?? escrowId,
        circleId: circleIdField,
        cycleNo: Number(snapshot.cycle_no ?? 0),
        recipient: String(snapshot.recipient ?? ''),
        contributionAmount: String(snapshot.contribution_amount ?? '0'),
        requiredContributors: Number(snapshot.required_contributors ?? 0),
        assetType: bytesToCanonicalType(decodeBytes(snapshot.asset_type)),
        openedAtMs: Number(snapshot.opened_at_ms ?? 0),
      },
    };
  } catch (err) {
    console.warn('[cycle-escrow-discovery] escrow verification read failed', { escrowId, err });
    return failedRead({ verdict: null }, err);
  }
}

/**
 * True only for a real CycleEscrow whose circle_id points at `circleId`;
 * null when it could not be read. The boolean view of
 * `verifyCycleEscrowForCircle`, for callers that hold an id and want a
 * verdict rather than a summary.
 * `network` is as for `verifyCycleEscrowForCircle`.
 */
export async function isCycleEscrowForCircle(
  client: SuiClient,
  escrowId: string,
  circleId: string,
  network?: NetworkType,
): Promise<boolean | null> {
  return (await verifyCycleEscrowForCircle(client, escrowId, circleId, network)).verdict;
}

// ---------------------------------------------------------------------------
// Tier 2 — the event scan
// ---------------------------------------------------------------------------

/**
 * Scans recent `CycleEscrowOpened` events for the circle, newest first, and
 * returns the first candidate that verifies. Null means the scan completed
 * and nothing matched — which is only "no round" if the caller has ruled
 * out the durable tier. A scan that fails on every endpoint throws, and so
 * does a candidate that cannot be verified.
 */
async function findCycleEscrowFromEvents(
  network: NetworkType,
  circleId: string,
  client: SuiClient,
  opts: { cycleNo?: number; limit?: number },
): Promise<CycleEscrowSummary | null> {
  const packageId = eventTypePackageIdFor(network);
  const limit = opts.limit ?? 50;
  let events: PaginatedEvents;
  try {
    // Event history must go through the failover chain, NOT the caller's
    // client. The providers are not interchangeable: publicnode and suiscan
    // serve object reads but refuse event history, and they are deliberately
    // tried FIRST so ordinary reads do not burn blockvision's rationed budget
    // (see RATE_LIMITED_RPC_HOSTS). So a client pinned to the configured
    // primary — which is what every caller passes — sends the one query that
    // requires event history to the one endpoint that cannot serve it, and
    // fails 100% of the time rather than intermittently.
    events = await withSuiRpcFailover(network, 'findCurrentCycleEscrow', (failoverClient) =>
      failoverClient.queryEvents({
        query: { MoveEventType: `${packageId}::njangi_cycle_escrow::CycleEscrowOpened` },
        limit,
        order: 'descending',
      }),
    );
  } catch (err) {
    // Rethrow rather than reporting a failed read as "no escrow".
    //
    // Swallowing this returned null, which is indistinguishable from a circle
    // whose round genuinely has not been opened — so a rate-limited query
    // rendered "This round hasn't been opened yet" on a circle whose round WAS
    // open, telling members to go chase an admin who had already done it.
    //
    // Every caller already handles a throw (the panel surfaces a retry; the
    // alert and attestation sweeps skip the circle), which is the behaviour
    // they each wanted anyway.
    console.warn('[cycle-escrow-discovery] Failed to query CycleEscrowOpened', err);
    throw err;
  }

  for (const event of events.data) {
    const parsed = (event.parsedJson ?? {}) as Record<string, unknown>;
    if (!matchesCircle(parsed.circle_id, circleId)) continue;
    if (typeof opts.cycleNo === 'number' && Number(parsed.cycle_no) !== opts.cycleNo) continue;
    const escrowId = typeof parsed.escrow_id === 'string' ? parsed.escrow_id : '';
    if (!escrowId) continue;

    const verified = await verifyCycleEscrowForCircle(client, escrowId, circleId, network);
    if (verified.verdict === null) {
      throw new Error(
        `[cycle-escrow-discovery] Found a CycleEscrowOpened event for ${circleId} but could not read escrow ${escrowId} to verify it.`,
      );
    }
    if (verified.verdict === false) {
      console.warn(
        '[cycle-escrow-discovery] CycleEscrowOpened named an object that is not this circle’s escrow; skipping',
        { circleId, escrowId },
      );
      continue;
    }
    return { ...verified.summary, source: 'events' };
  }
  return null;
}

// ---------------------------------------------------------------------------
// The resolver
// ---------------------------------------------------------------------------

/**
 * Has the circle ever started, from its object's fields as read?
 * `activate_circle` sets `current_cycle` to 1 (or, for a migrated circle,
 * past it) and nothing resets it, so a circle that is not active with
 * `current_cycle` 0 has never started. `unknown` when either field is
 * missing or malformed: never a guess either way.
 */
export function circleStartedFromFields(
  fields: Record<string, unknown> | null | undefined,
): 'never-started' | 'started' | 'unknown' {
  const rawCycle = fields?.current_cycle;
  const cycle =
    typeof rawCycle === 'string' && /^\d+$/.test(rawCycle)
      ? BigInt(rawCycle)
      : typeof rawCycle === 'number' && Number.isSafeInteger(rawCycle) && rawCycle >= 0
        ? BigInt(rawCycle)
        : null;
  const active = fields?.is_active;
  if (cycle === null || typeof active !== 'boolean') return 'unknown';
  return !active && cycle === 0n ? 'never-started' : 'started';
}

/**
 * Has the circle ever started? (circleStartedFromFields.) `unknown` when the
 * circle could not be read: never a guess either way.
 */
export async function readCircleStarted(
  client: Pick<SuiClient, 'getObject'>,
  circleId: string,
): Promise<'never-started' | 'started' | 'unknown'> {
  try {
    const response = await client.getObject({ id: circleId, options: { showContent: true } });
    const content = response.data?.content;
    const fields = content && content.dataType === 'moveObject'
      ? (content.fields as Record<string, unknown>)
      : null;
    return circleStartedFromFields(fields);
  } catch {
    return 'unknown';
  }
}

/**
 * The current round's escrow for a circle, or null when the circle has
 * genuinely not had a round opened. Optionally filters by cycle number; pass
 * `undefined` to pick the latest regardless.
 *
 * Throws when the answer is UNKNOWN — every tier failed, or the durable tier
 * failed and the lossy one found nothing in its window — rather than
 * returning null. Every caller already handles a throw (the panel surfaces
 * a retry; the alert and attestation sweeps skip the circle), and each of
 * them renders null as a confident statement about the round that a failed
 * read cannot back.
 *
 * Object reads share the pooled failover client (or the caller's, which is
 * the same thing for every page); the event scan picks its own endpoint —
 * see `findCycleEscrowFromEvents` for why the two must differ.
 */
export async function findCurrentCycleEscrow(
  network: NetworkType,
  circleId: string,
  opts?: { cycleNo?: number; limit?: number; client?: SuiClient },
): Promise<CycleEscrowSummary | null> {
  const client =
    opts?.client ??
    getPooledSuiClient({ network, rpcUrl: getNetworkConfig(network).rpcUrl });
  const wantedCycle = typeof opts?.cycleNo === 'number' ? opts.cycleNo : undefined;

  // Tier 1: the circle's own record of its escrows.
  const history = await readCircleEscrowHistory(client, circleId);
  let historyUnknown = history.kind === 'unknown';
  // Why the history could not answer, when a read failed.
  let historyFailure: unknown = causeOfFailedRead(history);
  if (history.kind === 'found') {
    // Only the current round has a marker to consult; read it alongside
    // the newest entry's verification.
    const markerRead = wantedCycle === undefined ? readCircleOpenRound(client, circleId) : null;
    // Newest last on chain, and newest wins — see the tie-break in the
    // header: an older unfinalized entry is an orphan, not the round.
    // Without a cycle filter only the last id can be the current round, so
    // only it is read; with one, walk back to the newest escrow of that
    // cycle (a cycle number spans a whole rotation lap, so several escrows
    // share it).
    const newestFirst = [...history.escrowIds].reverse();
    const candidates = wantedCycle === undefined ? newestFirst.slice(0, 1) : newestFirst;
    for (const escrowId of candidates) {
      const verified = await verifyCycleEscrowForCircle(client, escrowId, circleId, network);
      if (verified.verdict === null) {
        historyUnknown = true;
        historyFailure = causeOfFailedRead(verified);
        break;
      }
      if (verified.verdict === false) {
        // Cannot happen by construction — `record_escrow_opened` is
        // package-internal and only ever appends an id the package just
        // minted for THIS circle — so a failing entry earns a loud line,
        // and is skipped rather than trusted.
        console.warn(
          '[cycle-escrow-discovery] escrow_history entry did not verify as this circle’s escrow; skipping',
          { circleId, escrowId },
        );
        continue;
      }
      if (wantedCycle !== undefined && verified.summary.cycleNo !== wantedCycle) continue;
      const newest: CycleEscrowSummary = { ...verified.summary, source: 'escrow_history' };
      return markerRead
        ? preferMarkedEscrow(client, circleId, newest, await markerRead, network)
        : newest;
    }
  }
  if (historyUnknown) {
    console.warn(
      '[cycle-escrow-discovery] escrow_history unreadable; falling back to CycleEscrowOpened events',
      { circleId },
    );
  }

  // A circle with no escrow history that has never started has opened no
  // round, so there is nothing for the event scan to find. Skipping it keeps
  // a brand-new circle from showing "couldn't reach the network" whenever the
  // one endpoint that serves event queries rate-limits. A started circle
  // without the history (rounds that predate it) still gets the scan, and so
  // does a circle whose lifecycle could not be read.
  if (history.kind === 'absent' && (await readCircleStarted(client, circleId)) === 'never-started') {
    return null;
  }

  // Tier 2: the event scan, for circles the history cannot answer for.
  const fromEvents = await findCycleEscrowFromEvents(network, circleId, client, {
    cycleNo: wantedCycle,
    limit: opts?.limit,
  });
  if (fromEvents) return fromEvents;

  if (historyUnknown) {
    // The durable source could not be read and the lossy one found nothing
    // in its window. That is not "no round"; say so.
    throw new Error(
      `[cycle-escrow-discovery] Could not determine the current round for ${circleId}: escrow_history was unreadable and no CycleEscrowOpened event was found in the scan window.`,
      { cause: historyFailure },
    );
  }
  return null;
}

/**
 * The value of a `Balance<T>` field. JSON-RPC renders one as a plain string
 * of base units (testnet, 2026-10-02: `"balance": "0"`), not the
 * `{ fields: { value } }` of an ordinary struct, which this used to expect —
 * so every pot read as '0'. Both forms are accepted; anything else is '0'.
 */
function readBalanceValue(raw: unknown): string {
  if (typeof raw === 'string' && /^\d+$/.test(raw)) return raw;
  if (typeof raw === 'number' && Number.isSafeInteger(raw) && raw >= 0) return String(raw);
  const value = unwrapStruct(raw)?.value;
  if (typeof value === 'string' && /^\d+$/.test(value)) return value;
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return String(value);
  return '0';
}

/**
 * The round's pot in base units: the escrow balance, or — when that reads
 * as zero — the snapshot share times the recorded contributors. The two
 * agree by construction (every contribution is exactly the snapshot amount,
 * and the balance only leaves through a claim or a refund, neither of which
 * applies to a round that is still waiting to be collected), so the product
 * is the pot whenever the balance field could not be read.
 */
export function potBaseUnits(
  state: Pick<CycleEscrowLiveState, 'totalContributed' | 'contributionAmount' | 'contributorsSoFar'>,
): string {
  try {
    if (BigInt(state.totalContributed) > 0n) return state.totalContributed;
    return (BigInt(state.contributionAmount) * BigInt(state.contributorsSoFar)).toString();
  } catch {
    return '0';
  }
}

/**
 * Fetches the current on-chain state of a CycleEscrow for UI progress
 * displays ("4 of 7 members have paid in", "finalized / claimed").
 *
 * Only this app's CycleEscrow on `network` counts (app-packages.ts): null
 * when the object was read and is something else, a look-alike CycleEscrow
 * from another package included. A read whose Move type is missing or does
 * not decode, or whose package cannot be checked, is unknown and throws, as
 * a failed getObject does: never null, never a state.
 */
export async function readCycleEscrowState(
  escrowId: string,
  network: NetworkType,
  client?: SuiClient,
): Promise<CycleEscrowLiveState | null> {
  const rpcClient =
    client ??
    getPooledSuiClient({
      network,
      rpcUrl: getNetworkConfig(network).rpcUrl,
    });
  const obj = await rpcClient.getObject({
    id: escrowId,
    options: { showContent: true },
  });
  if (!obj.data?.content || obj.data.content.dataType !== 'moveObject') {
    return null;
  }
  // The content's own type names the struct whose fields are read below;
  // showContent serves it on every moveObject.
  const contentMoveType = (obj.data.content as { type?: unknown }).type;
  const escrowTypeOwner = classifyCycleEscrowType(
    typeof contentMoveType === 'string' && contentMoveType.trim() !== '' ? contentMoveType : obj.data.type,
    network,
  );
  if (escrowTypeOwner === 'unknown') {
    throw new Error(
      `[cycle-escrow-discovery] Could not tell from its Move type whether ${escrowId} is this app’s CycleEscrow on ${network}.`,
    );
  }
  // Read and decoded: some other struct, or a look-alike from another package.
  if (escrowTypeOwner === 'not-ours') return null;
  const fields =
    (obj.data.content as { fields: Record<string, unknown> }).fields;

  const snapshotWrapper = (fields.snapshot as { fields?: Record<string, unknown> } | undefined)
    ?.fields;
  const snapshot = snapshotWrapper ?? (fields.snapshot as Record<string, unknown> | undefined);
  if (!snapshot) return null;

  const membersRaw = snapshot.members;
  const members = Array.isArray(membersRaw) ? membersRaw.map((m) => String(m)) : [];
  const assetBytes = decodeBytes(snapshot.asset_type);

  const contributedTable = fields.contributed as Record<string, unknown> | undefined;
  // `Table<address, bool>` surfaces size via `fields.size` in RPC output;
  // fall back to the separate contributors_count field we track on chain.
  const tableSize = contributedTable && typeof contributedTable === 'object'
    ? Number((contributedTable as { fields?: { size?: unknown } }).fields?.size ?? 0)
    : 0;
  const contributorsCount = Number(fields.contributors_count ?? tableSize ?? 0);

  const totalContributed = readBalanceValue(fields.balance);

  const contributedMembers: string[] = [];
  // The full contributor list is only retrievable via dynamic field pagination
  // which is expensive; the webhook / UI can reconstruct it from
  // ContributionRecorded events if needed. Leave empty here.

  // The recipient sits out the round they collect, so the on-chain
  // finalize gate uses `required_contributors = members - 1` (the v3 fix).
  // Read it straight from the frozen snapshot rather than re-deriving from
  // members.length, which over-counted by one and showed "0/3" instead of
  // "0/2" in the UI.
  const requiredContributors = Number(
    snapshot.required_contributors ?? Math.max(0, members.length - 1),
  );

  return {
    escrowId,
    cycleNo: Number(snapshot.cycle_no ?? 0),
    recipient: String(snapshot.recipient ?? ''),
    contributionAmount: String(snapshot.contribution_amount ?? '0'),
    requiredContributors,
    contributorsSoFar: contributorsCount,
    totalContributed,
    assetType: bytesToCanonicalType(assetBytes),
    finalized: Boolean(fields.finalized),
    claimed: Boolean(fields.claimed),
    refunded: Boolean(fields.refunded),
    claimExpiresAtMs: Number(fields.claim_expires_at_ms ?? 0) || 0,
    dueAtMs: Number(snapshot.due_at_ms ?? 0) || 0,
    contributedMembers,
    members,
    requiresAttestation: Boolean(fields.requires_attestation),
  };
}

/** Pages of the `contributed` table read before the listing is declared unreadable. */
const MAX_CONTRIBUTED_TABLE_PAGES = 20;

type ContributedTableRead =
  | { kind: 'found'; contributors: string[] }
  | { kind: 'unknown' };

/**
 * Tier 1 for `listContributors`: the escrow's own `contributed` table.
 *
 * `contribute` adds `true` under the sender and the refund paths remove
 * entries as they pay out (njangi_cycle_escrow.move), so the table's key
 * set IS the current contributor set and its `size` is authoritative. The
 * table's entries are dynamic fields keyed by address, listed by an
 * object-level call every endpoint serves.
 *
 * The listing is accepted only when it accounts for every entry the table
 * reports. A short page is not "fewer contributors" — it is an unreadable
 * table, and reads as unknown.
 */
async function readContributedTable(
  client: SuiClient,
  escrowId: string,
): Promise<ContributedTableRead> {
  try {
    const obj = await client.getObject({ id: escrowId, options: { showContent: true } });
    const content = obj.data?.content;
    if (!content || content.dataType !== 'moveObject') return { kind: 'unknown' };
    const fields = content.fields as Record<string, unknown>;
    const table = unwrapStruct(fields.contributed);
    const idRaw = table?.id;
    const tableId = typeof idRaw === 'string' ? idRaw : unwrapStruct(idRaw)?.id;
    const size = Number(table?.size);
    if (typeof tableId !== 'string' || !Number.isInteger(size) || size < 0) {
      return { kind: 'unknown' };
    }
    if (size === 0) return { kind: 'found', contributors: [] };

    const contributors: string[] = [];
    let cursor: string | null | undefined;
    for (let page = 0; page < MAX_CONTRIBUTED_TABLE_PAGES; page += 1) {
      const res = await client.getDynamicFields({ parentId: tableId, cursor: cursor ?? undefined });
      for (const entry of res.data) {
        const name = entry.name as { type?: string; value?: unknown } | undefined;
        if (name?.type === 'address' && typeof name.value === 'string') {
          contributors.push(name.value);
        }
      }
      if (!res.hasNextPage || !res.nextCursor) break;
      cursor = res.nextCursor;
    }

    if (contributors.length !== size) {
      console.warn(
        '[cycle-escrow-discovery] contributed table listing did not match its size; treating as unreadable',
        { escrowId, size, listed: contributors.length },
      );
      return { kind: 'unknown' };
    }
    return { kind: 'found', contributors };
  } catch (err) {
    console.warn('[cycle-escrow-discovery] contributed table read failed', { escrowId, err });
    return { kind: 'unknown' };
  }
}

/**
 * Members who have paid into an escrow, so the UI can render a per-member
 * "paid / not paid" progress grid and decide whether to offer "Pay your
 * share".
 *
 * Primary: the escrow's `contributed` table (`readContributedTable`), a
 * plain object read. Fallback: `ContributionRecorded` events, which only
 * some endpoints serve — the same routing rule as `findCurrentCycleEscrow`.
 *
 * Throws when the answer is unknown. Returning [] for a failed read told
 * members who HAD paid that their share was still due (NjangiRoundAlerts);
 * every caller already has a per-circle catch that skips the circle rather
 * than asserting a falsehood about it.
 */
export async function listContributors(
  escrowId: string,
  network: NetworkType,
  client?: SuiClient,
): Promise<string[]> {
  const rpcClient =
    client ??
    getPooledSuiClient({
      network,
      rpcUrl: getNetworkConfig(network).rpcUrl,
    });

  const table = await readContributedTable(rpcClient, escrowId);
  if (table.kind === 'found') return table.contributors;
  console.warn(
    '[cycle-escrow-discovery] contributed table unreadable; falling back to ContributionRecorded events',
    { escrowId },
  );

  const packageId = eventTypePackageIdFor(network);
  let events: PaginatedEvents;
  try {
    events = await withSuiRpcFailover(network, 'listContributors', (failoverClient) =>
      failoverClient.queryEvents({
        query: {
          MoveEventType: `${packageId}::njangi_cycle_escrow::ContributionRecorded`,
        },
        limit: 200,
        order: 'descending',
      }),
    );
  } catch (err) {
    console.warn('[cycle-escrow-discovery] Failed to list contributors', err);
    throw err;
  }

  const contributors: string[] = [];
  for (const event of events.data) {
    const parsed = (event.parsedJson ?? {}) as Record<string, unknown>;
    if (!matchesCircle(parsed.escrow_id, escrowId)) continue;
    const who = parsed.contributor;
    if (typeof who === 'string' && !contributors.includes(who)) {
      contributors.push(who);
    }
  }
  if (contributors.length === 0) {
    // The table could not be read and the scan window holds nothing for
    // this escrow. That is not "nobody has paid"; say so.
    throw new Error(
      `[cycle-escrow-discovery] Could not determine who has paid into ${escrowId}: the contributed table was unreadable and no ContributionRecorded event was found in the scan window.`,
    );
  }
  return contributors;
}

/**
 * Whether the circle is active on chain, as a tri-state:
 *   true  — `is_active` is set;
 *   false — the circle has never been activated (or was deactivated), so no
 *           round can be live and nothing is due from anyone;
 *   null  — the object could not be read or is not a Circle. NOT "inactive":
 *           a caller must keep looking rather than conclude nothing is due.
 *
 * One `getObject` on any RPC. Used by the dashboard's round scanner to skip
 * the escrow discovery (whose event tier only blockvision serves, and
 * rate-limits) for dormant circles — a member's old, never-activated circle
 * was making the whole "this round's pot" card report an unreadable circle
 * on every dashboard load.
 */
export async function readCircleIsActive(
  circleId: string,
  network: NetworkType,
  client?: SuiClient,
): Promise<boolean | null> {
  const rpcClient =
    client ??
    getPooledSuiClient({
      network,
      rpcUrl: getNetworkConfig(network).rpcUrl,
    });
  try {
    const obj = await rpcClient.getObject({ id: circleId, options: { showContent: true } });
    if (!obj.data?.content || obj.data.content.dataType !== 'moveObject') return null;
    const fields = (obj.data.content as { fields: Record<string, unknown> }).fields;
    if (typeof fields.is_active !== 'boolean') return null;
    return fields.is_active;
  } catch (err) {
    console.warn('[cycle-escrow-discovery] could not read is_active for', circleId, err);
    return null;
  }
}

/**
 * Reads where a circle's rotation pointer stands. Needed to tell a settled
 * round that the circle has moved on (so the admin can open the next one)
 * from one whose rotation stalled (so the recovery advance is the right
 * call) — a settled escrow alone cannot distinguish them, which is why the
 * UI was stuck on round 1. See `resolveNextRoundAction` for the decision.
 *
 * Mirrors `njangi_circles::get_next_payout_recipient`: the pointer is
 * `rotation_order[current_position]`, and a past-the-end index or the 0x0
 * placeholder both mean "no valid recipient".
 *
 * Throws on RPC failure rather than returning null. Null means "read the
 * circle, and it is not a Move object" — a genuine fact. Collapsing the two
 * would let an outage present as a rotation state and put a control in
 * front of the admin that double-pays a member.
 */
export async function readCircleRotationPointer(
  circleId: string,
  network: NetworkType,
  client?: SuiClient,
): Promise<CircleRotationPointer | null> {
  const rpcClient =
    client ??
    getPooledSuiClient({
      network,
      rpcUrl: getNetworkConfig(network).rpcUrl,
    });
  const obj = await rpcClient.getObject({ id: circleId, options: { showContent: true } });
  if (!obj.data?.content || obj.data.content.dataType !== 'moveObject') return null;
  const fields = (obj.data.content as { fields: Record<string, unknown> }).fields;

  const currentCycle = Number(fields.current_cycle ?? 0);
  const currentPosition = Number(fields.current_position ?? 0);
  const rotationRaw = fields.rotation_order;
  const rotationOrder = Array.isArray(rotationRaw) ? rotationRaw.map((a) => String(a)) : [];

  const at =
    Number.isInteger(currentPosition) && currentPosition >= 0
      ? rotationOrder[currentPosition]
      : undefined;
  const nextRecipient =
    typeof at === 'string' && at.trim() !== '' && !/^0x0+$/.test(at.trim()) ? at : null;

  return {
    currentCycle,
    currentPosition,
    nextRecipient,
    pausedAfterCycle: Boolean(fields.paused_after_cycle),
  };
}
