/**
 * contract-guard — the one place that answers "is this the contract we
 * approved?".
 *
 * Three callers share it, so they cannot drift apart:
 *   - scripts/contract-monitor.mjs (the scheduled watcher, run by
 *     .github/workflows/contract-monitor.yml from outside Vercel);
 *   - the app (src/lib/contract-status.ts: the /contract page, the
 *     /api/contract-status route and the "contract changed" confirmation);
 *   - scripts/validate-env.mjs.
 * scripts/approved-contract-gate.cjs repeats `classifyPackageId` in plain
 * CommonJS for next.config.js; src/__tests__/scripts/contract-guard.test.ts
 * holds the two to the same answers.
 *
 * The approved list is src/config/approved-contracts.json. Every function
 * here takes it as an argument: this file reads no file and no env var.
 *
 * What an upgrade is on Sui: package code never changes in place. An upgrade
 * publishes a NEW package id, and only the holder of the lineage's UpgradeCap
 * can do it. The cap records the newest package id and a version counter, so
 * one object read shows whether anything was published that the list does not
 * name. Reading it is the monitor's main check.
 *
 * Node runs this file directly (type stripping; scripts/lib/package.json
 * marks the folder as ESM) and jest imports it from src/__tests__/scripts.
 * Keep it erasable TypeScript: no enums, namespaces or parameter properties,
 * and no relative imports.
 */

export type ContractNetwork = 'testnet' | 'mainnet';

export const CONTRACT_NETWORKS: readonly ContractNetwork[] = ['testnet', 'mainnet'];

export interface ApprovedVersion {
  version: number;
  packageId: string;
  /** ISO-8601 time of the publish transaction. */
  publishedAt: string;
  /** Digest of the publish transaction. */
  digest: string;
  /** One plain sentence for members, per language. */
  summary: { en: string; fr: string };
}

export interface WatchedObject {
  id: string;
  label: string;
  /** 'owner': the address that owns the object. 'field': a top-level field of its contents. */
  check: 'owner' | 'field';
  field?: string;
  expected: string;
}

export interface NetworkManifest {
  chainId: string;
  originalId: string;
  upgradeCap: string;
  /** The address expected to hold the UpgradeCap. */
  upgradeAuthority: string;
  /** sui::package policy byte: 0 compatible, 128 additive, 192 dependency-only. */
  upgradePolicy: number;
  versions: ApprovedVersion[];
  watched: WatchedObject[];
}

export interface ApprovedContractsManifest {
  schema: number;
  about?: string;
  networks: Record<ContractNetwork, NetworkManifest | null>;
}

const HEX_ID = /^0x[0-9a-f]{1,64}$/;

/**
 * Lower-case, 0x-prefixed, zero-padded to 32 bytes. Null for anything that is
 * not an object id, so a `0xyour_…` placeholder never compares equal to one.
 */
export function normalizeObjectId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().toLowerCase();
  if (!trimmed) return null;
  const prefixed = trimmed.startsWith('0x') ? trimmed : `0x${trimmed}`;
  if (!HEX_ID.test(prefixed)) return null;
  return `0x${prefixed.slice(2).padStart(64, '0')}`;
}

/** Unset, not an id, or all zeroes (CI builds use `0x0`). */
export function isPlaceholderId(value: unknown): boolean {
  const normalized = normalizeObjectId(value);
  return normalized === null || /^0x0+$/.test(normalized);
}

export function sameId(a: unknown, b: unknown): boolean {
  const left = normalizeObjectId(a);
  return left !== null && left === normalizeObjectId(b);
}

export function getNetworkManifest(
  manifest: ApprovedContractsManifest,
  network: ContractNetwork,
): NetworkManifest | null {
  return manifest.networks?.[network] ?? null;
}

/** The newest approved version, or null for a network with none. */
export function latestApprovedVersion(net: NetworkManifest | null): ApprovedVersion | null {
  if (!net || net.versions.length === 0) return null;
  return net.versions.reduce((best, entry) => (entry.version > best.version ? entry : best));
}

