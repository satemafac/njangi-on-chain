import { Transaction as TransactionBlock } from '@mysten/sui/transactions';
import { SuiClient } from '@mysten/sui/client';
import { bcs } from '@mysten/sui/bcs';
import {
  extractPackageIdFromMoveType,
  getPackageLookupIds,
  normalizePackageId,
  resolveUpgradeAwarePackageId,
} from '@/lib/circle-chain';
import type { CircleFormData, CycleLength, WeekDay } from '../types/circle';
import {
  getCurrentNetwork,
  getCurrentPackageId,
  getGraphqlUrlForNetwork,
} from './network-config';
import { getPooledSuiClient } from './sui-rpc-failover';
import { readObject, queryEventsCached, IMMUTABLE_READ_TTL_MS, isGoneObjectResponse, isSuiReadError } from '@/lib/sui-read';
import { appPackageIds, circleMoveTypes, KNOWN_PACKAGE_IDS } from '@/lib/app-packages';
import { fetchSuiGraphql } from '@/lib/sui-graphql-request';

export function getPackageId(): string {
  return getCurrentPackageId();
}

// Legacy constant for backward compatibility (will be dynamically resolved)
export const PACKAGE_ID = getPackageId();

function resolvePackageIdForCurrentNetwork(packageId: string): string {
  return resolveUpgradeAwarePackageId({
    network: getCurrentNetwork(),
    objectPackageId: packageId,
    currentPackageId: getPackageId(),
  });
}

export function getPackageLookupIdsForCurrentNetwork(
  packageId?: string | null,
): string[] {
  const currentNetwork = getCurrentNetwork();
  const currentPackageId = getPackageId();
  const baseLookupIds = getPackageLookupIds({
    network: currentNetwork,
    packageId,
    currentPackageId,
  });
  const normalizedCurrentPackageId = normalizePackageId(currentPackageId);
  const shouldIncludeKnownIds =
    packageId == null ||
    baseLookupIds.length > 1 ||
    (normalizedCurrentPackageId != null && baseLookupIds.includes(normalizedCurrentPackageId));

  if (!shouldIncludeKnownIds) {
    return baseLookupIds;
  }

  const lookupIds = new Set(baseLookupIds);
  for (const knownId of KNOWN_PACKAGE_IDS[currentNetwork] || []) {
    const normalizedKnownId = normalizePackageId(knownId);
    if (normalizedKnownId) {
      lookupIds.add(normalizedKnownId);
    }
  }

  return Array.from(lookupIds);
}


const MAX_USER_PACKAGE_DISCOVERY_PAGES = 10;
const MAX_EVENT_QUERY_PAGES_PER_PACKAGE = 50;

// Constants from Move contract
const CIRCLE_TYPE_ROTATIONAL = 0;
const CIRCLE_TYPE_SMART_GOAL = 1;
const ROTATION_STYLE_FIXED = 0;
const GOAL_TYPE_AMOUNT = 0;
const GOAL_TYPE_TIME = 1;

// Type-safe mappings
const WEEKDAY_MAP: Record<WeekDay, number> = {
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
  sunday: 0, // Changed to 0 to match contract
};

const CYCLE_LENGTH_MAP: Record<CycleLength, number> = {
  weekly: 0,
  monthly: 1,
  quarterly: 2,
};

export class CircleService {
  constructor(private suiClient: SuiClient) {}

  async createCircle(formData: CircleFormData) {
    try {
      const tx = new TransactionBlock();
      
      // Get clock object
      const [clock] = tx.moveCall({
        target: '0x2::clock::clock',
        arguments: [],
      });
      
      // 1. Convert name to UTF-8 bytes
      const nameBytes = new TextEncoder().encode(formData.name);
      
      // 2. Convert amounts to MIST (1 SUI = 1e9 MIST)
      const contributionAmount = BigInt(Math.floor(formData.contributionAmount * 1e9));
      const securityDeposit = BigInt(Math.floor(formData.securityDeposit * 1e9));
      
      // 3. Convert currency type to UTF-8 bytes
      const currencyTypeBytes = new TextEncoder().encode(formData.selectedCurrency);
      
      // 4. Convert local currency amounts to appropriate format
      const contributionAmountLocal = BigInt(Math.floor(formData.contributionAmountLocal * 100));
      const securityDepositLocal = BigInt(Math.floor(formData.securityDepositLocal * 100));
      
      // 5. Convert cycle day to contract format
      const cycleDay = typeof formData.cycleDay === 'string' 
        ? WEEKDAY_MAP[formData.cycleDay as WeekDay]
        : formData.cycleDay;

      // 6. Prepare smart goal options
      const goalType = formData.cycleType === 'smart-goal' && formData.smartGoal
        ? [formData.smartGoal.goalType === 'amount' ? GOAL_TYPE_AMOUNT : GOAL_TYPE_TIME]
        : [];

      const targetAmount = formData.cycleType === 'smart-goal' && 
        formData.smartGoal?.goalType === 'amount' && 
        formData.smartGoal.targetAmount
          ? [BigInt(Math.floor(formData.smartGoal.targetAmount * 1e9))]
          : [];

      // 7. Convert target amount local currency
      const targetAmountLocal = formData.cycleType === 'smart-goal' && 
        formData.smartGoal?.goalType === 'amount' && 
        formData.smartGoal.targetAmountLocal
          ? [BigInt(Math.floor(formData.smartGoal.targetAmountLocal * 100))]
          : [];

      const targetDate = formData.cycleType === 'smart-goal' && 
        formData.smartGoal?.goalType === 'date' && 
        formData.smartGoal.targetDate
          ? [BigInt(Math.floor(new Date(formData.smartGoal.targetDate).getTime()))]
          : [];
      
      // 8. Build transaction with new currency-aware parameters
      tx.moveCall({
        target: `${getPackageId()}::njangi_circles::create_circle`,
        arguments: [
          tx.pure(nameBytes),                    // name: vector<u8>
          tx.pure.u64(contributionAmount),       // contribution_amount: u64
          tx.pure(currencyTypeBytes),            // currency_type: vector<u8>
          tx.pure.u64(contributionAmountLocal),  // contribution_amount_local: u64
          tx.pure.u64(securityDeposit),          // security_deposit: u64
          tx.pure.u64(securityDepositLocal),     // security_deposit_local: u64
          tx.pure.u64(CYCLE_LENGTH_MAP[formData.cycleLength]), // cycle_length: u64
          tx.pure.u64(cycleDay),                // cycle_day: u64
          tx.pure.u8(formData.cycleType === 'rotational' ? CIRCLE_TYPE_ROTATIONAL : CIRCLE_TYPE_SMART_GOAL), // circle_type: u8
          tx.pure.u64(formData.numberOfMembers), // max_members: u64
          tx.pure.u8(ROTATION_STYLE_FIXED),     // rotation_style: u8
          // Always [false, false]: nothing on chain enforces penalties (NJA-2593).
          tx.pure(bcs.vector(bcs.bool()).serialize([false, false])), // penalty_rules: vector<bool>
          tx.pure(bcs.vector(bcs.u8()).serialize(goalType)),     // goal_type: Option<u8>
          tx.pure(bcs.vector(bcs.u64()).serialize(targetAmount)), // target_amount: Option<u64>
          tx.pure(bcs.vector(bcs.u64()).serialize(targetAmountLocal)), // target_amount_local: Option<u64>
          tx.pure(bcs.vector(bcs.u64()).serialize(targetDate)),   // target_date: Option<u64>
          tx.pure.bool(formData.smartGoal?.verificationRequired || false), // verification_required: bool
          clock,                               // clock: &Clock
        ],
      });

      return tx;
    } catch (error) {
      console.error('Error creating circle transaction:', error);
      throw error;
    }
  }

