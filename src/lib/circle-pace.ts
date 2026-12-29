// circle-pace — what a circle's pace means in the package this site calls.

import { isLaunchLimitsEnabled } from '@/config/feature-flags';
import { getSiteContractStatus } from '@/lib/contract-status';

/** The first Testnet version with njangi_core::next_round_time (move/releases/testnet-v14). */
const FIRST_FULL_PERIOD_TESTNET_VERSION = 14;

/**
 * True: one round, so one payout, per week, 2 weeks or month. False (Testnet
 * up to v13): the period is the whole lap's, divided by the member count.
 *
 * Read from the package id rather than from a flag of its own: a mismatch
 * would show members the wrong due dates. The fresh lineage has the rule from
 * version 1 and always runs with the launch limits, so that flag answers there.
 */
export function isFullPeriodPace(): boolean {
  if (isLaunchLimitsEnabled()) return true;
  const { network, current } = getSiteContractStatus();
  return network === 'testnet' && current !== null && current.version >= FIRST_FULL_PERIOD_TESTNET_VERSION;
}