export function findApprovedVersion(
  net: NetworkManifest | null,
  packageId: unknown,
): ApprovedVersion | null {
  if (!net) return null;
  return net.versions.find((entry) => sameId(entry.packageId, packageId)) ?? null;
}

export type PackageClassification =
  /** No id configured (unset, placeholder or all zeroes). */
  | { status: 'not-configured' }
  /** An id is configured but this network has no approved contract at all. */
  | { status: 'no-approved-contract' }
  | { status: 'latest'; approved: ApprovedVersion; latest: ApprovedVersion }
  /** On the list, but a newer approved version exists. */
  | { status: 'behind'; approved: ApprovedVersion; latest: ApprovedVersion }
  | { status: 'unapproved'; latest: ApprovedVersion };

/**
 * Where a package id stands against the approved list. 'unapproved' and
 * 'no-approved-contract' are the two answers a deployment must never ship
 * with; 'behind' is allowed (the site lags one deploy after an upgrade) and
 * reported by the monitor.
 */
export function classifyPackageId(
  manifest: ApprovedContractsManifest,
  network: ContractNetwork,
  packageId: unknown,
): PackageClassification {
  if (isPlaceholderId(packageId)) {
    return { status: 'not-configured' };
  }
  const net = getNetworkManifest(manifest, network);
  const latest = latestApprovedVersion(net);
  if (!net || !latest) {
    return { status: 'no-approved-contract' };
  }
  const approved = findApprovedVersion(net, packageId);
  if (!approved) {
    return { status: 'unapproved', latest };
  }
  return approved.version === latest.version
    ? { status: 'latest', approved, latest }
    : { status: 'behind', approved, latest };
}

/** Structural problems in the list itself. Empty when it is well formed. */
export function validateManifest(manifest: ApprovedContractsManifest): string[] {
  const problems: string[] = [];
  if (!manifest || typeof manifest !== 'object' || manifest.schema !== 1) {
    return ['schema must be 1'];
  }
  if (!manifest.networks || typeof manifest.networks !== 'object') {
    return ['networks is missing'];
  }
  for (const network of CONTRACT_NETWORKS) {
    const net = manifest.networks[network];
    if (net === null) continue;
    if (net === undefined || typeof net !== 'object') {
      problems.push(`${network}: must be an object, or null when nothing is published`);
      continue;
    }
    const idFields: Array<[string, unknown]> = [
      ['originalId', net.originalId],
      ['upgradeCap', net.upgradeCap],
      ['upgradeAuthority', net.upgradeAuthority],
    ];
    for (const [name, value] of idFields) {
      if (isPlaceholderId(value)) problems.push(`${network}.${name} is not an object id`);
    }
    if (!Number.isInteger(net.upgradePolicy)) {
      problems.push(`${network}.upgradePolicy must be an integer`);
    }
    if (!Array.isArray(net.versions) || net.versions.length === 0) {
      problems.push(`${network}.versions is empty`);
      continue;
    }
    const seenIds = new Set<string>();
    net.versions.forEach((entry, index) => {
      const where = `${network}.versions[${index}]`;
      if (entry.version !== index + 1) {
        problems.push(`${where}.version is ${entry.version}; versions must run 1, 2, 3… with none missing`);
      }
      const id = normalizeObjectId(entry.packageId);
      if (!id || isPlaceholderId(entry.packageId)) {
        problems.push(`${where}.packageId is not an object id`);
      } else if (seenIds.has(id)) {
        problems.push(`${where}.packageId repeats an earlier version`);
      } else {
        seenIds.add(id);
      }
      if (!entry.digest || typeof entry.digest !== 'string') {
        problems.push(`${where}.digest is missing`);
      }
      if (!entry.publishedAt || Number.isNaN(Date.parse(entry.publishedAt))) {
        problems.push(`${where}.publishedAt is not a date`);
      }
      if (!entry.summary?.en?.trim() || !entry.summary?.fr?.trim()) {
        problems.push(`${where}.summary needs both en and fr`);
      }
    });
    if (!sameId(net.versions[0]?.packageId, net.originalId)) {
      problems.push(`${network}.originalId must be version 1's package id`);
    }
    if (!Array.isArray(net.watched)) {
      problems.push(`${network}.watched must be a list (it may be empty)`);
      continue;
    }
    net.watched.forEach((entry, index) => {
      const where = `${network}.watched[${index}]`;
      if (isPlaceholderId(entry.id)) problems.push(`${where}.id is not an object id`);
      if (isPlaceholderId(entry.expected)) problems.push(`${where}.expected is not an address`);
      if (entry.check !== 'owner' && entry.check !== 'field') {
        problems.push(`${where}.check must be "owner" or "field"`);
      }
      if (entry.check === 'field' && !entry.field) {
        problems.push(`${where}.field is required when check is "field"`);
      }
      if (!entry.label?.trim()) problems.push(`${where}.label is missing`);
    });
  }
  return problems;
}

