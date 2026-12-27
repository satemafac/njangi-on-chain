// gas-sponsorship-eligibility.ts — composes the pure sponsorship policy
// (gas-sponsorship.ts) with the two I/O lookups it needs: the circle's
// on-chain admin and that admin's billing entitlement.
//
// Kept separate from gas-sponsorship.ts so the policy/metering core stays
// dependency-light and unit-testable; this module is the "wire it to the
// chain + Stripe" layer used by the API broker.
//
// The benefit model: a circle's MEMBERS transact gas-free when the circle's
// ADMIN (the on-chain `admin` field, i.e. the person who signed up and pays)
// holds a Premium entitlement. The contributing member need not be premium —
// the admin's subscription funds the whole circle's gas. The exception is
// money coming back to a member (sponsorship-class.ts): sponsored
// in every circle, so the admin's plan is not looked up for it.

import { shouldSponsor, type SponsorshipDecision } from './gas-sponsorship';
import { requiresPremiumAdmin, type SponsorshipClass } from './sponsorship-class';
import { getEntitlements } from './entitlement-gate';
import { fetchCircleAdminAddress } from './circle-admin-verification';
import { getPooledSuiClient } from '../services/sui-rpc-failover';
import { getNetworkConfig } from '../services/network-config';
import { isGoneObjectResponse } from './sui-read';
import type { NetworkType } from '../services/whatsapp-registry-service';

/**
 * Reads the `circle_id` recorded on a CycleEscrow object so we can find its
 * circle (and thus its admin). Returns null when the object answers without a
 * circle id; THROWS when it can't be read, so the decline is logged as a
 * lookup failure and not as "no circle". Either way the caller does not
 * sponsor.
 *
 * MUST only be handed a CycleEscrow id. The Move `Circle` struct
 * (njangi_circles.move:110-129) has no `circle_id` field — only CycleEscrow
 * does (njangi_cycle_escrow.move:101-103) — so passing a Circle id here reads
 * `undefined` and returns null. That is exactly how security-deposit
 * sponsorship came to be impossible: the broker passed a Circle id as
 * `escrowId`, every deposit resolved `no_circle_id`, and the client silently
 * paid its own gas. Pass `circleId` directly when you already have one.
 */
export async function circleIdForEscrow(
  escrowId: string,
  network: NetworkType,
): Promise<string | null> {
  const networkConfig = getNetworkConfig(network);
  const suiClient = getPooledSuiClient({ network, rpcUrl: networkConfig.rpcUrl });
  const obj = await suiClient.getObject({ id: escrowId, options: { showContent: true } });
  if (obj.error && !isGoneObjectResponse(obj)) {
    throw new Error(`escrow ${escrowId} could not be read: ${obj.error.code}`);
  }
  const content = obj.data?.content;
  if (!content || content.dataType !== 'moveObject') return null;
  const fields = (content as { fields: { circle_id?: string } }).fields;
  return fields?.circle_id ?? null;
}

/** True when the given address holds a premium entitlement. Fails safe (false). */
export async function isAdminPremium(adminAddress: string | null): Promise<boolean> {
  if (!adminAddress) return false;
  try {
    const entitlements = await getEntitlements({ userAddress: adminAddress });
    return entitlements.plan === 'premium';
  } catch (err) {
    // Billing-infra trouble must never *enable* a spend we can't justify:
    // fail closed to self-paid gas.
    console.error('[gas-sponsorship] entitlement lookup failed; not sponsoring', err);
    return false;
  }
}

export interface EscrowSponsorshipInput {
  sub: string;
  escrowId: string;
  circleId?: string | null;
  coinType: string;
  packageId: string | null | undefined;
  network: NetworkType;
  /**
   * Whether the transaction draws its value from `txb.gas`. For the broker's
   * escrow handlers this is always false (an explicit payment coin object is
   * passed), but the flag is threaded through so future gas-split callers
   * cannot accidentally get sponsored. Defaults to false.
   */
  usesGasCoinForValue?: boolean;
  /**
   * The kind's class from judgeSponsorableKind, read from its Move calls.
   * Missing means the stricter rule: the admin's Premium decides.
   */
  sponsorshipClass?: SponsorshipClass;
}

/**
 * Full go/no-go for sponsoring an escrow-related action. Resolves the circle
 * admin (via the escrow's circle_id when circleId isn't supplied), checks the
 * admin's premium status when the rule needs it, then applies the pure policy
 * + fair-use caps.
 *
 * Returns the resolved `circleId` alongside the decision so callers attribute
 * metering to the circle actually being billed, rather than to whichever id
 * the client happened to send.
 */
export async function resolveEscrowSponsorship(
  input: EscrowSponsorshipInput,
): Promise<SponsorshipDecision & { circleId: string | null }> {
  // Nothing to resolve from: fail before spending an RPC round-trip on a
  // getObject('') that can only miss.
  if (!input.circleId && !input.escrowId) {
    return { sponsor: false, reason: 'no_circle_id', circleId: null };
  }

  // Failing closed is the policy: an unreadable chain never enables a spend,
  // so the member pays their own gas (the client falls back silently and the
  // transaction is otherwise unchanged). The reason only keeps the logs
  // honest: an outage is not a circle without an id.
  let circleId = input.circleId ?? null;
  if (!circleId) {
    try {
      circleId = await circleIdForEscrow(input.escrowId, input.network);
    } catch (err) {
      console.error('[gas-sponsorship] escrow lookup failed; not sponsoring', err);
      return { sponsor: false, reason: 'escrow_lookup_failed', circleId: null };
    }
  }
  if (!circleId) {
    return { sponsor: false, reason: 'no_circle_id', circleId: null };
  }

  let adminAddress: string | null = null;
  try {
    adminAddress = await fetchCircleAdminAddress(circleId, input.network);
  } catch (err) {
    console.error('[gas-sponsorship] admin lookup failed; not sponsoring', err);
    return { sponsor: false, reason: 'admin_lookup_failed', circleId };
  }

  // Money back on testnet does not depend on the admin's plan, so billing is
  // not asked: a billing outage must not make a member pay to get their own
  // money back. The admin read above still runs, and must find one: it is
  // what proves the billed id is a real circle, so usage is attributed to it.
  // A shared goal has no circle: its own pool id arrives here, and the pool's
  // `admin` field answers the same read (goal-sponsorship.ts).
  const premiumRequired = requiresPremiumAdmin(input.sponsorshipClass, input.network);
  if (!premiumRequired && !adminAddress) {
    return { sponsor: false, reason: 'no_circle_admin', circleId };
  }
  const adminIsPremium = premiumRequired ? await isAdminPremium(adminAddress) : false;

  const decision = await shouldSponsor({
    sub: input.sub,
    adminIsPremium,
    usesGasCoinForValue: input.usesGasCoinForValue ?? false,
    packageId: input.packageId,
    sponsorshipClass: input.sponsorshipClass,
    network: input.network,
  });

  return { ...decision, circleId };
}
