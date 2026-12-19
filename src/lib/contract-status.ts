// contract-status — which contract this site calls, and where that stands
// against the approved list (src/config/approved-contracts.json).
//
// Client-safe: it reads the list (bundled) and the package id the build
// inlined, nothing else. The /contract page, the "contract changed"
// confirmation and /api/contract-status all read the site's state from here,
// so they cannot disagree. The live look at the chain is server-side, in
// contract-chain-check.ts.

import approvedContractsJson from '@/config/approved-contracts.json';
import { getCurrentNetwork, getCurrentPackageId } from '@/services/network-config';
import {
  classifyPackageId,
  getNetworkManifest,
  normalizeObjectId,
  type ApprovedContractsManifest,
  type ApprovedVersion,
  type ContractNetwork,
} from '../../scripts/lib/contract-guard';

export const APPROVED_CONTRACTS = approvedContractsJson as unknown as ApprovedContractsManifest;

/**
 * - 'approved': the site calls the newest approved version.
 * - 'behind': the site calls an approved version, but a newer one is listed
 *   (the deploy that follows an upgrade has not gone out yet).
 * - 'unapproved': the site calls a package that is not on the list, or runs
 *   on a network with no approved contract. Nothing should be signed.
 * - 'not-configured': no package id is set (a local or CI build).
 */
export type SiteContractState = 'approved' | 'behind' | 'unapproved' | 'not-configured';

export interface SiteContractStatus {
  network: ContractNetwork;
  /** The package id this site calls, normalized; null when none is set. */
  packageId: string | null;
  state: SiteContractState;
  /** The list entry for the package this site calls; null when it has none. */
  current: ApprovedVersion | null;
  /** The newest approved version on this network; null when there is none. */
  latest: ApprovedVersion | null;
  /** Every approved version, oldest first. */
  versions: ApprovedVersion[];
  upgradeCap: string | null;
  upgradeAuthority: string | null;
}

export function resolveSiteContractStatus(
  manifest: ApprovedContractsManifest,
  network: ContractNetwork,
  packageId: string | null | undefined,
): SiteContractStatus {
  const net = getNetworkManifest(manifest, network);
  const result = classifyPackageId(manifest, network, packageId);
  const base = {
    network,
    packageId: normalizeObjectId(packageId),
    versions: net ? [...net.versions].sort((a, b) => a.version - b.version) : [],
    upgradeCap: net ? normalizeObjectId(net.upgradeCap) : null,
    upgradeAuthority: net ? normalizeObjectId(net.upgradeAuthority) : null,
  };
  switch (result.status) {
    case 'latest':
      return { ...base, state: 'approved', current: result.approved, latest: result.latest };
    case 'behind':
      return { ...base, state: 'behind', current: result.approved, latest: result.latest };
    case 'unapproved':
      return { ...base, state: 'unapproved', current: null, latest: result.latest };
    case 'no-approved-contract':
      return { ...base, state: 'unapproved', current: null, latest: null };
    default:
      return { ...base, packageId: null, state: 'not-configured', current: null, latest: null };
  }
}

/** The status of the deployment this code runs in. */
export function getSiteContractStatus(): SiteContractStatus {
  return resolveSiteContractStatus(APPROVED_CONTRACTS, getCurrentNetwork(), getCurrentPackageId());
}

export type ExplorerKind = 'package' | 'object' | 'txblock' | 'account';

/** A SuiVision link: a public explorer Njangi does not run. */
export function contractExplorerUrl(network: ContractNetwork, kind: ExplorerKind, id: string): string {
  const host = network === 'mainnet' ? 'suivision.xyz' : 'testnet.suivision.xyz';
  return `https://${host}/${kind}/${encodeURIComponent(id)}`;
}

export function shortenId(id: string | null | undefined): string {
  if (!id) return '';
  return id.length <= 20 ? id : `${id.slice(0, 10)}…${id.slice(-8)}`;
}