  async joinCircle(circleId: string, depositAmount: number) {
    try {
      const tx = new TransactionBlock();
      
      // Get clock object
      const [clock] = tx.moveCall({
        target: '0x2::clock::clock',
        arguments: [],
      });

      // Create deposit coin
      const [depositCoin] = tx.moveCall({
        target: '0x2::coin::mint_for_testing',
        typeArguments: ['0x2::sui::SUI'],
        arguments: [tx.pure.u64(BigInt(Math.floor(depositAmount * 1e9)))],
      });

      // Join the circle
      tx.moveCall({
        target: `${getPackageId()}::njangi_circles::join_circle`,
        arguments: [
          tx.object(circleId),    // circle: &mut Circle
          depositCoin,            // deposit: Coin<SUI>
          tx.pure(bcs.vector(bcs.u64()).serialize([])), // position: Option<u64>
          clock,                  // clock: &Clock
        ],
      });

      return tx;
    } catch (error) {
      console.error('Error creating join circle transaction:', error);
      throw error;
    }
  }

  // Helper function to invite members to the circle
  async inviteMembers(circleId: string, memberAddresses: string[]) {
    try {
      const tx = new TransactionBlock();
      
      for (const address of memberAddresses) {
        tx.moveCall({
          target: `${getPackageId()}::njangi_circles::invite_member`,
          typeArguments: [],
          arguments: [
            tx.object(circleId), // circle: &mut NjangiCircle
            tx.pure.address(address), // member_address: address
          ],
        });
      }

      return tx;
    } catch (error) {
      console.error('Error creating invite members transaction:', error);
      throw error;
    }
  }
}

// Standalone helper functions for multi-package support
// These can be imported and used directly without needing a CircleService instance

/**
 * Get the package ID that was used to create a specific circle
 * @param circleId The ID of the circle to look up
 * @param userAddress Optional user address to optimize the search
 * @returns Promise<string> The package ID used to create the circle
 * @throws SuiReadError ('unexpected-type') when the circle is not one of this
 *   app's: the circle is read pinned to circleMoveTypes() (appPackageIds), as
 *   readCirclePackageId does, so a look-alike `njangi_circles::Circle` from
 *   another package is a failed read, never reported as the circle's package.
 */
