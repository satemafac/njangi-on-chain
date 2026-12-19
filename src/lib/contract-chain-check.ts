// contract-chain-check — the server's own look at the chain for the
// /contract page: is the newest package on the network the newest one we
// approved, and is the upgrade key where it should be?
//
// One object read (the lineage's UpgradeCap), cached in memory for a minute
// so page views cannot become RPC load. The judgement is evaluateUpgradeCap
// from scripts/lib/contract-guard.ts, the same function the scheduled monitor
// runs, so the page and the monitor cannot disagree about what "matches".
//
// A read that fails is reported as 'unavailable'. It is never turned into
// 'match' and never into 'mismatch': the page says it could not check.

import { getGraphqlUrlForNetwork } from '@/services/network-config';
import {
  ChainReadError,
  evaluateUpgradeCap,
  getNetworkManifest,
  hasCritical,
  normalizeObjectId,
  readObjectState,
  type ApprovedContractsManifest,
  type ContractNetwork,
  type ReadOptions,
} from '../../scripts/lib/contract-guard';
import { APPROVED_CONTRACTS } from './contract-status';

export interface ChainCheck {
  /**
   * 'match': the chain's newest package is the newest approved one and the
   * upgrade key is with its approved holder. 'mismatch': it is not.
   * 'unavailable': the chain could not be read, or this network has no
   * approved contract to compare with.
   */
  status: 'match' | 'mismatch' | 'unavailable';
  /** The version counter on the upgrade key, when it was read. */
  version: number | null;
  /** The newest package id on chain, when it was read. */
  packageId: string | null;
  /** The address holding the upgrade key, when it was read. */
  holder: string | null;
  checkedAt: string;
}

const MATCH_TTL_MS = 60_000;
// Short, so a blip or a fresh alarm is re-read soon.
const OTHER_TTL_MS = 10_000;

const cache = new Map<ContractNetwork, { expiresAt: number; value: ChainCheck }>();

export function resetChainCheckCacheForTests(): void {
  cache.clear();
}

export async function getChainCheck(
  network: ContractNetwork,
  deps: {
    manifest?: ApprovedContractsManifest;
    graphqlUrl?: string;
    readOptions?: ReadOptions;
    now?: () => number;
  } = {},
): Promise<ChainCheck> {
  const now = deps.now ?? Date.now;
  const cached = cache.get(network);
  if (cached && cached.expiresAt > now()) {
    return cached.value;
  }

  const manifest = deps.manifest ?? APPROVED_CONTRACTS;
  const net = getNetworkManifest(manifest, network);
  const checkedAt = new Date(now()).toISOString();
  const unavailable: ChainCheck = {
    status: 'unavailable',
    version: null,
    packageId: null,
    holder: null,
    checkedAt,
  };

  let value: ChainCheck = unavailable;
  if (net) {
    try {
      const cap = await readObjectState(
        deps.graphqlUrl ?? getGraphqlUrlForNetwork(network),
        net.upgradeCap,
        { attempts: 2, retryDelayMs: 400, timeoutMs: 8000, ...deps.readOptions },
      );
      const findings = evaluateUpgradeCap(network, net, cap);
      const version = cap.exists ? Number(cap.fields.version) : NaN;
      value = {
        status: hasCritical(findings) ? 'mismatch' : 'match',
        version: Number.isInteger(version) ? version : null,
        packageId: cap.exists ? normalizeObjectId(cap.fields.package) : null,
        holder: cap.exists && cap.owner.kind === 'address' ? cap.owner.address : null,
        checkedAt,
      };
    } catch (error) {
      if (!(error instanceof ChainReadError)) throw error;
      value = unavailable;
    }
  }

  cache.set(network, {
    expiresAt: now() + (value.status === 'match' ? MATCH_TTL_MS : OTHER_TTL_MS),
    value,
  });
  return value;
}
