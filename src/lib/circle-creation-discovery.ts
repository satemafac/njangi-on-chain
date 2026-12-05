import type { NetworkType } from '@/services/network-config';
import { isResolvedSuiObjectId } from '@/lib/sui-object-id';
import { getPackageLookupIds } from './package-lineage';
import { attachedV2ReadSource } from './v2-read-source';

// Lazy: @mysten/sui 2.x loads on the first read that needs it.
const loadV2 = () => import('./v2-sui-client');

/**
 * Resolving the circle a creation transaction just made.
 *
 * The invite step used to find it by scanning up to 100 `CircleCreated`
 * events and taking the most recent one whose admin matched. That has two
 * problems, and production hit both on 2026-08-20: event history is served by
 * only some RPC endpoints and is the first thing rate-limited (the organiser
 * gets no invite link at all), and "most recent by this admin" is a guess —
 * create two circles in quick succession and it can name the wrong one.
 *
 * The signing call already returns the digest. That transaction's object
 * changes name the circle exactly, in one request, with no event history and
 * no heuristic.
 */

/** Type identity keeps the ORIGINAL package id across upgrades, so match the suffix. */
const CIRCLE_TYPE_SUFFIX = '::njangi_circles::Circle';

interface ObjectChangeLike {
  type?: string;
  objectType?: string;
  objectId?: string;
}

/**
 * Picks the created Circle out of a transaction's object changes.
 *
 * Returns null rather than a best guess when the transaction created no
 * circle, or somehow created more than one — a wrong id here would be spent
 * on an invite link, or worse reach a transaction builder.
 */
export function extractCreatedCircleId(
  objectChanges: readonly (ObjectChangeLike | null | undefined)[] | null | undefined,
): string | null {
  if (!objectChanges) return null;

  const created = objectChanges.filter((change) => {
    if (!change || change.type !== 'created') return false;
    const objectType = typeof change.objectType === 'string' ? change.objectType : '';
    // Exact suffix, so `CircleMembership` and friends never match.
    return objectType.endsWith(CIRCLE_TYPE_SUFFIX);
  });

  if (created.length !== 1) return null;

  const objectId = created[0]?.objectId;
  // Never hand an unresolved or zeroed id onward.
  return isResolvedSuiObjectId(objectId) ? objectId : null;
}

type CreationTxClient = {
  getTransactionBlock: (args: {
    digest: string;
    options?: { showObjectChanges?: boolean };
  }) => Promise<{ objectChanges?: readonly (ObjectChangeLike | null)[] | null }>;
};

/**
 * The circle transaction `digest` created, from its object changes; null when
 * it created none (or more than one). When `client` carries a 2.x read source
 * (the pooled client does), the transaction is read off JSON-RPC (gRPC, then
 * GraphQL): Sui retired JSON-RPC, so `getTransactionBlock` fails there and the
 * organiser got no invite link. A client without a source is asked through
 * `getTransactionBlock`, as before. A failed read throws.
 */
export async function resolveCreatedCircleId(
  client: CreationTxClient,
  digest: string | null | undefined,
): Promise<string | null> {
  if (typeof digest !== 'string' || digest.trim().length === 0) return null;

  const source = attachedV2ReadSource(client);
  if (source) {
    return extractCreatedCircleId(await (await loadV2()).v2CreatedObjects(source.network, digest.trim()));
  }

  const tx = await client.getTransactionBlock({
    digest: digest.trim(),
    options: { showObjectChanges: true },
  });

  return extractCreatedCircleId(tx.objectChanges);
}

/**
 * The packages to ask for `njangi_circles::CircleCreated` events on `network`:
 * this app's current lineage (getPackageLookupIds), not only the latest
 * published id. An event's Move type keeps the id of the package version that
 * defined it, so on testnet `CircleCreated` is listed under the lineage's
 * original id: 15 events there, none under the latest (v11) id that the
 * create page's fallback used to ask.
 */
export function circleCreatedEventPackageIds(network: NetworkType, currentPackageId: string): string[] {
  return getPackageLookupIds({ network, packageId: null, currentPackageId });
}

/**
 * The circle id of the newest `CircleCreated` event in `events` whose admin
 * is `admin`; null when none is. Newest by the event's timestamp, so events
 * merged from several packages are compared as one list.
 *
 * Not for naming the circle a creation just made: until that circle's event
 * is indexed, the newest one is the admin's PREVIOUS circle (production,
 * 2026-12-05). The create page uses resolveNewCircleId.
 */
export function newestCircleCreatedBy(
  events: ReadonlyArray<Record<string, unknown>>,
  admin: string,
): string | null {
  const wanted = admin.trim().toLowerCase();
  const timeOf = (event: Record<string, unknown>) => {
    const ms = Number(event.timestampMs);
    return Number.isFinite(ms) ? ms : -Infinity;
  };
  const newestFirst = [...events].sort((a, b) => timeOf(b) - timeOf(a));
  for (const event of newestFirst) {
    const parsed = (event.parsedJson ?? {}) as { admin?: unknown; circle_id?: unknown };
    if (typeof parsed.admin !== 'string' || parsed.admin.trim().toLowerCase() !== wanted) continue;
    if (typeof parsed.circle_id === 'string' && isResolvedSuiObjectId(parsed.circle_id)) return parsed.circle_id;
  }
  return null;
}

