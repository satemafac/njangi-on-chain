// goal-pool-discovery.ts — Auto-discover GoalPool objects + read their live
// state without copy/pasting object ids. Event-anchored + object-read (no DB
// mirror), mirroring cycle-escrow-discovery.ts.

import type { SuiClient } from '@mysten/sui/client';
import type { NetworkType } from '../services/whatsapp-registry-service';
import { getNetworkConfig, getPackageIdForNetwork } from '../services/network-config';
import { getPublishedPackageMetadata } from './circle-chain';
import { getPooledSuiClient } from '../services/sui-rpc-failover';

export const GOAL_KIND_AMOUNT = 0;
export const GOAL_KIND_DATE = 1;
export const GOAL_KIND_AMOUNT_BY_DATE = 2;

export interface GoalPoolSummary {
  poolId: string;
  name: string;
  admin: string;
  beneficiary: string;
  goalKind: number;
  targetAmount: string;
  targetDateMs: string;
  deadlineMs: string;
  assetType: string;
  requiresAttestation: boolean;
  openedAtMs: number;
}

/** What a goal is to one member. They can be several of these at once. */
export type GoalRole = 'organizer' | 'receiver' | 'contributor';

export interface MemberGoalPool extends GoalPoolSummary {
  roles: GoalRole[];
}

export interface GoalPoolState {
  poolId: string;
  name: string;
  admin: string;
  beneficiary: string;
  goalKind: number;
  targetAmount: string;
  targetDateMs: string;
  deadlineMs: string;
  /** Canonical Move type of T, e.g. `0x2::sui::SUI` — use as the tx typeArgument. */
  coinType: string;
  totalRaised: string;
  balance: string;
  contributorCount: number;
  released: boolean;
  cancelled: boolean;
  requiresAttestation: boolean;
  compliancyConfigId: string | null;
  contributionsTableId: string | null;
  createdAtMs: string;
}

function packageIdFor(network: NetworkType): string {
  const fromConfig = getPackageIdForNetwork(network);
  if (fromConfig && fromConfig.trim() !== '') return fromConfig;
  const envKey =
    network === 'mainnet'
      ? 'NEXT_PUBLIC_MAINNET_PACKAGE_ID'
      : 'NEXT_PUBLIC_TESTNET_PACKAGE_ID';
  const id = process.env[envKey];
  if (!id) throw new Error(`Missing ${envKey}; cannot discover GoalPool. Restart the dev server.`);
  return id;
}

// A Move type's identity (used in MoveEventType filters) is anchored to the
// package id of the version that FIRST INTRODUCED its module — and that id is
// immutable forever after. The njangi_goal_pool module did NOT exist in the
// original testnet package (0x89cddf v1); it was added in the v2 upgrade, so
// GoalPool event types are `0x5065df...::njangi_goal_pool::*`. Querying with the
// lineage original id returns zero rows (the classic "added-in-upgrade module"
// trap). Pin the module's introduction id per network.
const GOAL_POOL_TYPE_ORIGIN: Partial<Record<NetworkType, string>> = {
  testnet: '0x5065df51281b3c64fec11fa36a4d2c7522e290ea60212aae6688613df0b64b0a',
};

function eventTypePackageIdFor(network: NetworkType): string {
  const origin = GOAL_POOL_TYPE_ORIGIN[network];
  if (origin && origin.trim() !== '') return origin;
  // Fallback for a future fresh lineage where goal_pool ships in the original publish.
  const { originalId } = getPublishedPackageMetadata(network);
  if (originalId && originalId.trim() !== '') return originalId;
  return packageIdFor(network);
}

function normalizeAddress(value: string): string {
  const trimmed = value.trim().toLowerCase();
  return trimmed.startsWith('0x') ? trimmed : `0x${trimmed}`;
}

function decodeBytesToType(raw: unknown): string {
  if (typeof raw === 'string') return raw;
  if (Array.isArray(raw)) return new TextDecoder().decode(new Uint8Array(raw as number[]));
  return '';
}

/** Extract the coin type T from a `...::njangi_goal_pool::GoalPool<T>` type tag. */
function coinTypeFromPoolType(typeTag: string | undefined): string {
  if (!typeTag) return '';
  const m = typeTag.match(/njangi_goal_pool::GoalPool<(.+)>$/);
  return m ? m[1] : '';
}

/**
 * Safety valve for the exhaustive goal-pool event scans: 200 pages x 50 events
 * = 10k events of one type. Hitting it with pages still left throws: a partial
 * scan must not be reported as the whole list. Exported so tests can pin it.
 */
export const MAX_GOAL_POOL_EVENT_PAGES = 200;
const GOAL_POOL_EVENT_PAGE_SIZE = 50;

type GoalPoolEventName = 'GoalPoolOpened' | 'ContributionRecorded';
type EventPage = Awaited<ReturnType<SuiClient['queryEvents']>>;