// ---------------------------------------------------------------------------
// Chain state
// ---------------------------------------------------------------------------

export type ObjectOwner =
  | { kind: 'address'; address: string }
  | { kind: 'shared' }
  /** Immutable, object-owned, or an owner kind this reader does not know. */
  | { kind: 'other'; typename: string };

export interface ObjectState {
  exists: true;
  id: string;
  type: string;
  owner: ObjectOwner;
  /** Top-level fields of the object's contents. */
  fields: Record<string, unknown>;
  lastTxDigest: string | null;
  lastTxSender: string | null;
  lastTxTimestamp: string | null;
}

export type ObjectRead = ObjectState | { exists: false; id: string };

/**
 * The chain could not be read. Never the same thing as "the object is gone":
 * a caller that cannot read reports "could not check", not "all clear" and
 * not "deleted".
 */
export class ChainReadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ChainReadError';
  }
}

export const DEFAULT_GRAPHQL_URLS: Record<ContractNetwork, string> = {
  testnet: 'https://graphql.testnet.sui.io/graphql',
  mainnet: 'https://graphql.mainnet.sui.io/graphql',
};

const OBJECT_QUERY = `query ContractGuardObject($id: SuiAddress!) {
  object(address: $id) {
    address
    owner {
      __typename
      ... on AddressOwner { address { address } }
    }
    previousTransaction { digest sender { address } effects { timestamp } }
    asMoveObject { contents { type { repr } json } }
  }
}`;

export interface FetchLikeResponse {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}

export type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string; signal?: unknown },
) => Promise<FetchLikeResponse>;

export interface ReadOptions {
  fetchImpl?: FetchLike;
  /** Attempts per read before giving up. Default 3. */
  attempts?: number;
  /** Wait between attempts, in ms. Default 2000. */
  retryDelayMs?: number;
  /** Per-request timeout, in ms. Default 15000. */
  timeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value ? value : null;
}

/** Turns one GraphQL `object` node into an ObjectRead. Exported for tests. */
export function parseObjectNode(id: string, node: unknown): ObjectRead {
  const object = asRecord(node);
  if (!object) {
    return { exists: false, id };
  }
  const ownerNode = asRecord(object.owner);
  const typename = asString(ownerNode?.__typename) ?? 'unknown';
  let owner: ObjectOwner;
  if (typename === 'AddressOwner') {
    const address = normalizeObjectId(asRecord(ownerNode?.address)?.address);
    owner = address ? { kind: 'address', address } : { kind: 'other', typename };
  } else if (typename === 'Shared') {
    owner = { kind: 'shared' };
  } else {
    owner = { kind: 'other', typename };
  }
  const contents = asRecord(asRecord(object.asMoveObject)?.contents);
  const previous = asRecord(object.previousTransaction);
  return {
    exists: true,
    id,
    type: asString(asRecord(contents?.type)?.repr) ?? '',
    owner,
    fields: asRecord(contents?.json) ?? {},
    lastTxDigest: asString(previous?.digest),
    lastTxSender: normalizeObjectId(asRecord(previous?.sender)?.address),
    lastTxTimestamp: asString(asRecord(previous?.effects)?.timestamp),
  };
}

