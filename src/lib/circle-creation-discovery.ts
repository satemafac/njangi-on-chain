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