export async function getCirclePackageId(circleId: string, userAddress?: string): Promise<string> {
  // This app's circle types, computed outside both catches below: a list that
  // cannot be computed is a failed read, never a fallback or partial list.
  const expectedCircleTypes = circleMoveTypes();
  try {
    // First, try to get the circle object directly to extract package ID from
    // its type. An object's type is immutable, so this is cached aggressively —
    // and since this path usually succeeds, repeat calls skip the event scans
    // below entirely. (getCirclePackageId runs on every page mount.)
    try {
      const circleObject = await readObject(
        circleId,
        { showType: true },
        { ttlMs: IMMUTABLE_READ_TTL_MS, expectType: expectedCircleTypes },
      );

      if (circleObject.data?.type) {
        const packageId = extractPackageIdFromMoveType(circleObject.data.type);
        if (packageId) {
          const normalizedPackageId = normalizePackageId(packageId) ?? packageId;
          console.log(`Found circle ${circleId} with package ${normalizedPackageId} from object type`);
          return normalizedPackageId;
        }
      }
    } catch (error) {
      // Not one of this app's circles (or no Move type in the answer): a failed
      // read, so it is refused rather than passed to the event scans and the
      // configured package below. Follow-up: an unavailable or unreadable read
      // still takes that pre-existing fallback.
      if (isSuiReadError(error) && error.reason === 'unexpected-type') throw error;
      console.warn(`Error getting circle object ${circleId}:`, error);
    }
    
    // If we have a user address, get their package IDs first (more efficient)
    if (userAddress) {
      const userPackageIds = await getUserPackageIds(userAddress);
      
      // Search through each package ID for the circle
      for (const packageId of userPackageIds) {
        try {
          const events = await queryEventsCached({
            query: { MoveEventType: `${packageId}::njangi_circles::CircleCreated` },
            limit: 100
          });

          const foundEvent = events.data.find(event =>
            (event.parsedJson as { circle_id?: string })?.circle_id === circleId
          );

          if (foundEvent) {
            const normalizedPackageId = normalizePackageId(packageId) ?? packageId;
            console.log(`Found circle ${circleId} created with package ${normalizedPackageId}`);
            return normalizedPackageId;
          }
        } catch (error) {
          console.warn(`Error querying events for package ${packageId}:`, error);
          continue;
        }
      }
    }
    
    // Fallback: try with the current default package ID
    try {
      const events = await queryEventsCached({
        query: { MoveEventType: `${getPackageId()}::njangi_circles::CircleCreated` },
        limit: 100
      });

      const foundEvent = events.data.find(event =>
        (event.parsedJson as { circle_id?: string })?.circle_id === circleId
      );

      if (foundEvent) {
        console.log(`Found circle ${circleId} created with default package ${getPackageId()}`);
        return getPackageId();
      }
    } catch (error) {
      console.warn('Error querying events for default package:', error);
    }
    
    // If not found anywhere, return the current package ID as fallback
    console.warn(`Could not find package ID for circle ${circleId}, using default ${getPackageId()}`);
    return getPackageId();
    
  } catch (error) {
    // The refusal above stays a refusal: never the configured package.
    if (isSuiReadError(error) && error.reason === 'unexpected-type') throw error;
    console.error('Error in getCirclePackageId:', error);
    return getPackageId(); // Return default as fallback
  }
}

export { appPackageIds, circleMoveTypes, custodyWalletMoveTypes } from '@/lib/app-packages';

/**
 * The package that defines `circleId`'s type: the id its events carry. Read
 * from the circle object itself, pinned to this app's packages. Null only
 * when the chain answered that the circle is gone ("Circle not found"); throws
 * when it cannot be read or is not one of our circles. Pages use this for
 * event lookups: getCirclePackageId's default package after a failed read
 * would send them to another package's events (unpaid, inactive, "no longer
 * a member").
 */
export async function readCirclePackageId(circleId: string): Promise<string | null> {
  const object = await readObject(
    circleId,
    { showType: true },
    { ttlMs: IMMUTABLE_READ_TTL_MS, expectType: circleMoveTypes() },
  );
  if (isGoneObjectResponse(object)) return null;
  const packageId = normalizePackageId(extractPackageIdFromMoveType(object.data?.type));
  if (!packageId) {
    throw new Error(`[circle-service] circle ${circleId} was read without its Move type`);
  }
  return packageId;
}

/** What a member sees when a transaction would call a package outside this app. */
const NOT_A_NJANGI_CIRCLE = "This circle isn't a Njangi circle.";

/** A plain error for the member, with the failed read (if any) kept as its cause. */
function transactionGuardError(message: string, cause?: unknown): Error {
  const error = new Error(message);
  if (cause !== undefined) (error as { cause?: unknown }).cause = cause;
  return error;
}

/** Whether `packageId` is one of this app's packages on the current network (appPackageIds). */
function isAppPackageIdForCurrentNetwork(packageId: string | null | undefined): boolean {
  const normalized = normalizePackageId(packageId);
  return normalized != null && appPackageIds(getCurrentNetwork()).includes(normalized);
}

/**
 * The move-call target for an object of `packageId`, an app package already
 * checked: its upgrade-aware package (resolveUpgradeAwarePackageId), which
 * must itself be one of this app's. Throws rather than return anything else.
 */
function appTransactionPackageId(packageId: string): string {
  const target = normalizePackageId(resolvePackageIdForCurrentNetwork(packageId));
  if (!target || !isAppPackageIdForCurrentNetwork(target)) {
    throw transactionGuardError("Couldn't confirm this app's package for this transaction.");
  }
  return target;
}

/**
 * The package a transaction on `circleId` must call: the circle's own
 * package, read pinned to this app's packages (readCirclePackageId) and
 * checked against appPackageIds, then mapped to its upgrade. Never a
 * default: throws when the chain answered the circle is gone, when it is not
 * one of our circles, and, with its own message because an unread circle is
 * not a forgery, when it cannot be read right now. `userAddress` is kept for
 * existing callers; getCirclePackageId's event scans and configured-package
 * fallback are not used: a call target comes only from the circle's type.
 */
export async function getCircleTransactionPackageId(
  circleId: string,
  userAddress?: string,
): Promise<string> {
  void userAddress;
  const circlePackageId = await readCirclePackageId(circleId).catch((error: unknown) => {
    throw isSuiReadError(error) && error.reason === 'unexpected-type'
      ? transactionGuardError(NOT_A_NJANGI_CIRCLE, error)
      : transactionGuardError("Couldn't check this circle right now. Please try again.", error);
  });
  if (circlePackageId === null) {
    throw transactionGuardError('This circle no longer exists.');
  }
  // readCirclePackageId pins the read to circleMoveTypes(); this check holds
  // for any answer that reaches here without that pin.
  if (!isAppPackageIdForCurrentNetwork(circlePackageId)) {
    throw transactionGuardError(NOT_A_NJANGI_CIRCLE);
  }
  return appTransactionPackageId(circlePackageId);
}