/**
 * Reads one object over Sui GraphQL. Resolves `{ exists: false }` only when
 * the endpoint answered and said there is no such object; every other failure
 * (network, HTTP status, GraphQL errors, malformed body) throws ChainReadError
 * after the retries.
 */
export async function readObjectState(
  graphqlUrl: string,
  id: string,
  options: ReadOptions = {},
): Promise<ObjectRead> {
  const fetchImpl = options.fetchImpl ?? (globalThis.fetch as unknown as FetchLike | undefined);
  if (!fetchImpl) {
    throw new ChainReadError('no fetch implementation available');
  }
  const attempts = Math.max(1, options.attempts ?? 3);
  const retryDelayMs = options.retryDelayMs ?? 2000;
  const timeoutMs = options.timeoutMs ?? 15000;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const normalizedId = normalizeObjectId(id);
  if (!normalizedId) {
    throw new ChainReadError(`"${id}" is not an object id`);
  }

  let lastError = 'unknown error';
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      const response = await fetchImpl(graphqlUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ query: OBJECT_QUERY, variables: { id: normalizedId } }),
        signal: controller?.signal,
      });
      if (!response.ok) {
        lastError = `HTTP ${response.status}`;
      } else {
        const body = asRecord(await response.json());
        const errors = body?.errors;
        const data = asRecord(body?.data);
        if (Array.isArray(errors) && errors.length > 0) {
          lastError = `GraphQL error: ${asString(asRecord(errors[0])?.message) ?? 'unspecified'}`;
        } else if (!data || !('object' in data)) {
          lastError = 'malformed GraphQL response';
        } else {
          return parseObjectNode(normalizedId, data.object);
        }
      }
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    } finally {
      if (timer) clearTimeout(timer);
    }
    if (attempt < attempts) {
      await sleep(retryDelayMs);
    }
  }
  throw new ChainReadError(`could not read ${normalizedId} from ${graphqlUrl}: ${lastError}`);
}

// ---------------------------------------------------------------------------
// Findings
// ---------------------------------------------------------------------------

export type FindingSeverity = 'critical' | 'warning';

export type FindingCode =
  | 'UPGRADE_NOT_APPROVED'
  | 'PACKAGE_MISMATCH'
  | 'UPGRADE_KEY_MOVED'
  | 'UPGRADE_KEY_GONE'
  | 'UPGRADE_KEY_UNREADABLE'
  | 'UPGRADE_POLICY_CHANGED'
  | 'APPROVED_LIST_AHEAD'
  | 'WATCHED_CHANGED'
  | 'WATCHED_GONE'
  | 'SITE_UNAPPROVED_CONTRACT'
  | 'SITE_NO_APPROVED_CONTRACT'
  | 'SITE_BEHIND'
  | 'SITE_UNREADABLE';

export interface Finding {
  severity: FindingSeverity;
  code: FindingCode;
  network: ContractNetwork;
  message: string;
}

function ownerText(owner: ObjectOwner): string {
  if (owner.kind === 'address') return owner.address;
  if (owner.kind === 'shared') return 'a shared object';
  return `owner kind ${owner.typename}`;
}

function txText(state: ObjectState): string {
  const parts: string[] = [];
  if (state.lastTxDigest) parts.push(`transaction ${state.lastTxDigest}`);
  if (state.lastTxSender) parts.push(`sent by ${state.lastTxSender}`);
  if (state.lastTxTimestamp) parts.push(`at ${state.lastTxTimestamp}`);
  return parts.length > 0 ? ` Last change: ${parts.join(', ')}.` : '';
}

/**
 * Compares the UpgradeCap with the approved list. An empty result means the
 * newest package on chain is the newest approved one and the cap is where it
 * should be.
 */
