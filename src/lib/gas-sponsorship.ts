// gas-sponsorship.ts — server-side policy + metering for Enoki-sponsored
// gas on njangi member actions.
//
// WHY THIS EXISTS
// A brand-new zkLogin user who funds their wallet by withdrawing USDC from a
// centralized exchange holds ZERO SUI and therefore cannot pay gas for any
// Move call — not even the swap that would get them SUI. That bricks the whole
// "just transfer from your exchange" onboarding. The fix is to let the app
// sponsor gas for the core member actions so holding SUI is never a
// precondition to participate.
//
// WHO PAYS
// Two rules, chosen by what the transaction does (sponsorship-class.ts):
//   - Money coming BACK to a member (collecting a payout, shares refunded,
//     a security deposit returned, and the stop, votes and recovery that
//     release deposits): sponsored in EVERY circle, whatever the
//     organizer's plan (founder's decision, 2026-12-08 and 2026-12-27), so a
//     member funded only with USDC can always get their money out.
//   - Everything else (deposits, shares, round opens, …) is a
//     PREMIUM benefit funded by the circle ADMIN's subscription: if the
//     circle's on-chain admin holds a premium entitlement, that circle's
//     members transact gas-free.
// Both rules hold on testnet and mainnet, inside the fair-use caps below.
// Anything not sponsored falls back to self-paid gas: nothing is ever *blocked*, it just
// costs the member the small Sui network fee. The fund-flow itself
// (contribute/claim/withdraw/recover) is NEVER paywalled; sponsorship only
// removes friction.
//
// SAFETY MODEL
//   1. Feature flag GAS_SPONSORSHIP_ENABLED must be "true".
//   2. Enoki `allowedMoveCallTargets` is pinned to this package's entry
//      functions only, so a griefer cannot make us sponsor arbitrary calls.
//   3. Per-user (per zkLogin sub) daily caps + a global monthly cap bound the
//      blast radius of abuse and runaway cost.
//   4. SUI-denominated contributions are NEVER sponsored: that path splits the
//      contribution amount from `txb.gas` (payment-coin-builder.ts), and under
//      sponsorship `txb.gas` is the SPONSOR's coin — sponsoring it would pay
//      the contribution out of our pocket. Only owned-Coin (USDC/stable) paths
//      are sponsorable, which is exactly the zero-SUI user we care about.
//   5. Any sponsorship failure is non-fatal: callers fall back to self-paid
//      gas so a sponsor outage never stops a member from transacting.
//
// OPERATOR PRE-REQS before flipping GAS_SPONSORSHIP_ENABLED=true:
//   - Rotate the previously-leaked NEXT_PUBLIC_ENOKI_* key and use the
//     server-only ENOKI_API_KEY_{TESTNET,MAINNET} (it can now spend a gas
//     budget, so a leak is a spend vector).
//   - In the Enoki dev portal: allowlist this package's move-call targets,
//     set a monthly gas budget cap, and enable only the intended network.

import { getSharedPgPool, isPostgresConfigured } from './pg-pool';
import { requiresPremiumAdmin, type SponsorshipClass } from './sponsorship-class';

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

export function isGasSponsorshipEnabled(): boolean {
  return (process.env.GAS_SPONSORSHIP_ENABLED || 'false').toLowerCase() === 'true';
}

/** Max sponsored transactions per zkLogin subject per rolling 24h. */
export function perUserDailyCap(): number {
  const raw = Number(process.env.GAS_SPONSORSHIP_DAILY_CAP_PER_USER);
  return Number.isFinite(raw) && raw > 0 ? Math.trunc(raw) : 30;
}

/** Max sponsored transactions across ALL users per calendar month. */
export function globalMonthlyCap(): number {
  const raw = Number(process.env.GAS_SPONSORSHIP_MONTHLY_CAP_GLOBAL);
  return Number.isFinite(raw) && raw > 0 ? Math.trunc(raw) : 100_000;
}