export async function getObjectPackageId(objectId: string): Promise<string> {
  try {
    const object = await readObject(objectId, { showType: true }, { ttlMs: IMMUTABLE_READ_TTL_MS });

    const packageId = extractPackageIdFromMoveType(object.data?.type);
    if (packageId) {
      return normalizePackageId(packageId) ?? packageId;
    }
  } catch (error) {
    console.warn(`Error getting package ID for object ${objectId}:`, error);
  }

  return getPackageId();
}

/**
 * The package a transaction on `objectId` must call: the package of the
 * object's own Move type, which must be one of this app's (appPackageIds),
 * then mapped to its upgrade. Never a default: throws when the chain answered
 * the object is gone, when its type comes from a package outside this app,
 * and when it cannot be read right now (getObjectPackageId's configured
 * package after a failed read is not a call target).
 */
export async function getObjectTransactionPackageId(objectId: string): Promise<string> {
  const object = await readObject(objectId, { showType: true }, { ttlMs: IMMUTABLE_READ_TTL_MS }).catch(
    (error: unknown) => {
      throw transactionGuardError("Couldn't check this item right now. Please try again.", error);
    },
  );
  if (isGoneObjectResponse(object)) {
    throw transactionGuardError('This item no longer exists.');
  }
  // Read with showType, so an answer with no readable type is not an answer.
  const objectPackageId = normalizePackageId(extractPackageIdFromMoveType(object.data?.type));
  if (!objectPackageId) {
    throw transactionGuardError("Couldn't check this item right now. Please try again.", object.error ?? undefined);
  }
  if (!isAppPackageIdForCurrentNetwork(objectPackageId)) {
    throw transactionGuardError("This item isn't part of Njangi.");
  }
  return appTransactionPackageId(objectPackageId);
}

// One walk of an account's history at a time. The dashboard and the
// sign-in heartbeat both ask on page load, and each walk reads up to ten
// pages of a few hundred kB: on a phone two at once took twice as long.
const userPackageIdsInFlight = new Map<string, Promise<string[]>>();

/**
 * Get all package IDs that a user has used to create circles
 * @param userAddress The user's address
 * @returns Promise<string[]> Array of package IDs used by the user
 */
export function getUserPackageIds(userAddress: string): Promise<string[]> {
  const key = `${getCurrentNetwork()}:${userAddress}`;
  const pending = userPackageIdsInFlight.get(key);
  if (pending) return pending;
  const walk = readUserPackageIds(userAddress).finally(() => {
    userPackageIdsInFlight.delete(key);
  });
  userPackageIdsInFlight.set(key, walk);
  return walk;
}

async function readUserPackageIds(userAddress: string): Promise<string[]> {
  try {
    const currentNetwork = getCurrentNetwork();
    const client = getPooledSuiClient({ network: currentNetwork });
    const packageIds = new Set<string>();
    
    // Always include the full known lookup set for the current network so
    // member-only circles from previous deployments remain discoverable.
    const knownIds = getPackageLookupIdsForCurrentNetwork();
    knownIds.forEach(id => packageIds.add(id));
    console.log(`📦 Added ${knownIds.length} known package lookup IDs for ${currentNetwork}`);
    
    // Get the user's transactions to find package IDs they have interacted with.
    // Paginate so older deployments do not disappear once the account exceeds 1k txs.
    try {
      let cursor: string | undefined;
      let pageCount = 0;
      let hasNextPage = true;

      while (hasNextPage && pageCount < MAX_USER_PACKAGE_DISCOVERY_PAGES) {
        const response = await client.queryTransactionBlocks({
          filter: { FromAddress: userAddress },
          cursor,
          limit: 1000,
          options: { showEvents: true, showObjectChanges: true },
          order: 'descending',
        });

        for (const tx of response.data) {
          // Look through events for CircleCreated events
          if (tx.events) {
            for (const event of tx.events) {
              if (event.type.includes('::njangi_circles::CircleCreated')) {
                // Extract package ID from the event type
                const match = event.type.match(/^(0x[a-f0-9]+)::/);
                if (match && match[1]) {
                  packageIds.add(normalizePackageId(match[1]) ?? match[1]);
                }
              }
            }
          }

          // Look through object changes for objects from different packages
          if (tx.objectChanges) {
            for (const change of tx.objectChanges) {
              if (change.type === 'created' && change.objectType?.includes('::njangi_circles::Circle')) {
                // Extract package ID from the object type
                const match = change.objectType.match(/^(0x[a-f0-9]+)::/);
                if (match && match[1]) {
                  packageIds.add(normalizePackageId(match[1]) ?? match[1]);
                }
              }
            }
          }
        }

        pageCount += 1;
        hasNextPage = response.hasNextPage;
        cursor = response.nextCursor ?? undefined;
      }

      if (hasNextPage) {
        console.warn(
          `Package discovery stopped after ${MAX_USER_PACKAGE_DISCOVERY_PAGES} pages for ${userAddress}; older package IDs may still exist.`,
        );
      }
    } catch (error) {
      console.warn('Error querying user transactions:', error);
    }
    
    const result = Array.from(packageIds);
    console.log(`Found ${result.length} package IDs for user ${userAddress}:`, result);
    return result;
    
  } catch (error) {
    console.error('Error in getUserPackageIds:', error);
    return [getPackageId()]; // Return default package ID as fallback
  }
} 

/**
 * Performance optimization utilities for efficient circle fetching and processing
 */

// Connection pooling for SUI clients to avoid creating new instances repeatedly
const clientPool = new Map<string, SuiClient>();

