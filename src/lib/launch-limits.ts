// launch-limits.ts — reads the invite list and amount limits of a first launch
// from the canonical AssetRegistry (njangi_price_validator.move, "Launch
// limits"), so the app can say no in plain words before anyone signs.
//
// The contract is what enforces them. Everything here is a courtesy: a failed
// read is "unknown" and never blocks, because the transaction itself is
// refused if the account or the amount is outside the limits.

import type { NetworkType } from '../config/public-env';
import { isLaunchLimitsEnabled } from '../config/feature-flags';
import {
  CIRCLE_FUNDS_OVER_LIMIT_MESSAGE,
  CONTRIBUTION_OVER_LIMIT_MESSAGE,
  LIMITS_NOT_SET_MESSAGE,
  NOT_INVITED_MESSAGE,
} from './launch-limits-copy';
import { listDynamicFields, readDynamicFieldObject, readObject } from './sui-read';

/** Amount limits of one asset, in its base units. */
export interface AssetLimitsReading {
  maxContribution: bigint;
  maxCircleFunds: bigint;
}

export interface LaunchLimitsReading {
  /** The account may commit funds: it is invited, or access is open to all. */
  mayCommit: boolean;
  /** Null when the registry admin has set none: no circle can be created. */
  limits: AssetLimitsReading | null;
}

type Fields = Record<string, unknown>;

/** A Move struct's fields, with or without JSON-RPC's `fields` wrapper. */
function fieldsOf(value: unknown): Fields | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const nested = (value as Fields).fields;
  return nested && typeof nested === 'object' && !Array.isArray(nested) ? (nested as Fields) : (value as Fields);
}

/** `vector<u8>` text: a byte list from JSON-RPC, base64 from Sui's newer APIs. */
function textOf(value: unknown): string | null {
  if (Array.isArray(value)) return String.fromCharCode(...(value as number[]));
  if (typeof value !== 'string') return null;
  if (value.includes('::')) return value;
  try {
    return atob(value);
  } catch {
    return null;
  }
}

/** `0x2::sui::SUI` and `000…002::sui::SUI` name the same coin. */
function coinKey(coinType: string): string {
  const [address, ...rest] = coinType.split('::');
  return [address.replace(/^0x/, '').toLowerCase().padStart(64, '0'), ...rest].join('::');
}

function idOf(value: unknown): string | null {
  if (typeof value === 'string') return value;
  const id = fieldsOf(value)?.id;
  return typeof id === 'string' ? id : null;
}

async function readFieldValue(fieldId: string, network: NetworkType): Promise<unknown> {
  const response = await readObject(fieldId, { showContent: true }, { network });
  const content = response.data?.content;
  const value = content && 'fields' in content ? (content.fields as Fields).value : undefined;
  if (value === undefined) throw new Error(`The registry field ${fieldId} could not be read.`);
  return value;
}

/** Throws when anything it needs cannot be read; never guesses. */
export async function readLaunchLimits(args: {
  registryId: string;
  account: string;
  coinType: string;
  network: NetworkType;
}): Promise<LaunchLimitsReading> {
  const { registryId, account, network } = args;
  const entries = await listDynamicFields(registryId, { network });
  const named = (key: string) =>
    entries.filter((entry) => entry.name.type.endsWith(`::njangi_price_validator::${key}`));

  let mayCommit = named('OpenAccessKey').length > 0;
  const [inviteList] = named('InviteListKey');
  if (!mayCommit && inviteList) {
    const tableId = idOf(fieldsOf(await readFieldValue(inviteList.objectId, network))?.id);
    if (!tableId) throw new Error('The invite list could not be read.');
    const entry = await readDynamicFieldObject(tableId, { type: 'address', value: account }, { network });
    if (!entry.data && entry.error?.code !== 'dynamicFieldNotFound') {
      throw new Error('The invite list could not be read.');
    }
    mayCommit = Boolean(entry.data);
  }

  const wanted = coinKey(args.coinType);
  const limitsField = named('AssetLimitsKey').find((entry) => {
    const coin = textOf(fieldsOf(entry.name.value)?.coin_type);
    if (coin === null) throw new Error('A coin limit on the registry could not be read.');
    return coinKey(coin) === wanted;
  });
  if (!limitsField) return { mayCommit, limits: null };
  const value = fieldsOf(await readFieldValue(limitsField.objectId, network));
  return {
    mayCommit,
    limits: {
      maxContribution: BigInt(String(value?.max_contribution)),
      maxCircleFunds: BigInt(String(value?.max_circle_funds)),
    },
  };
}

/** The most a circle holds at once: every deposit plus one full round. */
export function mostFundsHeld(contribution: bigint, deposit: bigint, members: number): bigint {
  return deposit * BigInt(members) + contribution * BigInt(members - 1);
}

/** Why the contract would refuse this new circle, or null. */
export function createCircleRefusal(
  reading: LaunchLimitsReading,
  circle: { contribution: bigint; deposit: bigint; members: number },
): string | null {
  if (!reading.mayCommit) return NOT_INVITED_MESSAGE;
  if (!reading.limits) return LIMITS_NOT_SET_MESSAGE;
  if (circle.contribution > reading.limits.maxContribution) return CONTRIBUTION_OVER_LIMIT_MESSAGE;
  if (mostFundsHeld(circle.contribution, circle.deposit, circle.members) > reading.limits.maxCircleFunds) {
    return CIRCLE_FUNDS_OVER_LIMIT_MESSAGE;
  }
  return null;
}

/**
 * The reading, or null when launch limits are off for this deployment or the
 * read failed (the contract still decides).
 */
export async function tryReadLaunchLimits(
  args: Parameters<typeof readLaunchLimits>[0],
): Promise<LaunchLimitsReading | null> {
  if (!isLaunchLimitsEnabled()) return null;
  try {
    return await readLaunchLimits(args);
  } catch (error) {
    console.warn('Could not read the launch limits; the contract will check them:', error);
    return null;
  }
}