// The njangi entry functions we are willing to sponsor. Fully-qualified
// targets are built per-network from the active package id. Native
// splitCoins/mergeCoins are TransactionBlock *commands*, not MoveCalls, so
// they are unaffected by this allowlist — only actual move calls are gated.
//
// Format: `${module}::${function}` (generic type params are NOT part of the
// Enoki target string). Deliberately EXCLUDES swap/Cetus targets — sponsored
// swaps widen the abuse surface and the swap path always has SUI anyway.
export const SPONSORABLE_MOVE_FUNCTIONS: readonly string[] = Object.freeze([
  // Cycle escrow — the money path a zero-SUI member must reach.
  'njangi_cycle_escrow::contribute',
  'njangi_cycle_escrow::contribute_with_attestation',
  // v1.1 timed twins (flag-gated client-side; listing them before the
  // publish is harmless — Enoki refuses unknown targets anyway).
  'njangi_cycle_escrow::contribute_timed',
  'njangi_cycle_escrow::contribute_timed_with_attestation',
  'njangi_cycle_escrow::finalize_and_redeem',
  'njangi_cycle_escrow::finalize_and_redeem_with_attestation',
  // Collect on a round someone else already finalized (#81): the recipient
  // redeems the Claim<T> in their own wallet. redeem_claim asserts that the
  // sender IS the claim's recipient and consumes an owned Claim only they
  // can pass in; `recipient` is a read the PTB uses as the transfer target.
  // Neither lets a sponsored caller move funds they could not move
  // themselves. Both are needed: Enoki rejects the whole PTB if any one
  // target is unlisted.
  'njangi_cycle_escrow::recipient',
  'njangi_cycle_escrow::redeem_claim',
  'njangi_cycle_escrow::advance_circle_after_claim',
  // A round whose payout went uncollected past its claim window: sends each
  // recorded contribution back to the member who paid it, and to nobody
  // else. Permissionless, so a gas-less member is never stuck waiting on
  // someone holding SUI to get their share back.
  'njangi_cycle_escrow::refund_expired_claim',
  // A round that never filled, past its due date plus the 7-day grace (or in
  // a circle whose recovery vote stopped it, the `_for_recovery` twin, which
  // only adds a read of the circle's recovery state): sends each recorded
  // share back to the member who paid it, and to nobody else. Permissionless
  // like the refund above, moves no coin the caller could not move, and
  // takes no gas coin, so the gas-coin rule is untouched.
  'njangi_cycle_escrow::cancel_unfinalized_escrow',
  'njangi_cycle_escrow::cancel_unfinalized_escrow_for_recovery',
  'njangi_cycle_escrow::open_cycle_stable',
  'njangi_cycle_escrow::open_cycle_stable_with_gate',
  'njangi_cycle_escrow::open_cycle_stable_indexed',
  'njangi_cycle_escrow::open_cycle_stable_indexed_with_gate',
  // The same opens for a circle that settles in SUI. They differ from the
  // stable ones above only in how the share is computed (SUI MIST rather
  // than USD cents); they mint the round's escrow and move no coins. An
  // open never draws on the gas coin, so the SUI rule for shares does not
  // apply to it.
  'njangi_cycle_escrow::open_cycle',
  'njangi_cycle_escrow::open_cycle_with_gate',
  'njangi_cycle_escrow::open_cycle_indexed',
  'njangi_cycle_escrow::open_cycle_indexed_with_gate',
  // Chained ahead of a re-open when the previous round's escrow was
  // refunded or abandoned (buildOpenCycleTx). Permissionless and
  // fact-checked on chain: it clears the round marker only for an escrow
  // that can no longer pay out, and moves no coins.
  'njangi_cycle_escrow::release_open_round',
  // Membership + recovery so a gas-less member is never trapped.
  'njangi_circles::member_deposit_security_deposit',
  // Confirming a migrated circle's recorded history moves no funds and is
  // member-initiated, but the circle cannot START until every member has done
  // it — so a gas-less member who could not confirm would block their whole
  // group. It also rides in the same PTB as the deposit above, and Enoki
  // rejects the entire transaction if any single target is unlisted.
  'njangi_circles::acknowledge_migration_state',
  // The emergency stop that unlocks execute_recovery below: the admin or
  // an active member with a deposit calls it, and only the members
  // snapshotted on the proposal can vote, once each. Neither moves coins.
  'njangi_circles::propose_emergency_stop',
  'njangi_circles::vote_emergency_stop',
  'njangi_circles::execute_recovery',
  'njangi_circles::trigger_auto_release',
  // The admin's "Return Deposit & Remove Member" on a circle that has not
  // started: returns the member's own recorded deposit to them, in the coin
  // it was paid in, and nothing else. Only this v11 removal is listed.
  'njangi_circles::admin_remove_member_asset',
  // v11 (behind NEXT_PUBLIC_V11_ENABLED; listing them before the publish is
  // harmless, Enoki refuses unknown targets). The deposit that joins a circle,
  // the round open/contribute pair, and every refund path, so a gas-less
  // member can join, pay and always get their own deposit back. None of them
  // lets a caller move coins they could not move themselves: deposits and
  // contributions spend the signer's own coin, and refunds pay only the
  // recorded member.
  'njangi_circles::post_security_deposit',
  'njangi_circles::stop_for_recovery',
  'njangi_circles::stop_for_auto_release',
  'njangi_circles::refund_asset',
  'njangi_circles::claim_own_refund',
  'njangi_circles::execute_recovery_asset',
  'njangi_circles::trigger_auto_release_asset',
  // The organizer's planned close between laps (behind
  // NEXT_PUBLIC_CIRCLE_WIND_DOWN_ENABLED). Admin-only, refused while a round
  // is open, moves no coins itself; the client chains refund_asset<T> above
  // so every recorded deposit goes back to its own member in the same
  // transaction.
  'njangi_circles::complete_circle',
  'njangi_cycle_escrow::open_round',
  'njangi_cycle_escrow::open_round_with_gate',
  // The organizer's open chains this after the open (buildOpenCycleTx's
  // restartAwayPeriod), so opening a round restarts the away period. It is
  // admin-only on chain and only resets the circle's own away clock; it
  // moves no coins. Without it here the sponsor would refuse the whole open.
  'njangi_circles::heartbeat_admin_liveness',
  'njangi_cycle_escrow::contribute_round',
  'njangi_cycle_escrow::contribute_round_with_attestation',
  'njangi_cycle_escrow::release_invalid_round',
  // Shared goals: only the ways money leaves a goal. `release` pays the whole
  // pot to the receiver fixed when the goal was opened, `claim_refund` pays
  // the signer their own recorded contribution, and the two cancels move no
  // coins and only open refunds. Opening a goal and chipping in stay unlisted.
  'njangi_goal_pool::release',
  'njangi_goal_pool::claim_refund',
  'njangi_goal_pool::cancel',
  'njangi_goal_pool::cancel_after_deadline',
]);