/**
 * Get or create a cached SUI client for a given RPC URL
 * Reuses existing connections to reduce overhead
 */
export function getSuiClientFromPool(rpcUrl: string): SuiClient {
  const currentNetwork = getCurrentNetwork();
  const poolKey = `${currentNetwork}:${rpcUrl}`;

  if (!clientPool.has(poolKey)) {
    clientPool.set(
      poolKey,
      getPooledSuiClient({
        network: currentNetwork,
        rpcUrl,
      }),
    );
  }
  return clientPool.get(poolKey)!;
}

/**
 * Clear the client pool (useful for testing or network switches)
 */
export function clearSuiClientPool(): void {
  clientPool.clear();
}

// Cache for processed circle objects to avoid redundant processing
interface CircleObjectCache {
  data: Record<string, unknown>;
  timestamp: number;
  processed: Record<string, unknown>;
}
const circleObjectCache = new Map<string, CircleObjectCache>();
const CIRCLE_CACHE_TTL = 5 * 60 * 1000; // 5 minutes

/**
 * Get cached processed circle data if available and fresh
 */
export function getCachedCircleObject(circleId: string): Record<string, unknown> | null {
  const cached = circleObjectCache.get(circleId);
  if (cached && Date.now() - cached.timestamp < CIRCLE_CACHE_TTL) {
    return cached.processed;
  }
  return null;
}

/**
 * Cache processed circle data
 */
export function setCachedCircleObject(
  circleId: string,
  processedData: Record<string, unknown>,
  rawData: Record<string, unknown>
): void {
  circleObjectCache.set(circleId, {
    data: rawData,
    processed: processedData,
    timestamp: Date.now()
  });
}

/**
 * Clear stale entries from circle object cache
 */
export function clearStaleCircleCache(): void {
  const now = Date.now();
  for (const [key, value] of circleObjectCache.entries()) {
    if (now - value.timestamp >= CIRCLE_CACHE_TTL) {
      circleObjectCache.delete(key);
    }
  }
}

/** How long one Sui GraphQL multiGetObjects call may take before it counts as a failed read. */
const CIRCLE_OBJECTS_GRAPHQL_TIMEOUT_MS = 8_000;

/** Circle ids per Sui GraphQL multiGetObjects call. */
const CIRCLE_OBJECTS_GRAPHQL_CHUNK_SIZE = 50;

/** Each circle at its latest version as a Move object: its type and its fields. */
const CIRCLE_OBJECTS_GRAPHQL_QUERY = `query ($keys: [ObjectKey!]!) {
  multiGetObjects(keys: $keys) {
    address
    version
    asMoveObject { contents { type { repr } json } }
  }
}`;

interface GraphqlCircleObjectsBody {
  data?: { multiGetObjects?: unknown } | null;
  errors?: unknown;
}

interface GraphqlCircleObjectNode {
  address?: unknown;
  version?: unknown;
  asMoveObject?: {
    contents?: { type?: { repr?: unknown } | null; json?: unknown } | null;
  } | null;
}

function describeCircleObjectReadError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** `0x` + 64 lowercase hex digits, or null when `value` is not an object id. */
function normalizeCircleObjectAddress(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const hex = value.trim().toLowerCase().replace(/^0x/, '');
  if (hex === '' || hex.length > 64 || !/^[0-9a-f]+$/.test(hex)) {
    return null;
  }
  return `0x${hex.padStart(64, '0')}`;
}

/** The version as JSON-RPC renders it (a decimal string), or null when it is unreadable. */
function readGraphqlObjectVersion(value: unknown): string | null {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) {
    return String(value);
  }
  if (typeof value === 'string' && /^\d+$/.test(value)) {
    return value;
  }
  return null;
}

/**
 * The circles among `circleIds` that Sui GraphQL returns readably, keyed by
 * the requested id and rebuilt in the JSON-RPC getObject shape
 * processCircleObject reads: `{ data: { objectId, version, type, content: {
 * dataType: 'moveObject', type, fields } } }`, with `fields` taken from
 * `contents.json`. No owner, digest or other field is synthesized.
 *
 * Throws on a failed read (error status, an `errors` body, no object list).
 * A circle the answer does not cover readably (null entry, no Move type, no
 * `contents.json` object, no readable version) is left out of the map, and
 * named in a warning when its entry is malformed, so the caller reads it
 * elsewhere; it is never turned into an empty or "gone" entry here.
 */