/**
 * Reads EVERY `eventName` event newest-first, following nextCursor until
 * hasNextPage === false, and hands each event's parsedJson to `visit` (which
 * returns true to stop early). A page that is malformed or incomplete, or a scan
 * that hits the page cap with pages left, throws naming the event type; RPC
 * errors propagate unchanged. The first page is never treated as the whole list.
 */
async function scanGoalPoolEvents(
  client: SuiClient,
  network: NetworkType,
  eventName: GoalPoolEventName,
  visit: (parsed: Record<string, unknown>) => boolean,
): Promise<void> {
  const packageId = eventTypePackageIdFor(network);
  let cursor: EventPage['nextCursor'] = null;
  for (let pages = 1; ; pages += 1) {
    const page: EventPage = await client.queryEvents({
      query: { MoveEventType: `${packageId}::njangi_goal_pool::${eventName}` },
      limit: GOAL_POOL_EVENT_PAGE_SIZE,
      order: 'descending',
      cursor: cursor ?? undefined,
    });
    if (!page || !Array.isArray(page.data)) {
      throw new Error(`Could not read ${eventName} events: page ${pages} has no data array.`);
    }
    if (typeof page.hasNextPage !== 'boolean') {
      throw new Error(`Could not read ${eventName} events: page ${pages} does not say whether more pages follow.`);
    }
    if (page.hasNextPage && !page.nextCursor) {
      throw new Error(`Could not read ${eventName} events: page ${pages} has more pages but no nextCursor.`);
    }
    for (const event of page.data) {
      if (visit((event.parsedJson ?? {}) as Record<string, unknown>)) return;
    }
    if (!page.hasNextPage) return;
    if (pages >= MAX_GOAL_POOL_EVENT_PAGES) {
      throw new Error(
        `Could not read every ${eventName} event: stopped after ${MAX_GOAL_POOL_EVENT_PAGES} pages with more remaining.`,
      );
    }
    cursor = page.nextCursor;
  }
}

function summaryFromOpened(p: Record<string, unknown>): GoalPoolSummary {
  return {
    poolId: String(p.pool_id),
    name: typeof p.name === 'string' ? p.name : decodeBytesToType(p.name),
    admin: String(p.admin),
    beneficiary: String(p.beneficiary),
    goalKind: Number(p.goal_kind),
    targetAmount: String(p.target_amount ?? '0'),
    targetDateMs: String(p.target_date_ms ?? '0'),
    deadlineMs: String(p.deadline_ms ?? '0'),
    assetType: decodeBytesToType(p.asset_type),
    requiresAttestation: Boolean(p.requires_attestation),
    openedAtMs: Number(p.opened_at_ms ?? 0),
  };
}

/**
 * Every goal a member opened, receives, or ever chipped in to (newest first).
 * Used by the dashboard: a contributor's refund must not depend on them still
 * having the link. Throws when either event scan fails, never a partial list.
 */
export async function findGoalPoolsForMember(
  client: SuiClient,
  network: NetworkType,
  memberAddress: string,
): Promise<MemberGoalPool[]> {
  const member = normalizeAddress(memberAddress);
  const is = (value: unknown) => typeof value === 'string' && normalizeAddress(value) === member;

  const opened: Record<string, unknown>[] = [];
  const chippedIn = new Set<string>();
  await Promise.all([
    scanGoalPoolEvents(client, network, 'GoalPoolOpened', (p) => {
      opened.push(p);
      return false;
    }),
    scanGoalPoolEvents(client, network, 'ContributionRecorded', (p) => {
      if (is(p.contributor)) chippedIn.add(normalizeAddress(String(p.pool_id)));
      return false;
    }),
  ]);

  return opened.flatMap((p) => {
    const roles: GoalRole[] = [];
    if (is(p.admin)) roles.push('organizer');
    if (is(p.beneficiary)) roles.push('receiver');
    if (chippedIn.has(normalizeAddress(String(p.pool_id)))) roles.push('contributor');
    return roles.length > 0 ? [{ ...summaryFromOpened(p), roles }] : [];
  });
}

/**
 * Lists GoalPools opened by an admin (newest first).
 * Throws when the events can't be read: `[]` would read as "no pools", and the
 * dashboard cached that. Its caller keeps the cached pools on a throw.
 * `opts.limit` caps the matching pools returned (the newest N); without it every
 * pool is returned. It is not the RPC page size.
 */
export async function findGoalPoolsByAdmin(
  client: SuiClient,
  network: NetworkType,
  adminAddress: string,
  opts?: { limit?: number },
): Promise<GoalPoolSummary[]> {
  const cap = opts?.limit;
  const target = normalizeAddress(adminAddress);
  const out: GoalPoolSummary[] = [];
  const full = () => cap !== undefined && out.length >= cap;
  await scanGoalPoolEvents(client, network, 'GoalPoolOpened', (p) => {
    if (full()) return true;
    if (typeof p.admin !== 'string' || normalizeAddress(p.admin) !== target) return false;
    out.push(summaryFromOpened(p));
    return full();
  });
  return out;
}