/**
 * Fully-qualified Enoki `allowedMoveCallTargets` for the given package id.
 * Returns [] when packageId is missing (caller should then decline to sponsor
 * rather than sponsor an unbounded target set).
 */
export function allowedMoveCallTargets(packageId: string | null | undefined): string[] {
  const pkg = (packageId || '').trim();
  if (!pkg) return [];
  return SPONSORABLE_MOVE_FUNCTIONS.map((fn) => `${pkg}::${fn}`);
}

// ---------------------------------------------------------------------------
// Eligibility
// ---------------------------------------------------------------------------

export interface SponsorshipAssessmentInput {
  /** Whether the circle admin (the payer) holds a premium entitlement. */
  adminIsPremium: boolean;
  /**
   * True when the transaction's *value* is drawn from `txb.gas` (SUI-mode
   * contributions). Such transactions must NOT be sponsored — see file header.
   */
  usesGasCoinForValue: boolean;
  /** Active package id; required to pin the move-target allowlist. */
  packageId: string | null | undefined;
  /**
   * What the transaction does, read from its Move calls by
   * judgeSponsorableKind (sponsorship-class.ts), never from a client label.
   * Missing means the stricter rule: the admin's Premium decides.
   */
  sponsorshipClass?: SponsorshipClass;
  /**
   * The active network. Money back is sponsored in every circle on testnet
   * and mainnet; missing means the stricter rule.
   */
  network?: string | null;
}

export interface SponsorshipDecision {
  sponsor: boolean;
  reason: string;
}

/**
 * Pure policy check (no I/O). Cap enforcement is a separate async step so this
 * stays trivially testable. Order matters: cheapest / most-common declines
 * first.
 */
export function assessSponsorship(input: SponsorshipAssessmentInput): SponsorshipDecision {
  if (!isGasSponsorshipEnabled()) {
    return { sponsor: false, reason: 'disabled' };
  }
  if (input.usesGasCoinForValue) {
    return { sponsor: false, reason: 'sui_value_from_gas_coin' };
  }
  // Money back is sponsored whatever the admin's plan; every other
  // transaction needs a Premium admin.
  if (!input.adminIsPremium && requiresPremiumAdmin(input.sponsorshipClass, input.network)) {
    return { sponsor: false, reason: 'admin_not_premium' };
  }
  if (allowedMoveCallTargets(input.packageId).length === 0) {
    return { sponsor: false, reason: 'no_package_id' };
  }
  return { sponsor: true, reason: 'eligible' };
}

