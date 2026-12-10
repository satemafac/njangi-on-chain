// circle-recovery-state.ts — Whether a circle's member-voted recovery has
// executed, read for the round panel's cancel.
//
// `cancel_unfinalized_escrow_for_recovery<T>` waives the 7-day grace once the
// circle's `recovery_state` is STOPPED (2) or REFUNDED (3) — the recovery vote
// is the member-initiated authorization — and aborts 227
// `E_CIRCLE_NOT_IN_RECOVERY` otherwise. The state lives on the circle's
// CircleConfig dynamic field (circle-config.ts), the same read
// `parseRecoveryStatus` makes on the circle pages; the contribute page, which
// hosts the panel for members, does not read it, so the panel asks here.
//
// Doctrine (shared with cycle-escrow-discovery.ts): a read that FAILED is
// unknown, never "not stopped". Null leaves the panel on the time rule, which
// still offers the cancel once the grace has elapsed, and never widens the
// window on a guess.

import type { SuiClient } from '@mysten/sui/client';
import type { NetworkType } from '@/config/public-env';
import { getNetworkConfig } from '@/services/network-config';
import { getPooledSuiClient } from '@/services/sui-rpc-failover';
import { getCircleConfigFields } from './circle-config';

/** `njangi_config::recovery_state_stopped` / `recovery_state_refunded`. */
export const RECOVERY_STATE_STOPPED = 2;
export const RECOVERY_STATE_REFUNDED = 3;

/**
 * The `recovery_state` field as read from a CircleConfig, or null when the
 * fields hold no readable one.
 */
export function parseRecoveryStateValue(
  configFields: Record<string, unknown> | null | undefined,
): number | null {
  const raw = configFields?.recovery_state;
  const value =
    typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : typeof raw === 'number' ? raw : NaN;
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

/** True exactly for the two states the recovery cancel accepts. */
export function isRecoveryStopped(recoveryState: number | null): boolean | null {
  if (recoveryState === null) return null;
  return recoveryState === RECOVERY_STATE_STOPPED || recoveryState === RECOVERY_STATE_REFUNDED;
}

/**
 * Settings every CircleConfig has carried, from the lineages that predate
 * recovery to the current one. Their presence shows the config was read
 * whole, not as an empty or partial record.
 */
const CIRCLE_CONFIG_SETTINGS_KEYS = ['contribution_amount', 'security_deposit', 'cycle_length', 'max_members'] as const;

/**
 * True when `configFields` is a CircleConfig read whole (its settings are
 * there) that has no `recovery_state` key at all. Circles from package
 * lineages that predate recovery have such a config: no recovery exists for
 * them, so they cannot have been stopped. A current config always carries
 * the key; a key that is present but unreadable is not this case.
 */
export function configPredatesRecovery(configFields: Record<string, unknown> | null | undefined): boolean {
  if (!configFields) return false;
  const has = (key: string) => Object.prototype.hasOwnProperty.call(configFields, key);
  return !has('recovery_state') && CIRCLE_CONFIG_SETTINGS_KEYS.every(has);
}

export interface RecoveryStopReadOptions {
  /**
   * What a config that predates recovery (configPredatesRecovery) reads as.
   * 'unknown' (the default) is null, which the round panel's cancel never
   * acts on. 'not-stopped' is false, which is the truth for the dashboard
   * list: the read succeeded and that circle type has no stop.
   */
  configWithoutRecovery?: 'unknown' | 'not-stopped';
}

/**
 * Whether `circleId`'s recovery has executed (STOPPED or REFUNDED). Null when
 * the config could not be found or read: unknown, never false. A config that
 * predates recovery is null too, unless `options.configWithoutRecovery` is
 * 'not-stopped'.
 */
export async function readCircleRecoveryStopped(
  circleId: string,
  network: NetworkType,
  client?: SuiClient,
  options?: RecoveryStopReadOptions,
): Promise<boolean | null> {
  const rpcClient =
    client ??
    getPooledSuiClient({
      network,
      rpcUrl: getNetworkConfig(network).rpcUrl,
    });
  try {
    const fields = await getCircleConfigFields(rpcClient, circleId, { network });
    if (options?.configWithoutRecovery === 'not-stopped' && configPredatesRecovery(fields)) return false;
    return isRecoveryStopped(parseRecoveryStateValue(fields));
  } catch (err) {
    console.warn('[circle-recovery-state] could not read recovery_state for', circleId, err);
    return null;
  }
}