/** Reads the live state of a single GoalPool object. */
export async function readGoalPoolState(
  poolId: string,
  network: NetworkType,
  client?: SuiClient,
): Promise<GoalPoolState | null> {
  const config = getNetworkConfig(network);
  const sui = client ?? getPooledSuiClient({ network, rpcUrl: config.rpcUrl });
  const obj = await sui.getObject({ id: poolId, options: { showContent: true, showType: true } });
  const content = obj.data?.content;
  if (!content || content.dataType !== 'moveObject') return null;
  const f = (content as { fields: Record<string, unknown> }).fields;

  const balanceField = f.balance as { fields?: { value?: unknown } } | string | undefined;
  const balance =
    typeof balanceField === 'object' && balanceField?.fields?.value != null
      ? String(balanceField.fields.value)
      : String(balanceField ?? '0');

  const contributions = f.contributions as { fields?: { id?: { id?: string } } } | undefined;
  const contributionsTableId = contributions?.fields?.id?.id ?? null;

  // Option<ID> serializes as null or the id string (sometimes wrapped).
  const rawConfig = f.compliance_config_id as unknown;
  const compliancyConfigId =
    typeof rawConfig === 'string' ? rawConfig : (rawConfig as { id?: string } | null)?.id ?? null;

  return {
    poolId,
    name: typeof f.name === 'string' ? f.name : decodeBytesToType(f.name),
    admin: String(f.admin),
    beneficiary: String(f.beneficiary),
    goalKind: Number(f.goal_kind),
    targetAmount: String(f.target_amount ?? '0'),
    targetDateMs: String(f.target_date_ms ?? '0'),
    deadlineMs: String(f.deadline_ms ?? '0'),
    coinType: coinTypeFromPoolType((obj.data as { type?: string })?.type),
    totalRaised: String(f.total_raised ?? '0'),
    balance,
    contributorCount: Number(f.contributor_count ?? 0),
    released: Boolean(f.released),
    cancelled: Boolean(f.cancelled),
    requiresAttestation: Boolean(f.requires_attestation),
    compliancyConfigId,
    contributionsTableId,
    createdAtMs: String(f.created_at ?? '0'),
  };
}

export interface GoalPoolContributor {
  contributor: string;
  amount: string;
}

/**
 * Lists contributors via ContributionRecorded events (gross, newest first).
 * Throws when the events can't be read, rather than reporting nobody paid.
 * `opts.limit` caps the contributions returned (the newest N); without it every
 * contribution is returned. It is not the RPC page size.
 */
export async function listGoalPoolContributors(
  client: SuiClient,
  network: NetworkType,
  poolId: string,
  opts?: { limit?: number },
): Promise<GoalPoolContributor[]> {
  const cap = opts?.limit;
  const target = normalizeAddress(poolId);
  const out: GoalPoolContributor[] = [];
  const full = () => cap !== undefined && out.length >= cap;
  await scanGoalPoolEvents(client, network, 'ContributionRecorded', (p) => {
    if (full()) return true;
    if (typeof p.pool_id !== 'string' || normalizeAddress(p.pool_id) !== target) return false;
    out.push({ contributor: String(p.contributor), amount: String(p.amount ?? '0') });
    return full();
  });
  return out;
}

/**
 * Reads a single contributor's CURRENT recorded amount from the on-chain
 * contributions Table (net of any refund), for refund UIs. Returns '0' if absent.
 */
export async function readContributorAmount(
  contributionsTableId: string,
  who: string,
  network: NetworkType,
  client?: SuiClient,
): Promise<string | null> {
  // Tri-state on purpose. '0' must mean "verified: contributed nothing";
  // null means "could not read". Collapsing a failed read to '0' hides the
  // refund control on a CANCELLED pool, which puts a contributor's own
  // money out of reach through the product.
  const config = getNetworkConfig(network);
  const sui = client ?? getPooledSuiClient({ network, rpcUrl: config.rpcUrl });
  try {
    const entry = await sui.getDynamicFieldObject({
      parentId: contributionsTableId,
      name: { type: 'address', value: normalizeAddress(who) },
    });
    if (entry.error) {
      const code = (entry.error as { code?: string }).code ?? '';
      return code === 'dynamicFieldNotFound' ? '0' : null;
    }
    const content = entry.data?.content;
    if (!content || content.dataType !== 'moveObject') return null;
    const f = (content as { fields: Record<string, unknown> }).fields;
    // Table<address,u64> entries store the value under `value`.
    return String(f.value ?? '0');
  } catch {
    return null;
  }
}