// ---------------------------------------------------------------------------
// Metering (Postgres; degrades to allow when the DB is absent)
// ---------------------------------------------------------------------------

export interface UsageCounts {
  userToday: number;
  globalThisMonth: number;
}

/**
 * Reads current sponsorship usage. If Postgres is not configured we return
 * zeros and let the transaction proceed sponsored — metering is a cost guard,
 * not a security control, and failing closed here would break onboarding on a
 * misconfigured deploy. (The Enoki portal budget cap is the hard backstop.)
 */
export async function getSponsorshipUsage(sub: string): Promise<UsageCounts | null> {
  if (!isPostgresConfigured()) {
    return { userToday: 0, globalThisMonth: 0 };
  }
  try {
    const pool = getSharedPgPool();
    // Unexpired reservations count too. Enoki has already committed a gas coin
    // for a prepared transaction, so counting only completed ones would let a
    // caller loop prepare-without-execute and burn quota against caps that
    // never move.
    const [userRes, globalRes] = await Promise.all([
      pool.query<{ n: string }>(
        `SELECT (
           (SELECT COUNT(*) FROM gas_sponsorship_usage
             WHERE zklogin_sub = $1 AND sponsored_at > NOW() - INTERVAL '24 hours')
           +
           (SELECT COUNT(*) FROM gas_sponsorship_pending
             WHERE zklogin_sub = $1 AND expires_at > NOW())
         )::text AS n`,
        [sub],
      ),
      pool.query<{ n: string }>(
        `SELECT (
           (SELECT COUNT(*) FROM gas_sponsorship_usage
             WHERE sponsored_at >= date_trunc('month', NOW()))
           +
           (SELECT COUNT(*) FROM gas_sponsorship_pending
             WHERE expires_at > NOW())
         )::text AS n`,
      ),
    ]);
    return {
      userToday: Number(userRes.rows[0]?.n ?? '0'),
      globalThisMonth: Number(globalRes.rows[0]?.n ?? '0'),
    };
  } catch (err) {
    // Deliberately NOT failing open. Once prepare requires a working
    // reservation (it must, or Enoki commits gas coins that nothing records),
    // a DB outage fails the reservation seconds later anyway — allowing here
    // only buys a burned Enoki call and an unmetered spend.
    console.error('[gas-sponsorship] usage read failed; declining', err);
    return null;
  }
}

/** How long a prepared-but-unexecuted sponsorship holds a slot. */
export const PENDING_SPONSORSHIP_TTL_MS = 5 * 60 * 1000;

/**
 * Reserve a sponsorship slot for a prepared-but-unsigned transaction.
 *
 * The two-call protocol means a caller can request sponsorship and simply
 * never come back to execute. Enoki has already committed a gas coin at that
 * point, but `gas_sponsorship_usage` only records completed transactions — so
 * without this, repeated prepares burn real quota while every cap still reads
 * zero. Reservations are counted alongside usage and expire on their own, so
 * an abandoned prepare costs one slot for TTL rather than forever.
 */
export async function reservePendingSponsorship(args: {
  digest: string;
  sub: string;
  userAddress: string;
  circleId?: string | null;
  action: string;
}): Promise<boolean> {
  if (!isPostgresConfigured()) return false;
  try {
    const pool = getSharedPgPool();
    // The caps are enforced HERE, in the same statement that takes the slot,
    // not by the earlier read in shouldSponsor. That read happens before Enoki
    // is called and is a useful early-out, but it is a separate round trip:
    // N concurrent prepares all observe the same count, all pass, and all
    // reserve. Re-checking inside the INSERT closes that window, because
    // Postgres evaluates the SELECT and the write atomically.
    //
    // INSERT ... SELECT with a WHERE that fails yields rowCount 0, which the
    // caller already treats as "slot not held" and declines on.
    const result = await pool.query(
      `INSERT INTO gas_sponsorship_pending
         (digest, zklogin_sub, user_address, circle_id, action, expires_at)
       SELECT $1, $2, $3, $4, $5, NOW() + ($6 || ' milliseconds')::interval
       WHERE (
               (SELECT COUNT(*) FROM gas_sponsorship_usage
                 WHERE zklogin_sub = $2 AND sponsored_at > NOW() - INTERVAL '24 hours')
               +
               (SELECT COUNT(*) FROM gas_sponsorship_pending
                 WHERE zklogin_sub = $2 AND expires_at > NOW())
             ) < $7
         AND (
               (SELECT COUNT(*) FROM gas_sponsorship_usage
                 WHERE sponsored_at >= date_trunc('month', NOW()))
               +
               (SELECT COUNT(*) FROM gas_sponsorship_pending
                 WHERE expires_at > NOW())
             ) < $8
       ON CONFLICT (digest) DO NOTHING`,
      [
        args.digest,
        args.sub,
        args.userAddress,
        args.circleId ?? null,
        args.action,
        String(PENDING_SPONSORSHIP_TTL_MS),
        perUserDailyCap(),
        globalMonthlyCap(),
      ],
    );
    // rowCount 0 means either the digest was already reserved or a cap was
    // reached between shouldSponsor and here. Both mean this call does not
    // hold the slot, and neither may be reported as a successful reservation.
    return (result.rowCount ?? 0) > 0;
  } catch (err) {
    console.error('[gas-sponsorship] pending reservation failed; declining', err);
    return false;
  }
}