export function evaluateUpgradeCap(
  network: ContractNetwork,
  net: NetworkManifest,
  cap: ObjectRead,
): Finding[] {
  const findings: Finding[] = [];
  const latest = latestApprovedVersion(net);
  if (!latest) return findings;

  if (!cap.exists) {
    findings.push({
      severity: 'critical',
      code: 'UPGRADE_KEY_GONE',
      network,
      message:
        `The upgrade key ${net.upgradeCap} no longer exists on ${network}. ` +
        'Either the contract was made permanent on purpose, or the approved list names the wrong object.',
    });
    return findings;
  }

  if (!cap.type.endsWith('::package::UpgradeCap')) {
    findings.push({
      severity: 'critical',
      code: 'UPGRADE_KEY_UNREADABLE',
      network,
      message: `${net.upgradeCap} is not an UpgradeCap on ${network} (type "${cap.type}"). The approved list names the wrong object.`,
    });
    return findings;
  }

  const capPackage = normalizeObjectId(cap.fields.package);
  const capVersion = Number(cap.fields.version);
  const capPolicy = Number(cap.fields.policy);
  if (!capPackage || !Number.isInteger(capVersion)) {
    findings.push({
      severity: 'critical',
      code: 'UPGRADE_KEY_UNREADABLE',
      network,
      message: `The upgrade key ${net.upgradeCap} on ${network} has no readable package or version.`,
    });
    return findings;
  }

  if (capVersion > latest.version) {
    findings.push({
      severity: 'critical',
      code: 'UPGRADE_NOT_APPROVED',
      network,
      message:
        `A new contract version was published on ${network} that is NOT on the approved list: ` +
        `version ${capVersion}, package ${capPackage}. The approved list ends at version ${latest.version}.` +
        txText(cap),
    });
  } else if (capVersion < latest.version) {
    findings.push({
      severity: 'warning',
      code: 'APPROVED_LIST_AHEAD',
      network,
      message:
        `The approved list names version ${latest.version} on ${network}, but the chain is at version ${capVersion}. ` +
        'A version was listed before it was published, or the list points at the wrong lineage.',
    });
  } else if (!sameId(capPackage, latest.packageId)) {
    findings.push({
      severity: 'critical',
      code: 'PACKAGE_MISMATCH',
      network,
      message:
        `Version ${capVersion} on ${network} is package ${capPackage}, but the approved list says ${latest.packageId}.` +
        txText(cap),
    });
  }

  const expectedOwner = normalizeObjectId(net.upgradeAuthority);
  if (cap.owner.kind !== 'address' || cap.owner.address !== expectedOwner) {
    findings.push({
      severity: 'critical',
      code: 'UPGRADE_KEY_MOVED',
      network,
      message:
        `The upgrade key on ${network} is held by ${ownerText(cap.owner)}, not by the approved holder ${expectedOwner}.` +
        txText(cap),
    });
  }

  if (Number.isInteger(capPolicy) && capPolicy !== net.upgradePolicy) {
    findings.push({
      severity: 'warning',
      code: 'UPGRADE_POLICY_CHANGED',
      network,
      message: `The upgrade policy on ${network} is ${capPolicy}; the approved list says ${net.upgradePolicy}.` + txText(cap),
    });
  }

  return findings;
}

/** Compares one watched object (an admin field or a cap's holder) with its expected value. */
export function evaluateWatched(
  network: ContractNetwork,
  watched: WatchedObject,
  state: ObjectRead,
): Finding[] {
  if (!state.exists) {
    return [
      {
        severity: 'critical',
        code: 'WATCHED_GONE',
        network,
        message: `${watched.label}: object ${watched.id} no longer exists on ${network}.`,
      },
    ];
  }
  const expected = normalizeObjectId(watched.expected);
  let actual: string | null;
  let actualText: string;
  if (watched.check === 'owner') {
    actual = state.owner.kind === 'address' ? state.owner.address : null;
    actualText = ownerText(state.owner);
  } else {
    actual = normalizeObjectId(state.fields[watched.field ?? '']);
    actualText = actual ?? `unreadable field "${watched.field}"`;
  }
  if (actual !== null && actual === expected) {
    return [];
  }
  return [
    {
      severity: 'critical',
      code: 'WATCHED_CHANGED',
      network,
      message: `${watched.label} on ${network} is now ${actualText}; the approved list says ${expected}.` + txText(state),
    },
  ];
}