async function readCircleObjectsViaGraphql(
  url: string,
  circleIds: string[],
): Promise<Map<string, Record<string, unknown>>> {
  const requested = new Map<string, string[]>();
  for (const circleId of circleIds) {
    const address = normalizeCircleObjectAddress(circleId);
    if (!address) {
      continue;
    }
    const ids = requested.get(address);
    if (!ids) {
      requested.set(address, [circleId]);
    } else if (!ids.includes(circleId)) {
      ids.push(circleId);
    }
  }

  const read = new Map<string, Record<string, unknown>>();
  if (requested.size === 0) {
    return read;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CIRCLE_OBJECTS_GRAPHQL_TIMEOUT_MS);
  try {
    const response = await fetchSuiGraphql(url, {
      body: JSON.stringify({
        query: CIRCLE_OBJECTS_GRAPHQL_QUERY,
        variables: { keys: Array.from(requested.keys(), (address) => ({ address })) },
      }),
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`GraphQL ${url} answered ${response.status}`);
    }
    const body = (await response.json()) as GraphqlCircleObjectsBody | null;
    const errors = body?.errors;
    if (errors !== undefined && errors !== null && !(Array.isArray(errors) && errors.length === 0)) {
      const reason = Array.isArray(errors) ? (errors[0] as { message?: unknown } | null)?.message : undefined;
      throw new Error(`GraphQL ${url} returned errors${typeof reason === 'string' ? `: ${reason}` : ''}`);
    }
    const nodes = body?.data?.multiGetObjects;
    if (!Array.isArray(nodes)) {
      throw new Error(`GraphQL ${url} returned no object list`);
    }
    for (const node of nodes as Array<GraphqlCircleObjectNode | null>) {
      const address = normalizeCircleObjectAddress(node?.address);
      const ids = address ? requested.get(address) : undefined;
      if (!node || !ids) {
        // A null entry reads nothing: its circle goes to the fallback.
        continue;
      }
      const contents = node.asMoveObject?.contents;
      const type = contents?.type?.repr;
      const fields = contents?.json;
      const version = readGraphqlObjectVersion(node.version);
      if (typeof type !== 'string' || type === '') {
        console.warn(`GraphQL ${url} returned circle ${address} without a Move type`);
        continue;
      }
      if (typeof fields !== 'object' || fields === null || Array.isArray(fields)) {
        console.warn(`GraphQL ${url} returned circle ${address} without a readable contents.json`);
        continue;
      }
      if (version === null) {
        console.warn(`GraphQL ${url} returned circle ${address} without a readable version`);
        continue;
      }
      for (const circleId of ids) {
        read.set(circleId, {
          data: {
            objectId: circleId,
            version,
            type,
            content: { dataType: 'moveObject', type, fields: fields as Record<string, unknown> },
          },
        });
      }
    }
    return read;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The Sui GraphQL step of batchFetchCircleObjects. Every circle GraphQL
 * returns readably goes into `results` (reported via `onProgress`); the ids
 * still to read are returned, in order, for the getObject fallback. No
 * GraphQL URL, no `fetch`, or a failed GraphQL read never throws and never
 * marks a circle read or gone: those ids are returned for the fallback.
 */
async function readCircleObjectsGraphqlFirst(
  circleIds: string[],
  results: Map<string, Record<string, unknown>>,
  onProgress?: (fetched: number, total: number) => void,
): Promise<string[]> {
  let url: string | null = null;
  try {
    if (typeof getGraphqlUrlForNetwork === 'function' && typeof fetch === 'function') {
      const configured: unknown = getGraphqlUrlForNetwork(getCurrentNetwork());
      url = typeof configured === 'string' && configured !== '' ? configured : null;
    }
  } catch (error) {
    console.warn(`No Sui GraphQL URL for circle objects, reading them with getObject: ${describeCircleObjectReadError(error)}`);
  }

  if (url) {
    for (let start = 0; start < circleIds.length; start += CIRCLE_OBJECTS_GRAPHQL_CHUNK_SIZE) {
      const chunk = circleIds.slice(start, start + CIRCLE_OBJECTS_GRAPHQL_CHUNK_SIZE);
      let read: Map<string, Record<string, unknown>>;
      try {
        read = await readCircleObjectsViaGraphql(url, chunk);
      } catch (error) {
        console.warn(
          `Sui GraphQL could not read ${chunk.length} circle objects, reading them with getObject: ${describeCircleObjectReadError(error)}`,
        );
        continue;
      }
      read.forEach((object, circleId) => results.set(circleId, object));
      if (read.size > 0) {
        onProgress?.(results.size, circleIds.length);
      }
    }
  }

  return circleIds.filter((circleId) => !results.has(circleId));
}

/**
 * Batch fetch circle objects with controlled concurrency
 * Prevents overwhelming the RPC endpoint while maximizing throughput
 *
 * Each circle is read from Sui GraphQL first (it answers when every endpoint
 * refuses JSON-RPC, NJA-2830) and returned in the getObject shape
 * processCircleObject reads (data.objectId, data.version, data.type,
 * data.content { dataType: 'moveObject', type, fields }); such an entry
 * carries no owner or digest. A circle GraphQL did not return readably is
 * read with getObject. A circle neither source could read gets the `{}`
 * error entry, never a missing or "gone" entry.
 */
export async function batchFetchCircleObjects(
  circleIds: string[],
  client: SuiClient,
  options: {
    maxConcurrent?: number;
    showContent?: boolean;
    showType?: boolean;
    showOwner?: boolean;
    onProgress?: (fetched: number, total: number) => void;
  } = {}
): Promise<Map<string, Record<string, unknown>>> {
  const {
    maxConcurrent = 3,
    showContent = true,
    showType = true,
    showOwner = false,
    onProgress,
  } = options;
  
  const results = new Map<string, Record<string, unknown>>();
  // Sui GraphQL first (NJA-2830); only the circles it could not read go to getObject below.
  const queue = await readCircleObjectsGraphqlFirst(circleIds, results, onProgress);
  const inProgress = new Set<Promise<void>>();
  
  console.log(`📦 Batch fetching ${circleIds.length} circle objects with max concurrency of ${maxConcurrent}`);
  
  while (queue.length > 0 || inProgress.size > 0) {
    // Fill up to max concurrent requests
    while (inProgress.size < maxConcurrent && queue.length > 0) {
      const circleId = queue.shift()!;
      
      const createPromise = async (): Promise<void> => {
        let retryCount = 0;
        const maxRetries = 2;

        while (retryCount < maxRetries) {
          try {
            const obj = await client.getObject({
              id: circleId,
              options: { showContent, showType, showOwner }
            });
            results.set(circleId, obj as Record<string, unknown>);
            return;
          } catch (error) {
            retryCount++;
            const errorMessage = error instanceof Error ? error.message : String(error);

            if (retryCount >= maxRetries) {
              console.warn(`Failed to fetch circle ${circleId} after ${maxRetries} attempts: ${errorMessage}`);
              results.set(circleId, {});
              return;
            }

            await new Promise(resolve => setTimeout(resolve, retryCount * 500));
          }
        }
      };
      
      const promise = createPromise().finally(() => {
        inProgress.delete(promise);
        onProgress?.(results.size, circleIds.length);
      });
      
      inProgress.add(promise);
    }
    
    // Wait for at least one to complete
    if (inProgress.size > 0) {
      await Promise.race(inProgress);
    }
  }
  
  return results;
}

/**
 * Batch query events with automatic chunking to handle large result sets
 * Fetches in parallel across multiple packages
 */
export async function batchQueryEvents(
  packageIds: string[],
  eventType: string,
  client: SuiClient,
  options: {
    maxConcurrent?: number;
    limit?: number;
    order?: 'ascending' | 'descending';
    maxPagesPerPackage?: number;
    onProgress?: (processed: number, total: number) => void;
    /**
     * Throw once every package has been tried if any of them still failed,
     * instead of returning the events of the rest as if they were all. A
     * caller that renders the result as a list of the user's circles needs
     * this: a rate-limited package otherwise reads as "no circles there".
     */
    throwOnFailure?: boolean;
    /**
     * Tries per package (default 3, 500 ms and 1 s apart). A caller whose
     * client already retries with its own waits (the dashboard's read
     * limiter) passes 1, so the two retries do not multiply.
     */
    maxAttempts?: number;
  } = {}
): Promise<Array<Record<string, unknown>>> {
  const {
    maxConcurrent = 5,
    limit = 1000,
    order = 'descending',
    maxPagesPerPackage = MAX_EVENT_QUERY_PAGES_PER_PACKAGE,
    onProgress,
    throwOnFailure = false,
    maxAttempts = 3,
  } = options;
  
  const allEvents: Array<Record<string, unknown>> = [];
  const failedPackages: string[] = [];
  const queue = [...packageIds];
  const inProgress = new Set<Promise<void>>();
  
  console.log(`🔍 Batch querying ${eventType} across ${packageIds.length} packages`);
  
  while (queue.length > 0 || inProgress.size > 0) {
    // Fill up to max concurrent requests
    while (inProgress.size < maxConcurrent && queue.length > 0) {
      const packageId = queue.shift()!;
      
      const createPromise = async (): Promise<void> => {
        let retryCount = 0;
        const maxRetries = Math.max(1, Math.floor(maxAttempts));
        
        while (retryCount < maxRetries) {
          try {
            let cursor: { txDigest: string; eventSeq: string } | null | undefined;
            let pageCount = 0;
            let hasNextPage = true;

            while (hasNextPage && pageCount < maxPagesPerPackage) {
              const response = await client.queryEvents({
                query: { MoveEventType: `${packageId}::njangi_circles::${eventType}` },
                cursor,
                limit,
                order,
              });

              if (response?.data) {
                allEvents.push(...response.data.map(e => e as Record<string, unknown>));
              }

              pageCount += 1;
              hasNextPage = response.hasNextPage;
              cursor = response.nextCursor ?? undefined;
            }

            if (hasNextPage) {
              console.warn(
                `Stopped paginating ${eventType} for package ${packageId} after ${maxPagesPerPackage} pages; older events may remain.`,
              );
            }

            break; // Success, exit retry loop
          } catch (error) {
            retryCount++;
            const errorMsg = error instanceof Error ? error.message : String(error);
            
            if (retryCount >= maxRetries) {
              console.warn(`Failed to query ${eventType} for package ${packageId} after ${maxRetries} retries:`, errorMsg);
              // Continue with the other packages; the failure is reported at
              // the end when the caller asked for it (throwOnFailure).
              failedPackages.push(packageId);
            } else {
              const delayMs = Math.pow(2, retryCount - 1) * 500; // 500ms, 1s, 2s backoff
              console.log(`⏳ Retrying query for ${packageId} in ${delayMs}ms...`);
              await new Promise(resolve => setTimeout(resolve, delayMs));
            }
          }
        }
      };
      
      const promise = createPromise().finally(() => {
        inProgress.delete(promise);
        onProgress?.(packageIds.length - queue.length - inProgress.size, packageIds.length);
      });
      
      inProgress.add(promise);
    }
    
    // Wait for at least one to complete
    if (inProgress.size > 0) {
      await Promise.race(inProgress);
    }
  }
  
  if (throwOnFailure && failedPackages.length > 0) {
    throw new Error(
      `Could not query ${eventType} for ${failedPackages.length} of ${packageIds.length} package(s); the result would be incomplete.`,
    );
  }
  return allEvents;
}

/**
 * Optimized dynamic fields fetching with caching and concurrent limits
 * Prevents rate limiting from excessive dynamic field queries
 */
export async function batchFetchDynamicFields(
  circleIds: string[],
  client: SuiClient,
  options: {
    maxConcurrent?: number;
    onProgress?: (fetched: number, total: number) => void;
  } = {}
): Promise<Map<string, Array<Record<string, unknown>>>> {
  const { maxConcurrent = 2, onProgress } = options; // Lower concurrency for dynamic fields (rate limit sensitive)
  
  const results = new Map<string, Array<Record<string, unknown>>>();
  const queue = [...circleIds];
  const inProgress = new Set<Promise<void>>();
  // Each circle's complete field list: Sui GraphQL first, then JSON-RPC across
  // every page (NJA-2830). A failed or partial list throws.
  const { readCircleDynamicFields } = await import('@/lib/circle-config');
  
  console.log(`🔗 Batch fetching dynamic fields for ${circleIds.length} circles`);
  
  while (queue.length > 0 || inProgress.size > 0) {
    // Fill up to max concurrent requests
    while (inProgress.size < maxConcurrent && queue.length > 0) {
      const circleId = queue.shift()!;
      
      const createPromise = async (): Promise<void> => {
        let retryCount = 0;
        const maxRetries = 3;
        
        while (retryCount < maxRetries) {
          try {
            const fields = await readCircleDynamicFields(client, circleId);
            results.set(circleId, fields.map((field): Record<string, unknown> => ({ ...field })));
            break; // Success, exit retry loop
          } catch (error) {
            retryCount++;
            const errorMsg = error instanceof Error ? error.message : String(error);
            
            if (retryCount >= maxRetries) {
              // A failed read is not "no fields": the circle is left out of the
              // results (and named here) rather than stored as [], which reads
              // as a circle without a CircleConfig and shows default amounts.
              console.warn(`Failed to fetch dynamic fields for circle ${circleId} after ${maxRetries} retries, leaving it out of the results:`, errorMsg);
            } else {
              const delayMs = Math.pow(2, retryCount - 1) * 500; // 500ms, 1s, 2s backoff
              console.log(`⏳ Retrying dynamic fields for ${circleId} in ${delayMs}ms...`);
              await new Promise(resolve => setTimeout(resolve, delayMs));
            }
          }
        }
      };
      
      const promise = createPromise().finally(() => {
        inProgress.delete(promise);
        onProgress?.(results.size, circleIds.length);
      });
      
      inProgress.add(promise);
    }
    
    // Wait for at least one to complete
    if (inProgress.size > 0) {
      await Promise.race(inProgress);
    }
  }
  
  return results;
}

/**
 * Process multiple circle objects efficiently with intelligent batching
 * Applies caching and avoids redundant processing
 */
export async function processCirclesInBatch(
  circleDataArray: Array<{
    objectData: Record<string, unknown>;
    creationEvent?: Record<string, unknown>;
    userAddress: string;
    client?: SuiClient;
    transactionDigest?: string;
  }>,
  processingFn: (
    objectData: Record<string, unknown>,
    userAddress: string,
    event?: Record<string, unknown>,
    client?: SuiClient,
    digest?: string
  ) => Promise<Record<string, unknown> | null>,
  options: {
    maxConcurrent?: number;
    onProgress?: (processed: number, total: number) => void;
  } = {}
): Promise<Map<string, Record<string, unknown> | null>> {
  const { maxConcurrent = 4, onProgress } = options;
  
  const results = new Map<string, Record<string, unknown> | null>();
  const queue = [...circleDataArray];
  const inProgress = new Set<Promise<void>>();
  
  console.log(`⚙️ Processing ${circleDataArray.length} circles in batch with max concurrency of ${maxConcurrent}`);
  
  while (queue.length > 0 || inProgress.size > 0) {
    // Fill up to max concurrent requests
    while (inProgress.size < maxConcurrent && queue.length > 0) {
      const item = queue.shift()!;
      
      const createPromise = async (): Promise<void> => {
        const circleId = (item.objectData?.data as Record<string, unknown>)?.objectId as string | undefined;
        
        try {
          // Check cache first
          const cached = getCachedCircleObject(circleId!);
          if (cached) {
            results.set(circleId!, cached);
            return;
          }
          
          // Process if not cached
          const processed = await processingFn(
            item.objectData,
            item.userAddress,
            item.creationEvent,
            item.client,
            item.transactionDigest
          );
          
          if (processed) {
            setCachedCircleObject(circleId!, processed, item.objectData);
            results.set(circleId!, processed);
          }
        } catch (error) {
          const circleId = (item.objectData?.data as Record<string, unknown>)?.objectId as string | undefined;
          console.warn(`Failed to process circle ${circleId}:`, error);
          results.set(circleId!, null);
        }
      };
      
      const promise = createPromise().finally(() => {
        inProgress.delete(promise);
        onProgress?.(results.size, circleDataArray.length);
      });
      
      inProgress.add(promise);
    }
    
    // Wait for at least one to complete
    if (inProgress.size > 0) {
      await Promise.race(inProgress);
    }
  }
  
  return results;
}

/**
 * Parallel package discovery for users with multiple package versions
 * Fetches package info across multiple endpoints simultaneously
 */
export async function discoverUserPackagesInParallel(
  userAddress: string,
  packageLists: { url: string; packageIds?: string[] }[],
  options: {
    timeout?: number;
  } = {}
): Promise<string[]> {
  const { timeout = 5000 } = options;
  const discoveredPackages = new Set<string>();
  
  // Create parallel queries for each package list
  const queries = packageLists.map(({ url }) =>
    Promise.race([
      (async () => {
        try {
          const client = getSuiClientFromPool(url);
          const response = await client.queryTransactionBlocks({
            filter: { FromAddress: userAddress },
            limit: 500,
            options: { showEvents: true, showObjectChanges: true }
          });
          
          for (const tx of response.data) {
            if (tx.events) {
              for (const event of tx.events) {
                if (event.type.includes('::njangi_circles::CircleCreated')) {
                  const match = event.type.match(/^(0x[a-f0-9]+)::/);
                  if (match?.[1]) discoveredPackages.add(match[1]);
                }
              }
            }
          }
        } catch (error) {
          console.warn(`Package discovery failed for ${url}:`, error);
        }
      })(),
      new Promise<void>((_, reject) => setTimeout(() => reject(new Error('timeout')), timeout))
    ]).catch(() => {}) // Silently ignore timeouts
  );
  
  await Promise.all(queries);
  return Array.from(discoveredPackages);
} 
