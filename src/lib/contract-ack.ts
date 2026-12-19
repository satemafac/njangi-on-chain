// contract-ack — decides whether a member must be told that this site moved
// to another version of the contract.
//
// The record is the package id the member last confirmed, kept in this
// browser's localStorage per network and address. Nothing is sent to a
// server: no new personal data is collected, and a member on a new device
// simply starts from the version that device first sees.
//
// What this step is for, and what it is not:
//   - It makes every move to a new version visible to the people using the
//     site, with what changed and a link to check the address themselves.
//   - It is not what stops a hostile contract: a page that has been tampered
//     with can skip its own prompt. That job belongs to the build gate
//     (scripts/approved-contract-gate.cjs), the scheduled monitor
//     (scripts/contract-monitor.mjs) and, above all, to who holds the
//     upgrade key.

import { sameId, type ApprovedVersion } from '../../scripts/lib/contract-guard';
import type { SiteContractStatus } from './contract-status';

export const CONTRACT_ACK_STORAGE_PREFIX = 'njangi.contract.ack.v1';

export function contractAckKey(network: string, address: string): string {
  return `${CONTRACT_ACK_STORAGE_PREFIX}:${network}:${address.trim().toLowerCase()}`;
}

export type ContractPrompt =
  /** Nothing to show. */
  | { kind: 'none' }
  /** First sight on this device: remember the current version, show nothing. */
  | { kind: 'baseline'; packageId: string }
  /** The site calls a different approved version than the one last confirmed. */
  | { kind: 'changed'; from: ApprovedVersion | null; to: ApprovedVersion }
  /** The site is set to a contract that is not on the approved list. */
  | { kind: 'stop' };

export function decideContractPrompt(args: {
  site: SiteContractStatus;
  /** The package id last confirmed on this device, or null. */
  storedPackageId: string | null;
}): ContractPrompt {
  const { site, storedPackageId } = args;
  if (site.state === 'unapproved') {
    return { kind: 'stop' };
  }
  if (site.state === 'not-configured' || !site.current || !site.packageId) {
    return { kind: 'none' };
  }
  if (!storedPackageId) {
    return { kind: 'baseline', packageId: site.packageId };
  }
  if (sameId(storedPackageId, site.packageId)) {
    return { kind: 'none' };
  }
  const from = site.versions.find((entry) => sameId(entry.packageId, storedPackageId)) ?? null;
  return { kind: 'changed', from, to: site.current };
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

/** Null when nothing is stored or storage is unavailable (private mode). */
export function readContractAck(storage: StorageLike | null | undefined, key: string): string | null {
  try {
    return storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

/** False when the value could not be saved; the prompt then shows again next visit. */
export function writeContractAck(storage: StorageLike | null | undefined, key: string, packageId: string): boolean {
  try {
    if (!storage) return false;
    storage.setItem(key, packageId);
    return true;
  } catch {
    return false;
  }
}