/**
 * Claims a reservation, returning the attribution recorded at prepare time.
 *
 * Execute deliberately trusts this row rather than anything in the request
 * body: the caller supplies only a digest and a signature, so usage is
 * attributed to whoever actually passed the policy check, and a digest can be
 * claimed at most once.
 */
export async function claimPendingSponsorship(digest: string): Promise<{
  sub: string;
  userAddress: string;
  circleId: string | null;
  action: string;
} | null> {
  if (!isPostgresConfigured()) return null;
  try {
    const pool = getSharedPgPool();
    const res = await pool.query<{
      zklogin_sub: string;
      user_address: string;
      circle_id: string | null;
      action: string;
    }>(
      `DELETE FROM gas_sponsorship_pending
        WHERE digest = $1 AND expires_at > NOW()
        RETURNING zklogin_sub, user_address, circle_id, action`,
      [digest],
    );
    const row = res.rows[0];
    if (!row) return null;
    return {
      sub: row.zklogin_sub,
      userAddress: row.user_address,
      circleId: row.circle_id,
      action: row.action,
    };
  } catch (err) {
    console.error('[gas-sponsorship] pending claim failed', err);
    return null;
  }
}

/** Opportunistic GC so abandoned reservations cannot accumulate. */
export async function purgeExpiredSponsorships(): Promise<void> {
  if (!isPostgresConfigured()) return;
  try {
    await getSharedPgPool().query(
      `DELETE FROM gas_sponsorship_pending WHERE expires_at <= NOW()`,
    );
  } catch {
    // Best effort — expired rows are already excluded from every read.
  }
}

/**
 * Combines the pure policy decision with a cap CHECK. Returns the go/no-go the
 * caller uses to choose the sponsored vs self-paid path.
 *
 * Note the asymmetry: this read runs before Enoki is called, so it is what
 * stops an over-cap request from costing a gas coin — but it is not where the
 * cap is enforced. Two prepares racing here both see the same count and both
 * pass. Enforcement lives in reservePendingSponsorship, whose INSERT re-checks
 * the caps in the same statement that takes the slot.
 */
export async function shouldSponsor(
  input: SponsorshipAssessmentInput & { sub: string },
): Promise<SponsorshipDecision> {
  const base = assessSponsorship(input);
  if (!base.sponsor) return base;

  const usage = await getSponsorshipUsage(input.sub);
  if (!usage) {
    return { sponsor: false, reason: 'usage_unavailable' };
  }
  if (usage.userToday >= perUserDailyCap()) {
    return { sponsor: false, reason: 'user_daily_cap' };
  }
  if (usage.globalThisMonth >= globalMonthlyCap()) {
    return { sponsor: false, reason: 'global_monthly_cap' };
  }
  return { sponsor: true, reason: 'eligible' };
}

/**
 * Records one successful sponsored transaction for metering. Best-effort:
 * a logging failure must never fail the (already-executed) transaction.
 */
export async function recordSponsoredUsage(args: {
  sub: string;
  userAddress: string;
  circleId?: string | null;
  action: string;
  digest: string;
}): Promise<void> {
  if (!isPostgresConfigured()) return;
  try {
    const pool = getSharedPgPool();
    await pool.query(
      `INSERT INTO gas_sponsorship_usage
         (zklogin_sub, user_address, circle_id, action, tx_digest)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (tx_digest) DO NOTHING`,
      [args.sub, args.userAddress, args.circleId ?? null, args.action, args.digest],
    );
  } catch (err) {
    console.error('[gas-sponsorship] usage write failed (non-fatal)', err);
  }
}