/**
 * How long the invite step keeps reading the creation transaction itself
 * before it looks at the events: about 30 s. Right after execution a fullnode
 * may not serve the transaction yet, and GraphQL indexes it a few seconds
 * later; a failed read then is not an answer.
 */
export const CREATED_CIRCLE_RETRY_DELAYS_MS: readonly number[] = [1_000, 2_000, 3_000, 4_000, 5_000, 5_000, 5_000, 5_000];

/** How far this device's clock may run ahead of the chain's when matching a creation by its submit time. */
export const CREATION_CLOCK_SKEW_MS = 60_000;

/** What the create page knows about the creation it just submitted. */
export interface NewCircleHints {
  /** The creation transaction's digest, when the signing call returned it. */
  digest: string | null;
  /** The organiser's address: the circle's admin. */
  admin: string;
  /** The name the circle was created with, as sent on chain. */
  name?: string | null;
  /** When the creation was submitted, by this device's clock (ms). */
  submittedAtMs?: number | null;
}

/**
 * The circle id from the `CircleCreated` event in `events` that THIS creation
 * emitted, or null when none is certainly it.
 *
 * - With the creation's digest: only the event that transaction emitted (its
 *   `id.txDigest`), with this admin. Never "the newest by this admin": until
 *   the new circle's event is indexed, that is the admin's previous circle.
 * - Without a digest: only an event by this admin with exactly this name and
 *   a timestamp no earlier than the submit time (less CREATION_CLOCK_SKEW_MS),
 *   and only when exactly one matches.
 * - Otherwise null.
 */
export function createdCircleFromEvents(
  events: ReadonlyArray<Record<string, unknown>>,
  hints: NewCircleHints,
): string | null {
  const admin = hints.admin.trim().toLowerCase();
  const circleOf = (event: Record<string, unknown>): string | null => {
    const parsed = (event.parsedJson ?? {}) as { admin?: unknown; circle_id?: unknown };
    if (typeof parsed.admin !== 'string' || parsed.admin.trim().toLowerCase() !== admin) return null;
    return typeof parsed.circle_id === 'string' && isResolvedSuiObjectId(parsed.circle_id) ? parsed.circle_id : null;
  };
  const single = (ids: Array<string | null>): string | null => {
    const distinct = Array.from(new Set(ids.filter((id): id is string => id !== null)));
    return distinct.length === 1 ? distinct[0] : null;
  };

  const digest = hints.digest?.trim();
  if (digest) {
    return single(
      events
        .filter((event) => (event.id as { txDigest?: unknown } | undefined)?.txDigest === digest)
        .map(circleOf),
    );
  }

  const name = hints.name;
  const submittedAtMs = hints.submittedAtMs;
  if (typeof name !== 'string' || name === '' || typeof submittedAtMs !== 'number' || !Number.isFinite(submittedAtMs)) {
    return null;
  }
  return single(
    events
      .filter((event) => {
        const at = Number(event.timestampMs);
        const parsedName = (event.parsedJson as { name?: unknown } | undefined)?.name;
        return Number.isFinite(at) && at >= submittedAtMs - CREATION_CLOCK_SKEW_MS && parsedName === name;
      })
      .map(circleOf),
  );
}

const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * The circle a creation just made, for its invite link; null when it cannot
 * be named for certain (the page then says it couldn't fetch the link yet,
 * with Try again). Never another circle.
 *
 * 1. With a digest: the creation transaction itself (resolveCreatedCircleId),
 *    retried for about 30 s (CREATED_CIRCLE_RETRY_DELAYS_MS) while the read
 *    fails. A transaction read that names no single circle is final.
 * 2. Then the events (`listCircleCreatedEvents`), matched to THIS creation
 *    only (createdCircleFromEvents).
 *
 * Throws when the events cannot be listed either.
 */
export async function resolveNewCircleId(args: {
  client: CreationTxClient;
  hints: NewCircleHints;
  listCircleCreatedEvents: () => Promise<ReadonlyArray<Record<string, unknown>>>;
  retryDelaysMs?: readonly number[];
  sleep?: (ms: number) => Promise<void>;
}): Promise<string | null> {
  const { client, hints, listCircleCreatedEvents } = args;
  const delays = args.retryDelaysMs ?? CREATED_CIRCLE_RETRY_DELAYS_MS;
  const sleep = args.sleep ?? realSleep;

  const digest = hints.digest?.trim();
  if (digest) {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await resolveCreatedCircleId(client, digest);
      } catch (error) {
        if (attempt >= delays.length) {
          console.warn('[circle-creation] the creation transaction could not be read; matching its event instead', error);
          break;
        }
        await sleep(delays[attempt]);
      }
    }
  }

  return createdCircleFromEvents(await listCircleCreatedEvents(), hints);
}