/** What a deployed site reports about itself at /api/contract-status. */
export interface SiteReport {
  network: ContractNetwork;
  packageId: string | null;
}

/** Reads `{ network, site: { packageId } }` out of an /api/contract-status body. */
export function parseSiteReport(body: unknown): SiteReport | null {
  const record = asRecord(body);
  const network = record?.network;
  if (network !== 'testnet' && network !== 'mainnet') return null;
  const site = asRecord(record?.site);
  if (!site) return null;
  return { network, packageId: asString(site.packageId) };
}

/**
 * Judges the contract a live site says it calls. `report` is null when the
 * site could not be read: that is a warning, since the uptime monitor owns
 * "the site is down".
 */
export function evaluateSite(
  manifest: ApprovedContractsManifest,
  siteUrl: string,
  report: SiteReport | null,
  /** Only labels the finding when the site could not be read. */
  fallbackNetwork: ContractNetwork = 'testnet',
): Finding[] {
  if (!report) {
    return [
      {
        severity: 'warning',
        code: 'SITE_UNREADABLE',
        network: fallbackNetwork,
        message: `Could not read which contract ${siteUrl} is using.`,
      },
    ];
  }
  const { network } = report;
  const result = classifyPackageId(manifest, network, report.packageId);
  switch (result.status) {
    case 'unapproved':
      return [
        {
          severity: 'critical',
          code: 'SITE_UNAPPROVED_CONTRACT',
          network,
          message:
            `${siteUrl} is sending members to package ${normalizeObjectId(report.packageId)} on ${network}, ` +
            `which is NOT on the approved list (latest approved: version ${result.latest.version}, ${result.latest.packageId}).`,
        },
      ];
    case 'no-approved-contract':
      return [
        {
          severity: 'critical',
          code: 'SITE_NO_APPROVED_CONTRACT',
          network,
          message: `${siteUrl} runs on ${network} with package ${normalizeObjectId(report.packageId)}, but no contract is approved for ${network}.`,
        },
      ];
    case 'behind':
      return [
        {
          severity: 'warning',
          code: 'SITE_BEHIND',
          network,
          message:
            `${siteUrl} still uses version ${result.approved.version} on ${network}; ` +
            `version ${result.latest.version} is approved. Set the new package id and redeploy.`,
        },
      ];
    case 'not-configured':
      return [
        {
          severity: 'warning',
          code: 'SITE_UNREADABLE',
          network,
          message: `${siteUrl} reports no contract id for ${network}.`,
        },
      ];
    default:
      return [];
  }
}

export interface NetworkCheckResult {
  network: ContractNetwork;
  /** False when the network has no approved contract and was skipped. */
  checked: boolean;
  findings: Finding[];
  /** The UpgradeCap as read, for reporting. */
  upgradeCap: ObjectRead | null;
}

/**
 * Reads the UpgradeCap and every watched object for one network and returns
 * the findings. Throws ChainReadError when the chain cannot be read.
 */
export async function checkNetwork(
  manifest: ApprovedContractsManifest,
  network: ContractNetwork,
  graphqlUrl: string,
  options: ReadOptions = {},
): Promise<NetworkCheckResult> {
  const net = getNetworkManifest(manifest, network);
  if (!net) {
    return { network, checked: false, findings: [], upgradeCap: null };
  }
  const upgradeCap = await readObjectState(graphqlUrl, net.upgradeCap, options);
  const findings = evaluateUpgradeCap(network, net, upgradeCap);

  const states = new Map<string, ObjectRead>();
  for (const watched of net.watched) {
    const id = normalizeObjectId(watched.id) ?? watched.id;
    let state = states.get(id);
    if (!state) {
      state = await readObjectState(graphqlUrl, id, options);
      states.set(id, state);
    }
    findings.push(...evaluateWatched(network, watched, state));
  }
  return { network, checked: true, findings, upgradeCap };
}

export function hasCritical(findings: readonly Finding[]): boolean {
  return findings.some((finding) => finding.severity === 'critical');
}
