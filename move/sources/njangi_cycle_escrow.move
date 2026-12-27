module njangi::njangi_cycle_escrow {
    use sui::balance::{Self, Balance};
    use sui::clock::{Self, Clock};
    use sui::coin::{Self, Coin};
    use sui::event;
    use sui::table::{Self, Table};
    use sui::dynamic_field as df;
    use std::ascii;
    use std::type_name;

    use njangi::njangi_circles::{Self as circles, Circle};
    use njangi::njangi_circle_config as config;
    use njangi::njangi_compliance::{Self as compliance, ComplianceAttestation, ComplianceConfig};
    use njangi::njangi_price_validator::{Self as price_validator, AssetRegistry};

    // ----------------------------------------------------------
    // Phase 2 per-cycle escrow primitive.
    //
    // The original `njangi_payments::contribute` + `trigger_payout` flow
    // pushes funds into a shared `CustodyWallet` and then routes payouts
    // back out via package-internal helpers. That design works, but it
    // leaves the wallet (and its package-trusted neighbors) on the trust
    // path of every member contribution.
    //
    // This module adds an alternate flow per the audit's recommended
    // end state: each cycle gets its own short-lived `CycleEscrow<T>`
    // shared object with a frozen `CycleSnapshot` (members, recipient,
    // amount, asset type, due time). Members contribute exactly the
    // snapshot's contribution amount; once everyone has contributed, any
    // address may finalize the cycle, which mints an owned `Claim<T>`
    // for the predetermined recipient. Only the recipient can redeem the
    // claim, and they redeem the entire balance directly into a `Coin<T>`.
    // They can also collect a finalized cycle without the claim
    // (`finalize_and_redeem`), from the escrow's own record of it.
    // No admin discretion exists at any point in the lifecycle; no other
    // module can pull funds out of the escrow.
    //
    // Phase 2 ships this as an additive module; the legacy contribute /
    // trigger_payout / claim_payout flow continues to work unchanged so
    // we can migrate frontends gradually.
    // ----------------------------------------------------------

    // Error codes (200+ to avoid collisions with sibling modules)
    const E_NOT_MEMBER: u64 = 200;
    const E_ALREADY_CONTRIBUTED: u64 = 201;
    const E_BAD_AMOUNT: u64 = 202;
    const E_NOT_FULLY_FUNDED: u64 = 204;
    const E_ALREADY_FINALIZED: u64 = 205;
    const E_ALREADY_CLAIMED: u64 = 206;
    const E_NOT_RECIPIENT: u64 = 207;
    const E_WRONG_ASSET_TYPE: u64 = 209;
    const E_CYCLE_MISMATCH: u64 = 210;
    const E_CLAIM_EXPIRED: u64 = 211;
    const E_RECIPIENT_NOT_FOUND: u64 = 212;
    const E_NO_REQUIRED_CONTRIBUTORS: u64 = 213;
    const E_INVALID_CONTRIBUTION_AMOUNT: u64 = 214;
    const E_RECIPIENT_NOT_MEMBER: u64 = 215;
    const E_COMPLIANCE_ATTESTATION_REQUIRED: u64 = 216;
    const E_COMPLIANCE_ATTESTATION_INVALID: u64 = 217;
    const E_RECIPIENT_CANNOT_CONTRIBUTE: u64 = 218;
    const E_INVALID_DECIMALS: u64 = 219;
    const E_NOT_CLAIMED: u64 = 220;
    const E_ALREADY_ADVANCED: u64 = 221;
    const E_NOT_FINALIZED: u64 = 222;
    const E_CLAIM_NOT_EXPIRED: u64 = 223;
    const E_CANCEL_TOO_EARLY: u64 = 224;
    const E_NOTHING_TO_REFUND: u64 = 225;
    const E_ESCROW_REFUNDED: u64 = 226;
    const E_CIRCLE_NOT_IN_RECOVERY: u64 = 227;
    const E_AMOUNT_OVERFLOW: u64 = 228;
    // Granular attestation-gate failures (June 2026 audit fix) so the
    // frontend can tell members exactly why a pass was rejected.
    const E_ATTESTATION_WRONG_ISSUER: u64 = 229;
    const E_ATTESTATION_REVOKED: u64 = 230;
    const E_ATTESTATION_EXPIRED: u64 = 231;
    // The supplied ComplianceConfig is not the exact config object this
    // escrow pinned at open time (June 2026 adversarial-review repair:
    // the gate must not trust whatever config the caller's PTB supplies).
    const E_COMPLIANCE_CONFIG_MISMATCH: u64 = 232;
    // A gated escrow cannot be opened without a config pin to enforce.
    const E_COMPLIANCE_CONFIG_NOT_PINNED: u64 = 233;
    // Duplicate-open guard (Circle Record v1.2): the circle's open-round
    // marker already names a live escrow for this exact round — same cycle
    // number, same scheduled recipient. Production 2026-08-30 minted two
    // escrows for one round 34s apart and split the members across them.
    const E_ROUND_ALREADY_OPEN: u64 = 234;
    // `release_open_round` refused: the escrow can still collect a payout
    // (not refunded, and not an empty escrow past its cancel window), so
    // releasing its round would invite exactly the duplicate above.
    const E_ROUND_STILL_OPEN: u64 = 235;
    // v11 round guard: rounds open only on a running circle. A paused
    // circle's rotation pointer still sits on the member just paid.
    const E_CIRCLE_NOT_ACTIVE: u64 = 236;
    const E_CIRCLE_PAUSED: u64 = 237;
    // v11: the round's coin is not the circle's pinned settlement asset.
    const E_ASSET_NOT_ALLOWED: u64 = 239;
    // v11: the escrow is not a valid round under the circle's pinned terms.
    const E_ROUND_NOT_VALIDATED: u64 = 240;
    // v11: the escrow is not the circle's current round.
    const E_ROUND_NOT_CURRENT: u64 = 241;
    // v11: `release_invalid_round` refused — the round is valid.
    const E_ROUND_STILL_VALID: u64 = 242;
    // v11: caller-supplied decimals differ from the circle's pinned decimals.
    const E_DECIMALS_MISMATCH: u64 = 243;
    // A member with a seat has no security deposit in the circle.
    const E_SEAT_WITHOUT_DEPOSIT: u64 = 244;
    // Mirrors njangi_circles::E_POLICY_MISSING (83).
    const E_POLICY_MISSING: u64 = 83;

    const CLAIM_WINDOW_MS: u64 = 30 * 24 * 60 * 60 * 1000; // 30 days
    /// Grace period after the cycle's snapshot due date before anyone may
    /// cancel an unfinalized escrow and refund the recorded contributors.
    /// Long enough for slow contributors / a late finalize; short enough
    /// that a stalled cycle doesn't strand funds for long.
    const CANCEL_GRACE_MS: u64 = 7 * 24 * 60 * 60 * 1000; // 7 days
    /// Floor on a round's due date, counted from the moment it opens. The
    /// circle's scheduled due date advances by (cycle length ÷ members)
    /// within a lap and is NOT refreshed when the organizer opens a round,
    /// so a round opened on the "every month" rhythm the app promises can
    /// carry a due date already weeks in the past — and `cancel_unfinalized_escrow`
    /// would let anyone refund it the moment the first share landed. Every
    /// round therefore gets at least this long to fill before its cancel
    /// window (due + CANCEL_GRACE_MS) can open; a scheduled due date further
    /// out than this still wins.
    const MIN_ROUND_WINDOW_MS: u64 = 7 * 24 * 60 * 60 * 1000; // 7 days
    const MAX_U64: u64 = 0xFFFF_FFFF_FFFF_FFFF;
    /// Upper bound for caller-supplied stablecoin decimals. No real coin
    /// uses more than 18; bounding it keeps pow10 trivially overflow-safe.
    const MAX_STABLE_DECIMALS: u8 = 18;

    public struct CycleSnapshot has store, copy, drop {
        cycle_no: u64,
        recipient: address,
        members: vector<address>,
        required_contributors: u64,
        contribution_amount: u64,
        asset_type: vector<u8>,
        due_at_ms: u64,
        opened_at_ms: u64,
    }

    /// Dynamic-field key for a member's contribution timestamp on the
    /// escrow's UID (Circle Record v1.1). Written only by the *_timed
    /// contribute paths; absent for contributions made through the
    /// original entry points, so readers must treat "no timestamp" as
    /// "not recorded", never as "not contributed" — the `contributed`
    /// table remains the authority on THAT question.
    public struct ContributionTimeKey has copy, drop, store { member: address }

    /// v11: present on every escrow opened by v11 code for a circle with
    /// pinned asset terms; the value is the terms' `set_at_ms`. The open
    /// that writes it has checked the running/paused guard, the coin and
    /// the amount against those terms. Escrows of such a circle opened
    /// after the terms were pinned WITHOUT it are not valid rounds
    /// (`is_valid_round`).
    public struct RoundTermsKey has copy, drop, store {}

    public struct CycleEscrow<phantom T> has key {
        id: UID,
        circle_id: ID,
        snapshot: CycleSnapshot,
        contributed: Table<address, bool>,
        contributors_count: u64,
        balance: Balance<T>,
        finalized: bool,
        claimed: bool,
        /// Phase 7 compliance gate. When true, contribute/finalize paths
        /// must receive a non-revoked, non-expired ComplianceAttestation
        /// owned by the caller. The flag is set at open time so existing
        /// escrows opened before the gate flipped on continue to work.
        requires_attestation: bool,
        /// Object id of the ONLY ComplianceConfig the gated paths accept
        /// (June 2026 adversarial-review repair). Captured at open time —
        /// from the circle's admin-pinned config for circle-required
        /// gates, or from the opener-presented config for opt-in gates —
        /// so a caller's PTB cannot substitute a stale or fabricated
        /// config. `some` iff `requires_attestation`.
        compliance_config_id: Option<ID>,
        /// Terminal refund flag. Set when either refund path begins
        /// (cancel of an unfinalized escrow, or refund of an expired
        /// claim). Once set: contributions, finalization, and claim
        /// redemption all abort — the escrow can only drain back to the
        /// recorded contributors. This is the authoritative guard that
        /// makes redeem-after-refund impossible.
        refunded: bool,
        /// Mirror of the minted Claim's `expires_at_ms` (0 until
        /// finalized). Stored on the escrow so the expired-claim refund
        /// path does not need the recipient-owned Claim object — the
        /// whole point is that the recipient may be unreachable.
        claim_expires_at_ms: u64,
    }

    /// Abilities are deliberately UNCHANGED (`key, store`).
    ///
    /// Removing `store` would also close the payout-denial grief described on
    /// `finalize`, and more elegantly — a Claim that cannot be transferred
    /// cannot be stranded. But altering a public struct's abilities is an
    /// upgrade-INCOMPATIBLE change in Sui: it would force a fresh publish,
    /// mint a new package id, and orphan every circle on the existing
    /// lineage, since Move type identity is anchored to the original package.
    ///
    /// Stranding users' circles to fix a griefing vector is a bad trade, so
    /// the fix lives in `finalize` instead, where an added assert is
    /// upgrade-compatible.
    public struct Claim<phantom T> has key, store {
        id: UID,
        escrow_id: ID,
        cycle_no: u64,
        recipient: address,
        amount: u64,
        expires_at_ms: u64,
    }

    // ----------------------------------------------------------
    // Events
    // ----------------------------------------------------------
    public struct CycleEscrowOpened has copy, drop {
        circle_id: ID,
        escrow_id: ID,
        cycle_no: u64,
        recipient: address,
        contribution_amount: u64,
        required_contributors: u64,
        asset_type: vector<u8>,
        opened_at_ms: u64,
        /// Whether this escrow's money paths are attestation-gated, and
        /// against which exact ComplianceConfig object (`some` iff gated).
        requires_attestation: bool,
        compliance_config_id: Option<ID>,
    }

    public struct ContributionRecorded has copy, drop {
        escrow_id: ID,
        cycle_no: u64,
        contributor: address,
        amount: u64,
        contributors_so_far: u64,
        total_contributed: u64,
    }

    public struct CycleFinalized has copy, drop {
        escrow_id: ID,
        cycle_no: u64,
        recipient: address,
        amount: u64,
        finalized_by: address,
    }

    public struct ClaimRedeemed has copy, drop {
        escrow_id: ID,
        cycle_no: u64,
        recipient: address,
        amount: u64,
    }

    /// Emitted once when an unfinalized escrow is cancelled (deadline +
    /// grace elapsed, or the circle entered recovery) and refunds begin.
    public struct EscrowCancelled has copy, drop {
        escrow_id: ID,
        circle_id: ID,
        cycle_no: u64,
        contributors: u64,
        total_refund: u64,
        cancelled_at_ms: u64,
    }

    /// Emitted per contributor whenever a recorded contribution is
    /// returned (both the cancel path and the expired-claim path).
    public struct ContributionRefunded has copy, drop {
        escrow_id: ID,
        cycle_no: u64,
        contributor: address,
        amount: u64,
    }

    /// Emitted once when a finalized-but-never-redeemed escrow starts
    /// refunding contributors after the claim window expired.
    public struct ExpiredClaimRefunded has copy, drop {
        escrow_id: ID,
        circle_id: ID,
        cycle_no: u64,
        recipient: address,
        contributors: u64,
        total_refund: u64,
        refunded_at_ms: u64,
    }

    // ----------------------------------------------------------
    // Public entrypoints
    // ----------------------------------------------------------

    /// Opens a new per-cycle escrow that anchors the rotation snapshot.
    /// The contribution amount, member set, and recipient are all locked
    /// at open-time so subsequent contributions can be checked against an
    /// immutable target. The escrow is created and shared in a single call.
    ///
    /// This uses the circle's raw `contribution_amount`, which is denominated
    /// in SUI MIST (9 decimals). Use it for SUI-settled circles. For circles
    /// that settle in a USD-pegged stablecoin (e.g. USDC), use
    /// `open_cycle_stable` so the on-chain target is derived from the circle's
    /// USD value rather than its SUI amount.
    public fun open_cycle<T>(
        circle: &Circle,
        clock: &Clock,
        ctx: &mut TxContext
    ) {
        let amount = round_amount(circle, option::none());
        let _ = open_cycle_internal<T>(circle, amount, clock, option::none(), ctx);
    }

    /// Phase 7: opens a per-cycle escrow that requires every contributor
    /// and claimant to present a valid `ComplianceAttestation`, validated
    /// against exactly the `ComplianceConfig` presented here (its object
    /// id is pinned on the escrow). Use this in jurisdictions where the
    /// operator must gate on partner-led KYC. Existing non-gated escrows
    /// (opened with `open_cycle`) continue to work when the gate is
    /// toggled on — only newly opened ones enforce. For circles whose
    /// admin enabled `requires_attestation` on-chain, the circle's
    /// admin-pinned config takes precedence over the one presented here.
    public fun open_cycle_with_gate<T>(
        circle: &Circle,
        compliance_config: &ComplianceConfig,
        clock: &Clock,
        ctx: &mut TxContext
    ) {
        let amount = round_amount(circle, option::none());
        let _ = open_cycle_internal<T>(
            circle, amount, clock, option::some(object::id(compliance_config)), ctx
        );
    }

    /// Opens a per-cycle escrow that settles in a USD-pegged stablecoin
    /// `T` (e.g. USDC). Stablecoins peg 1:1 to USD, so the per-member
    /// contribution target is derived from the circle's stored USD value
    /// (`contribution_amount_usd`, in cents) converted to the coin's base
    /// units: `base_units = cents * 10^(stable_decimals - 2)`. For USDC,
    /// `stable_decimals = 6`, so $0.30 (30 cents) becomes 300000 base units.
    /// This keeps the amount trustless — it is read from the circle, not
    /// supplied by the caller.
    public fun open_cycle_stable<T>(
        circle: &Circle,
        stable_decimals: u8,
        clock: &Clock,
        ctx: &mut TxContext
    ) {
        let amount = round_amount(circle, option::some(stable_decimals));
        let _ = open_cycle_internal<T>(circle, amount, clock, option::none(), ctx);
    }

    /// Compliance-gated variant of `open_cycle_stable` (see
    /// `open_cycle_with_gate` for the config-pinning semantics).
    public fun open_cycle_stable_with_gate<T>(
        circle: &Circle,
        compliance_config: &ComplianceConfig,
        stable_decimals: u8,
        clock: &Clock,
        ctx: &mut TxContext
    ) {
        let amount = round_amount(circle, option::some(stable_decimals));
        let _ = open_cycle_internal<T>(
            circle, amount, clock, option::some(object::id(compliance_config)), ctx
        );
    }

    // ----------------------------------------------------------
    // Circle Record v1.1 — indexed opens and timed contributions.
    //
    // Additive entry points only: Sui upgrades forbid changing existing
    // public signatures, so the original opens (immutable &Circle) stay
    // exactly as they are and these *_indexed variants take &mut Circle
    // to also append the new escrow's id to the circle's on-chain
    // history (circles::record_escrow_opened). That single append is
    // what makes past escrows enumerable by object read; without it the
    // only route is an event scan.
    //
    // The frontend switches to these targets behind a flag once the
    // package version carrying them is published; older circles keep
    // working through the original entries indefinitely.
    // ----------------------------------------------------------

    public fun open_cycle_indexed<T>(
        circle: &mut Circle,
        clock: &Clock,
        ctx: &mut TxContext
    ) {
        let amount = round_amount(circle, option::none());
        let escrow_id = open_cycle_internal<T>(circle, amount, clock, option::none(), ctx);
        index_open(circle, escrow_id);
    }

    public fun open_cycle_stable_indexed<T>(
        circle: &mut Circle,
        stable_decimals: u8,
        clock: &Clock,
        ctx: &mut TxContext
    ) {
        let amount = round_amount(circle, option::some(stable_decimals));
        let escrow_id = open_cycle_internal<T>(circle, amount, clock, option::none(), ctx);
        index_open(circle, escrow_id);
    }

    public fun open_cycle_indexed_with_gate<T>(
        circle: &mut Circle,
        compliance_config: &ComplianceConfig,
        clock: &Clock,
        ctx: &mut TxContext
    ) {
        let amount = round_amount(circle, option::none());
        let escrow_id = open_cycle_internal<T>(
            circle, amount, clock, option::some(object::id(compliance_config)), ctx
        );
        index_open(circle, escrow_id);
    }

    public fun open_cycle_stable_indexed_with_gate<T>(
        circle: &mut Circle,
        compliance_config: &ComplianceConfig,
        stable_decimals: u8,
        clock: &Clock,
        ctx: &mut TxContext
    ) {
        let amount = round_amount(circle, option::some(stable_decimals));
        let escrow_id = open_cycle_internal<T>(
            circle, amount, clock, option::some(object::id(compliance_config)), ctx
        );
        index_open(circle, escrow_id);
    }

    /// Everything an indexed open writes to the circle after minting the
    /// escrow: the append-only history entry (v1.1) and the open-round
    /// marker the duplicate-open guard reads (v1.2). One helper so the
    /// four indexed entries cannot drift apart.
    fun index_open(circle: &mut Circle, escrow_id: ID) {
        circles::record_escrow_opened(circle, escrow_id);
        circles::record_round_opened(circle, escrow_id);
    }

    // ----------------------------------------------------------
    // v11 rounds — pinned terms
    //
    // `open_round` / `contribute_round` are the entrypoints for circles
    // with pinned asset terms (njangi_circles::CircleAssetPolicy). The
    // CycleEscrow itself is unchanged: the same snapshot, the same
    // contribute / finalize / redeem / refund rules. v11 adds checks
    // around it — the circle is running, the coin and amount are the
    // pinned ones, and a contribution only lands in the circle's current,
    // valid round.
    // ----------------------------------------------------------

    /// Opens the circle's current round in its pinned settlement asset `T`
    /// (still allowed for settlement in the canonical registry), at the
    /// pinned contribution amount. Indexed like the `*_indexed` opens
    /// (escrow history + open-round marker).
    public fun open_round<T>(
        circle: &mut Circle,
        registry: &AssetRegistry,
        clock: &Clock,
        ctx: &mut TxContext
    ) {
        assert!(circles::has_asset_policy(circle), E_POLICY_MISSING);
        price_validator::assert_usable<T>(registry, price_validator::flag_settlement());
        let amount = round_amount(circle, option::none());
        let escrow_id = open_cycle_internal<T>(circle, amount, clock, option::none(), ctx);
        index_open(circle, escrow_id);
    }

    /// Compliance-gated twin of `open_round` (see `open_cycle_with_gate`).
    public fun open_round_with_gate<T>(
        circle: &mut Circle,
        registry: &AssetRegistry,
        compliance_config: &ComplianceConfig,
        clock: &Clock,
        ctx: &mut TxContext
    ) {
        assert!(circles::has_asset_policy(circle), E_POLICY_MISSING);
        price_validator::assert_usable<T>(registry, price_validator::flag_settlement());
        let amount = round_amount(circle, option::none());
        let escrow_id = open_cycle_internal<T>(
            circle, amount, clock, option::some(object::id(compliance_config)), ctx
        );
        index_open(circle, escrow_id);
    }

    /// Pays the sender's share into `escrow`, which must be the circle's
    /// current and valid round: the circle is running, the escrow belongs
    /// to it and snapshots its current lap and recipient, and (pinned
    /// terms) it was opened under those terms or was already open before
    /// they were pinned, in the pinned coin and amount. Otherwise the same
    /// rules as `contribute_timed`.
    public fun contribute_round<T>(
        circle: &Circle,
        escrow: &mut CycleEscrow<T>,
        payment: Coin<T>,
        clock: &Clock,
        ctx: &mut TxContext
    ) {
        assert!(!escrow.requires_attestation, E_COMPLIANCE_ATTESTATION_REQUIRED);
        assert_current_valid_round(circle, escrow);
        let sender = tx_context::sender(ctx);
        contribute_internal<T>(escrow, payment, ctx);
        record_contribution_time(escrow, sender, clock::timestamp_ms(clock));
    }

    /// Gated twin of `contribute_round` (attestation semantics as in
    /// `contribute_with_attestation`).
    public fun contribute_round_with_attestation<T>(
        circle: &Circle,
        escrow: &mut CycleEscrow<T>,
        payment: Coin<T>,
        attestation: &ComplianceAttestation,
        config: &ComplianceConfig,
        clock: &Clock,
        ctx: &mut TxContext
    ) {
        let sender = tx_context::sender(ctx);
        assert_attestation_valid(
            attestation, config, sender, escrow.compliance_config_id, clock
        );
        assert_current_valid_round(circle, escrow);
        contribute_internal<T>(escrow, payment, ctx);
        record_contribution_time(escrow, sender, clock::timestamp_ms(clock));
    }

    /// Clears the circle's open-round marker when it names `escrow` and the
    /// escrow is not a valid round under the circle's pinned terms (see
    /// `is_valid_round`), so the round can be opened properly. Permissionless
    /// and moves no coins: anyone who paid into such an escrow is refunded
    /// through the usual cancel paths. Idempotent when the marker names
    /// another escrow. Aborts E_ROUND_STILL_VALID for a valid round.
    public fun release_invalid_round<T>(
        circle: &mut Circle,
        escrow: &CycleEscrow<T>,
        _clock: &Clock
    ) {
        assert!(escrow.circle_id == circles::get_id(circle), E_CYCLE_MISMATCH);
        assert!(circles::has_asset_policy(circle), E_POLICY_MISSING);
        assert!(!is_valid_round(circle, escrow), E_ROUND_STILL_VALID);
        circles::clear_open_round(circle, object::uid_to_inner(&escrow.id));
    }

    /// True when `escrow` is a valid round of `circle` under its pinned
    /// terms: opened by v11 under those terms (`RoundTermsKey`), or already
    /// open before they were pinned, AND in the pinned coin at the pinned
    /// amount. Always true for a circle without pinned terms.
    public fun is_valid_round<T>(circle: &Circle, escrow: &CycleEscrow<T>): bool {
        let policy_opt = circles::asset_policy(circle);
        if (option::is_none(&policy_opt)) {
            return true
        };
        let policy = option::borrow(&policy_opt);
        let terms = circles::policy_settlement_terms(policy);
        let tagged = df::exists_with_type<RoundTermsKey, u64>(&escrow.id, RoundTermsKey {});
        let opened_before_terms = escrow.snapshot.opened_at_ms < circles::policy_set_at_ms(policy);
        (tagged || opened_before_terms)
            && escrow.snapshot.asset_type == circles::terms_asset(&terms)
            && escrow.snapshot.contribution_amount == circles::terms_contribution_amount(&terms)
    }

    /// Whether v11 opened this escrow under pinned terms.
    public fun has_round_terms<T>(escrow: &CycleEscrow<T>): bool {
        df::exists_with_type<RoundTermsKey, u64>(&escrow.id, RoundTermsKey {})
    }

    fun assert_current_valid_round<T>(circle: &Circle, escrow: &CycleEscrow<T>) {
        assert!(escrow.circle_id == circles::get_id(circle), E_CYCLE_MISMATCH);
        assert!(circles::is_circle_active(circle), E_CIRCLE_NOT_ACTIVE);
        assert!(!circles::is_paused_after_cycle(circle), E_CIRCLE_PAUSED);
        let recipient = circles::get_next_payout_recipient(circle);
        assert!(
            escrow.snapshot.cycle_no == circles::get_current_cycle(circle)
                && option::is_some(&recipient)
                && *option::borrow(&recipient) == escrow.snapshot.recipient,
            E_ROUND_NOT_CURRENT
        );
        assert!(is_valid_round(circle, escrow), E_ROUND_NOT_VALIDATED);
    }

    /// `contribute`, plus a per-member timestamp so "paid on time" can be
    /// an on-chain fact instead of a guess. The timestamp is written
    /// AFTER contribute_internal's asserts, so a rejected contribution
    /// never leaves a time record behind.
    public fun contribute_timed<T>(
        escrow: &mut CycleEscrow<T>,
        payment: Coin<T>,
        clock: &Clock,
        ctx: &mut TxContext
    ) {
        assert!(!escrow.requires_attestation, E_COMPLIANCE_ATTESTATION_REQUIRED);
        let sender = tx_context::sender(ctx);
        contribute_internal<T>(escrow, payment, ctx);
        record_contribution_time(escrow, sender, clock::timestamp_ms(clock));
    }

    /// Gated twin of `contribute_timed` (see `contribute_with_attestation`
    /// for the attestation semantics).
    public fun contribute_timed_with_attestation<T>(
        escrow: &mut CycleEscrow<T>,
        payment: Coin<T>,
        attestation: &ComplianceAttestation,
        config: &ComplianceConfig,
        clock: &Clock,
        ctx: &mut TxContext
    ) {
        let sender = tx_context::sender(ctx);
        assert_attestation_valid(
            attestation, config, sender, escrow.compliance_config_id, clock
        );
        contribute_internal<T>(escrow, payment, ctx);
        record_contribution_time(escrow, sender, clock::timestamp_ms(clock));
    }

    fun record_contribution_time<T>(
        escrow: &mut CycleEscrow<T>,
        member: address,
        ts_ms: u64
    ) {
        let key = ContributionTimeKey { member };
        // contribute_internal's E_ALREADY_CONTRIBUTED makes a double-write
        // unreachable through the public paths; the exists_ guard is
        // defence in depth so a future caller cannot abort on a duplicate.
        if (df::exists_(&escrow.id, key)) {
            *df::borrow_mut<ContributionTimeKey, u64>(&mut escrow.id, key) = ts_ms;
        } else {
            df::add(&mut escrow.id, key, ts_ms);
        }
    }

    /// When this member's contribution landed, if it went through a
    /// *_timed path. `none` means NOT RECORDED — the `contributed` table,
    /// not this, answers whether they paid at all.
    public fun get_contribution_time<T>(
        escrow: &CycleEscrow<T>,
        member: address
    ): Option<u64> {
        let key = ContributionTimeKey { member };
        if (df::exists_(&escrow.id, key)) {
            option::some(*df::borrow<ContributionTimeKey, u64>(&escrow.id, key))
        } else {
            option::none()
        }
    }

    fun open_cycle_internal<T>(
        circle: &Circle,
        contribution_amount: u64,
        clock: &Clock,
        opener_gate_config_id: Option<ID>,
        ctx: &mut TxContext
    ): ID {
        // v11 round guard. Only a running circle opens rounds: an inactive
        // one has no live rotation, and a paused one (end of a lap) still
        // points at the member who was just paid.
        assert!(circles::is_circle_active(circle), E_CIRCLE_NOT_ACTIVE);
        assert!(!circles::is_paused_after_cycle(circle), E_CIRCLE_PAUSED);
        // v11 pinned terms: the round pays in the circle's settlement asset
        // (the amount came from the same terms, see `round_amount`).
        let policy_opt = circles::asset_policy(circle);
        if (option::is_some(&policy_opt)) {
            assert!(
                canonical_type_bytes<T>() == circles::policy_settlement_asset(option::borrow(&policy_opt)),
                E_ASSET_NOT_ALLOWED
            );
        };

        // Authoritative compliance gate (June 2026 audit fix): the
        // circle-level on-chain flag is OR'd into whatever the caller
        // asked for. Opening a cycle is permissionless, so without this a
        // member could hand-roll the ungated `open_cycle` path and mint
        // an escrow that skips the KYC check the circle promised. Callers
        // can still request a gated escrow for an ungated circle (opt-in
        // tightening, `opener_gate_config_id` set by the *_with_gate
        // wrappers), but never the reverse.
        let circle_requires = circles::requires_attestation(circle);
        let gate_requested = option::is_some(&opener_gate_config_id);
        let requires_attestation = gate_requested || circle_requires;

        // Pin the exact ComplianceConfig object the gated paths will
        // accept (June 2026 adversarial-review repair). For a circle
        // whose admin enabled the requirement on-chain, the pin is the
        // admin's — never the permissionless opener's, who could
        // otherwise pin a config they control. The opener-presented
        // config only applies to opt-in gates on ungated circles.
        let compliance_config_id = if (circle_requires) {
            let pin = circles::pinned_compliance_config_id(circle);
            // set_requires_attestation keeps flag and pin in lockstep,
            // so a required circle always carries a pin; never open a
            // gated escrow that cannot name its config.
            assert!(option::is_some(&pin), E_COMPLIANCE_CONFIG_NOT_PINNED);
            pin
        } else if (gate_requested) {
            opener_gate_config_id
        } else {
            option::none()
        };

        let cycle_no = circles::get_current_cycle(circle);
        let rotation_order = circles::get_rotation_order(circle);
        let recipient_opt = circles::get_next_payout_recipient(circle);
        assert!(option::is_some(&recipient_opt), E_RECIPIENT_NOT_FOUND);
        let recipient = *option::borrow(&recipient_opt);

        // Duplicate-open guard (Circle Record v1.2). The circle's open-round
        // marker names the escrow most recently opened through the indexed
        // entries; while it names THIS round — same cycle number and same
        // scheduled recipient — a second escrow would split the members'
        // contributions across two pots so that neither can fill
        // (production 2026-08-30, circle 0xa3fada…675ed). A marker for an
        // earlier round is stale by construction (the rotation moved on)
        // and does not block. Read-only, so it protects the original
        // `&Circle` opens as well; only the indexed opens can WRITE it,
        // which is why the frontend must build those. The round unlocks
        // through `advance_circle_after_claim` (paid out and rotated) or
        // `release_open_round` (refunded / abandoned) — never by a plain
        // second open.
        let live_round = circles::open_round(circle);
        if (option::is_some(&live_round)) {
            let live = option::borrow(&live_round);
            let same_round = circles::open_round_cycle_no(live) == cycle_no
                && circles::open_round_recipient(live) == recipient;
            assert!(!same_round, E_ROUND_ALREADY_OPEN);
        };

        let members = filter_active_members(&rotation_order);
        let member_count = vector::length(&members);
        // Recipients collect the pot; they don't pay into it. Excluding
        // them from required_contributors makes the finalize gate match
        // reality: a 3-member cycle needs 2 paying members, not 3.
        assert!(member_count >= 2, E_NO_REQUIRED_CONTRIBUTORS);
        let required_contributors = member_count - 1;
        // The recipient should be on the member list — otherwise the cycle
        // can never be finalized to a valid address.
        assert!(is_member(&members, recipient), E_RECIPIENT_NOT_MEMBER);

        // Pinned terms: every seat holds its security deposit, as Start
        // requires. A member admitted between laps joins without one, and the
        // deposit is where the invite list is checked, so without this a
        // round would take money from a member who never passed it.
        if (option::is_some(&policy_opt)) {
            let mut s = 0;
            while (s < member_count) {
                assert!(
                    circles::deposit_held(circle, *vector::borrow(&members, s)) > 0,
                    E_SEAT_WITHOUT_DEPOSIT
                );
                s = s + 1;
            };
        };

        assert!(contribution_amount > 0, E_INVALID_CONTRIBUTION_AMOUNT);

        let asset_type = canonical_type_bytes<T>();
        let opened_at_ms = clock::timestamp_ms(clock);
        // Due date = the circle's scheduled date, floored at open time plus
        // MIN_ROUND_WINDOW_MS (see the constant): a late-opened round must
        // not be born already cancellable.
        let scheduled_due_ms = circles::get_next_payout_time(circle);
        let earliest_due_ms = opened_at_ms + MIN_ROUND_WINDOW_MS;
        let due_at_ms = if (scheduled_due_ms > earliest_due_ms) { scheduled_due_ms } else { earliest_due_ms };
        let circle_id = circles::get_id(circle);

        let snapshot = CycleSnapshot {
            cycle_no,
            recipient,
            members,
            required_contributors,
            contribution_amount,
            asset_type,
            due_at_ms,
            opened_at_ms,
        };

        let mut escrow = CycleEscrow<T> {
            id: object::new(ctx),
            circle_id,
            snapshot,
            contributed: table::new<address, bool>(ctx),
            contributors_count: 0,
            balance: balance::zero<T>(),
            finalized: false,
            claimed: false,
            requires_attestation,
            compliance_config_id,
            refunded: false,
            claim_expires_at_ms: 0,
        };
        // v11: mark the round as opened under the circle's pinned terms.
        if (option::is_some(&policy_opt)) {
            df::add(
                &mut escrow.id,
                RoundTermsKey {},
                circles::policy_set_at_ms(option::borrow(&policy_opt))
            );
        };

        let escrow_id = object::uid_to_inner(&escrow.id);
        let snapshot_asset = escrow.snapshot.asset_type;
        event::emit(CycleEscrowOpened {
            circle_id,
            escrow_id,
            cycle_no,
            recipient,
            contribution_amount,
            required_contributors,
            asset_type: snapshot_asset,
            opened_at_ms,
            requires_attestation,
            compliance_config_id,
        });

        transfer::share_object(escrow);
        escrow_id
    }

    /// Records a member's contribution into the escrow. The amount must
    /// match the snapshot's frozen contribution amount exactly; the asset
    /// type must match the escrow's typed parameter; and each member can
    /// only contribute once per cycle. When the escrow was opened with
    /// the compliance gate, this function aborts — callers must use
    /// `contribute_with_attestation` and present a valid attestation.
    public fun contribute<T>(
        escrow: &mut CycleEscrow<T>,
        payment: Coin<T>,
        ctx: &mut TxContext
    ) {
        assert!(!escrow.requires_attestation, E_COMPLIANCE_ATTESTATION_REQUIRED);
        contribute_internal<T>(escrow, payment, ctx);
    }

    /// Phase 7: gated contribute. The attestation is only inspected
    /// (never taken), so members don't have to give it up when paying
    /// into the pot. `compliance::subject` must match the sender to
    /// prevent a cheap "borrow someone else's pass" attack. The supplied
    /// `ComplianceConfig` must be the EXACT object this escrow pinned at
    /// open time (June 2026 adversarial-review repair — the gate must
    /// not trust whatever config the caller's PTB supplies); it pins the
    /// accepted issuer and carries the revocation registry, so a rogue
    /// cap's attestations and revoked passes both fail here.
    public fun contribute_with_attestation<T>(
        escrow: &mut CycleEscrow<T>,
        payment: Coin<T>,
        attestation: &ComplianceAttestation,
        config: &ComplianceConfig,
        clock: &Clock,
        ctx: &mut TxContext
    ) {
        let sender = tx_context::sender(ctx);
        assert_attestation_valid(
            attestation, config, sender, escrow.compliance_config_id, clock
        );
        contribute_internal<T>(escrow, payment, ctx);
    }

    fun contribute_internal<T>(
        escrow: &mut CycleEscrow<T>,
        payment: Coin<T>,
        ctx: &mut TxContext
    ) {
        assert!(!escrow.finalized, E_ALREADY_FINALIZED);
        assert!(!escrow.refunded, E_ESCROW_REFUNDED);

        let sender = tx_context::sender(ctx);
        assert!(is_member(&escrow.snapshot.members, sender), E_NOT_MEMBER);
        // Recipients collect the pot; they don't pay into it. Blocking this
        // at the protocol layer prevents a misconfigured client (or a
        // member who hand-rolls a PTB) from inflating the contributor count
        // for the cycle they're scheduled to receive.
        assert!(sender != escrow.snapshot.recipient, E_RECIPIENT_CANNOT_CONTRIBUTE);
        assert!(!table::contains(&escrow.contributed, sender), E_ALREADY_CONTRIBUTED);

        let amount = coin::value(&payment);
        assert!(amount == escrow.snapshot.contribution_amount, E_BAD_AMOUNT);

        let asset_type = canonical_type_bytes<T>();
        assert!(asset_type == escrow.snapshot.asset_type, E_WRONG_ASSET_TYPE);

        table::add(&mut escrow.contributed, sender, true);
        escrow.contributors_count = escrow.contributors_count + 1;
        balance::join(&mut escrow.balance, coin::into_balance(payment));

        event::emit(ContributionRecorded {
            escrow_id: object::uid_to_inner(&escrow.id),
            cycle_no: escrow.snapshot.cycle_no,
            contributor: sender,
            amount,
            contributors_so_far: escrow.contributors_count,
            total_contributed: balance::value(&escrow.balance),
        });
    }

    /// Full attestation check for gated money paths, in order:
    ///   0. the supplied config IS the config object pinned on the
    ///      escrow at open time — checked before trusting anything the
    ///      config says, so a caller-supplied stale or fabricated config
    ///      can never vouch for an attestation (June 2026
    ///      adversarial-review repair);
    ///   1. the pass belongs to the sender (no borrowing someone else's);
    ///   2. it was signed by the issuer pinned in the shared config —
    ///      NOT just any AttestorCap holder;
    ///   3. it has not been revoked (registry in the shared config);
    ///   4. it has not expired.
    /// Each failure gets its own abort code for frontend mapping.
    /// `pinned_config_id` is `some` on every gated escrow; `none` only
    /// when a caller voluntarily presents a pass to an ungated escrow,
    /// where the gate carries no authority anyway (the ungated
    /// `contribute` path is open).
    fun assert_attestation_valid(
        attestation: &ComplianceAttestation,
        config: &ComplianceConfig,
        expected_subject: address,
        pinned_config_id: Option<ID>,
        clock: &Clock,
    ) {
        if (option::is_some(&pinned_config_id)) {
            assert!(
                object::id(config) == *option::borrow(&pinned_config_id),
                E_COMPLIANCE_CONFIG_MISMATCH,
            );
        };
        assert!(
            compliance::subject(attestation) == expected_subject,
            E_COMPLIANCE_ATTESTATION_INVALID,
        );
        assert!(
            compliance::issuer(attestation) == compliance::expected_issuer(config),
            E_ATTESTATION_WRONG_ISSUER,
        );
        assert!(
            !compliance::is_revoked_id(config, compliance::attestation_id(attestation)),
            E_ATTESTATION_REVOKED,
        );
        assert!(
            clock::timestamp_ms(clock) <= compliance::expires_at_ms(attestation),
            E_ATTESTATION_EXPIRED,
        );
    }

    /// Finalizes the cycle once every snapshot member has contributed and
    /// transfers a `Claim<T>` to the predetermined recipient. Anyone may
    /// pay the gas — there is no admin discretion in either the call
    /// surface or the return value.
    public fun finalize_to_recipient<T>(
        escrow: &mut CycleEscrow<T>,
        clock: &Clock,
        ctx: &mut TxContext
    ) {
        assert!(!escrow.requires_attestation, E_COMPLIANCE_ATTESTATION_REQUIRED);
        let claim = mint_claim<T>(escrow, clock, ctx);
        let recipient = escrow.snapshot.recipient;
        transfer::transfer(claim, recipient);
    }

    /// Same as `finalize_to_recipient`, but returns the `Claim<T>` to the
    /// caller's PTB instead of transferring it — for atomically finalizing
    /// and redeeming in one tx.
    ///
    /// RECIPIENT-ONLY, unlike `finalize_to_recipient`. `Claim` has `store`,
    /// so a caller who receives one can `public_transfer` it anywhere. While
    /// this was permissionless, any passer-by could finalize a funded cycle
    /// and send the Claim to an address nobody controls: funds not stealable
    /// (`redeem_claim` still checks `sender == recipient`), but the payout
    /// stranded until `refund_expired_claim` returns it to contributors 30
    /// days later — a denial-of-payout for the price of gas.
    ///
    /// This costs nothing in permissionlessness: `finalize_to_recipient` is
    /// still callable by anyone and always delivers to the frozen snapshot
    /// recipient, so a third party can still pay the gas to settle a cycle.
    /// They simply cannot take custody of the claim while doing it.
    public fun finalize<T>(
        escrow: &mut CycleEscrow<T>,
        clock: &Clock,
        ctx: &mut TxContext
    ): Claim<T> {
        assert!(!escrow.requires_attestation, E_COMPLIANCE_ATTESTATION_REQUIRED);
        assert!(tx_context::sender(ctx) == escrow.snapshot.recipient, E_NOT_RECIPIENT);
        mint_claim<T>(escrow, clock, ctx)
    }

    /// Redeems a finalized claim for the underlying coin. Only the
    /// recipient address recorded on the claim may redeem; redemption is
    /// idempotent (the escrow tracks `claimed` so a second redeem aborts).
    public fun redeem_claim<T>(
        escrow: &mut CycleEscrow<T>,
        claim: Claim<T>,
        clock: &Clock,
        ctx: &mut TxContext
    ): Coin<T> {
        let Claim<T> { id, escrow_id, cycle_no, recipient, amount, expires_at_ms } = claim;
        let sender = tx_context::sender(ctx);

        assert!(sender == recipient, E_NOT_RECIPIENT);
        assert!(object::uid_to_inner(&escrow.id) == escrow_id, E_CYCLE_MISMATCH);
        assert!(escrow.snapshot.cycle_no == cycle_no, E_CYCLE_MISMATCH);
        assert!(!escrow.claimed, E_ALREADY_CLAIMED);
        // Authoritative redeem-after-refund guard: once any refund path
        // has started, the pot belongs to the contributors again and the
        // claim is void. Checked before the expiry assert so the abort
        // code is unambiguous.
        assert!(!escrow.refunded, E_ESCROW_REFUNDED);
        assert!(clock::timestamp_ms(clock) <= expires_at_ms, E_CLAIM_EXPIRED);

        escrow.claimed = true;
        object::delete(id);

        let escrow_id_inner = object::uid_to_inner(&escrow.id);
        let payout_balance = balance::split(&mut escrow.balance, amount);
        let payout_coin = coin::from_balance(payout_balance, ctx);
        event::emit(ClaimRedeemed {
            escrow_id: escrow_id_inner,
            cycle_no,
            recipient,
            amount,
        });
        payout_coin
    }

    /// Convenience entry function: the scheduled recipient collects the
    /// round's pot in a single tx, and the coin goes straight to them. Only
    /// callable by the scheduled recipient themselves so it preserves the
    /// pull-only semantics.
    ///
    /// Works whether or not the round is finalized yet. Unfinalized, it
    /// finalizes and redeems. Already finalized (`finalize_to_recipient` is
    /// permissionless, so anyone may have settled the round), it pays out
    /// from the escrow's own record of the claim: the recipient is frozen in
    /// the snapshot, the expiry is mirrored in `claim_expires_at_ms`, and the
    /// pot is the balance. Collecting therefore never depends on where the
    /// transferable `Claim<T>` object is. Either way the escrow ends up
    /// claimed, so that Claim can never be redeemed afterwards
    /// (`E_ALREADY_CLAIMED`) and the pot cannot be paid twice.
    public fun finalize_and_redeem<T>(
        escrow: &mut CycleEscrow<T>,
        clock: &Clock,
        ctx: &mut TxContext
    ) {
        assert!(!escrow.requires_attestation, E_COMPLIANCE_ATTESTATION_REQUIRED);
        finalize_and_redeem_internal<T>(escrow, clock, ctx);
    }

    /// Phase 7: gated finalize + redeem. The recipient must present their
    /// own valid ComplianceAttestation (issuer-pinned + revocation-checked
    /// against the exact config object this escrow pinned at open time).
    /// Combined with the contribute-side gate, this means nobody can pay
    /// into or collect from a compliance-enforced escrow without a
    /// current partner-led KYC check on file.
    public fun finalize_and_redeem_with_attestation<T>(
        escrow: &mut CycleEscrow<T>,
        attestation: &ComplianceAttestation,
        config: &ComplianceConfig,
        clock: &Clock,
        ctx: &mut TxContext
    ) {
        let sender = tx_context::sender(ctx);
        assert_attestation_valid(
            attestation, config, sender, escrow.compliance_config_id, clock
        );
        finalize_and_redeem_internal<T>(escrow, clock, ctx);
    }

    fun finalize_and_redeem_internal<T>(
        escrow: &mut CycleEscrow<T>,
        clock: &Clock,
        ctx: &mut TxContext
    ) {
        let sender = tx_context::sender(ctx);
        assert!(sender == escrow.snapshot.recipient, E_NOT_RECIPIENT);
        let recipient = escrow.snapshot.recipient;
        let coin = if (escrow.finalized) {
            redeem_finalized<T>(escrow, clock, ctx)
        } else {
            let claim = mint_claim_internal<T>(escrow, clock, ctx);
            redeem_claim<T>(escrow, claim, clock, ctx)
        };
        transfer::public_transfer(coin, recipient);
    }

    /// Pays out an already-finalized escrow without its `Claim<T>`, for
    /// `finalize_and_redeem_internal`, which has checked the sender. The
    /// guards are `redeem_claim`'s, in the same order, read off the escrow
    /// instead of the claim. The balance is exactly the amount the claim was
    /// minted for: contributions abort once finalized, and the only other
    /// way out is a refund, which sets `refunded` first.
    fun redeem_finalized<T>(
        escrow: &mut CycleEscrow<T>,
        clock: &Clock,
        ctx: &mut TxContext
    ): Coin<T> {
        assert!(!escrow.claimed, E_ALREADY_CLAIMED);
        assert!(!escrow.refunded, E_ESCROW_REFUNDED);
        assert!(clock::timestamp_ms(clock) <= escrow.claim_expires_at_ms, E_CLAIM_EXPIRED);

        escrow.claimed = true;
        let payout = balance::withdraw_all(&mut escrow.balance);
        event::emit(ClaimRedeemed {
            escrow_id: object::uid_to_inner(&escrow.id),
            cycle_no: escrow.snapshot.cycle_no,
            recipient: escrow.snapshot.recipient,
            amount: balance::value(&payout),
        });
        coin::from_balance(payout, ctx)
    }

    /// Advance the circle's rotation after this escrow's payout has been
    /// collected. Collecting a per-cycle escrow (`finalize_and_redeem`) only
    /// moves the coins and marks the escrow claimed — it does NOT rotate the
    /// circle, so without this call the cycle stalls on the same recipient and
    /// re-opening just snapshots that same recipient again.
    ///
    /// Permissionless: anyone may push a settled round forward (matching the
    /// old permissionless `trigger_payout` semantics). Idempotent and
    /// replay-safe: it only advances while the circle still sits on THIS
    /// escrow's exact round (same cycle number, same current recipient) and
    /// isn't already paused, so a second call — or a stale/foreign escrow —
    /// aborts rather than over-advancing.
    ///
    /// Call it in the same PTB right after `finalize_and_redeem` so the
    /// recipient's collect atomically rotates the circle; or standalone to
    /// recover a circle whose payout was collected before this existed.
    public fun advance_circle_after_claim<T>(
        circle: &mut Circle,
        escrow: &CycleEscrow<T>,
        clock: &Clock,
        _ctx: &mut TxContext,
    ) {
        assert!(escrow.circle_id == circles::get_id(circle), E_CYCLE_MISMATCH);
        assert!(escrow.claimed, E_NOT_CLAIMED);
        // Replay / double-advance guard: the circle must still be on this
        // escrow's round (same cycle, same next recipient) and not yet paused.
        assert!(escrow.snapshot.cycle_no == circles::get_current_cycle(circle), E_ALREADY_ADVANCED);
        assert!(!circles::is_paused_after_cycle(circle), E_ALREADY_ADVANCED);
        let recipient_opt = circles::get_next_payout_recipient(circle);
        assert!(option::is_some(&recipient_opt), E_ALREADY_ADVANCED);
        assert!(*option::borrow(&recipient_opt) == escrow.snapshot.recipient, E_ALREADY_ADVANCED);
        circles::advance_rotation_position_and_cycle(circle, escrow.snapshot.recipient, clock);
        // The round is settled and the circle has moved on: drop the
        // open-round marker so it can never pin the circle to a paid-out
        // escrow (a rotation edit could otherwise bring the same recipient
        // back under the same cycle number and find the round "still
        // open"). No-op for escrows opened through the un-indexed entries.
        circles::clear_open_round(circle, object::uid_to_inner(&escrow.id));
    }

    /// Releases the circle's open-round marker for an escrow that can no
    /// longer pay out, so the SAME round (same cycle, same recipient) can
    /// be opened again. Permissionless and fact-checked: the escrow must
    /// belong to this circle and must be abandoned — refunded through
    /// either refund path, or unfinalized and empty with its cancel window
    /// elapsed (an escrow nobody paid into cannot be cancelled, since
    /// cancel aborts with nothing to refund, yet the round must not stay
    /// pinned to it forever). A live escrow aborts `E_ROUND_STILL_OPEN`.
    ///
    /// Idempotent: a marker that names some other escrow — or no marker at
    /// all — is left untouched and the call succeeds, so a client can
    /// chain it ahead of the re-open in one PTB without first reading the
    /// marker. Settled escrows are not released here: their exit is
    /// `advance_circle_after_claim`, which rotates the circle AND clears
    /// the marker, and releasing a claimed escrow instead would re-offer
    /// the round to the member who was just paid.
    public fun release_open_round<T>(
        circle: &mut Circle,
        escrow: &CycleEscrow<T>,
        clock: &Clock,
    ) {
        assert!(escrow.circle_id == circles::get_id(circle), E_CYCLE_MISMATCH);
        assert!(is_abandoned(escrow, clock), E_ROUND_STILL_OPEN);
        circles::clear_open_round(circle, object::uid_to_inner(&escrow.id));
    }

    /// True when this escrow can no longer collect a payout for its round:
    /// refunds began (cancel of an unfinalized escrow, or an expired
    /// claim), or it never finalized, holds nothing, and its cancel window
    /// (snapshot due date + grace) has opened. Exactly the set of escrows
    /// `release_open_round` accepts; exposed so a client can decide
    /// whether to chain the release before re-opening.
    public fun is_abandoned<T>(escrow: &CycleEscrow<T>, clock: &Clock): bool {
        if (escrow.refunded) {
            return true
        };
        !escrow.finalized
            && escrow.contributors_count == 0
            && balance::value(&escrow.balance) == 0
            && clock::timestamp_ms(clock) >= escrow.snapshot.due_at_ms + CANCEL_GRACE_MS
    }

    // ----------------------------------------------------------
    // Refund paths (audit fix: escrow funds must never be stranded)
    //
    // Both paths are permissionless and deterministic: anyone may pay
    // the gas, and every coin can only ever go back to the exact
    // address that contributed it (recorded in the `contributed`
    // table, all entries equal to the snapshot's contribution amount).
    // Neither path takes a `&Circle`, so a paused, stopped, or
    // recovering circle can never block an escrow refund.
    // ----------------------------------------------------------

    /// Cancels an escrow that never finalized and returns each recorded
    /// contributor their exact recorded contribution. Permissionless,
    /// callable once the cycle's snapshot due date plus a 7-day grace
    /// period has elapsed. Safe to call repeatedly: each call refunds
    /// whatever recorded contributors remain and aborts cleanly with
    /// `E_NOTHING_TO_REFUND` when there is nothing left to process.
    public fun cancel_unfinalized_escrow<T>(
        escrow: &mut CycleEscrow<T>,
        clock: &Clock,
        ctx: &mut TxContext
    ) {
        assert!(!escrow.finalized, E_ALREADY_FINALIZED);
        let now = clock::timestamp_ms(clock);
        assert!(now >= escrow.snapshot.due_at_ms + CANCEL_GRACE_MS, E_CANCEL_TOO_EARLY);
        cancel_internal(escrow, now, ctx);
    }

    /// Recovery wire-in: once the circle's member-voted recovery has
    /// executed (recovery state STOPPED or REFUNDED), an unfinalized
    /// escrow may be cancelled immediately — no need to wait for the
    /// snapshot due date plus grace. Still permissionless and still
    /// only able to send funds back to the recorded contributors; the
    /// recovery vote itself is the member-initiated authorization.
    public fun cancel_unfinalized_escrow_for_recovery<T>(
        escrow: &mut CycleEscrow<T>,
        circle: &Circle,
        clock: &Clock,
        ctx: &mut TxContext
    ) {
        assert!(escrow.circle_id == circles::get_id(circle), E_CYCLE_MISMATCH);
        let state = circles::get_recovery_state(circle);
        assert!(
            state == config::recovery_state_stopped()
                || state == config::recovery_state_refunded(),
            E_CIRCLE_NOT_IN_RECOVERY
        );
        assert!(!escrow.finalized, E_ALREADY_FINALIZED);
        cancel_internal(escrow, clock::timestamp_ms(clock), ctx);
    }

    fun cancel_internal<T>(
        escrow: &mut CycleEscrow<T>,
        now: u64,
        ctx: &mut TxContext
    ) {
        if (!escrow.refunded) {
            escrow.refunded = true;
            event::emit(EscrowCancelled {
                escrow_id: object::uid_to_inner(&escrow.id),
                circle_id: escrow.circle_id,
                cycle_no: escrow.snapshot.cycle_no,
                contributors: escrow.contributors_count,
                total_refund: balance::value(&escrow.balance),
                cancelled_at_ms: now,
            });
        };
        let refunded_count = refund_recorded_contributors(escrow, ctx);
        assert!(refunded_count > 0, E_NOTHING_TO_REFUND);
    }

    /// Refunds a finalized escrow whose `Claim` expired unredeemed (the
    /// recipient never showed up within the 30-day window). Splits the
    /// escrow balance back to the recorded contributors — contributions
    /// are equal amounts, so the division is exact; any defensive
    /// rounding remainder is swept to the last refunded contributor.
    /// Permissionless. Double-spend safety:
    ///   - refund-after-redeem is impossible: `claimed` is asserted false
    ///     here, and redeem sets it true while draining the balance;
    ///   - redeem-after-refund is impossible: this only runs strictly
    ///     after the claim's expiry (redeem aborts `E_CLAIM_EXPIRED`)
    ///     AND it sets `refunded`, which redeem checks explicitly.
    public fun refund_expired_claim<T>(
        escrow: &mut CycleEscrow<T>,
        clock: &Clock,
        ctx: &mut TxContext
    ) {
        assert!(escrow.finalized, E_NOT_FINALIZED);
        assert!(!escrow.claimed, E_ALREADY_CLAIMED);
        let now = clock::timestamp_ms(clock);
        // Strictly after expiry: redeem allows `now <= expires`, refund
        // requires `now > expires` — no timestamp satisfies both.
        assert!(now > escrow.claim_expires_at_ms, E_CLAIM_NOT_EXPIRED);

        if (!escrow.refunded) {
            escrow.refunded = true;
            event::emit(ExpiredClaimRefunded {
                escrow_id: object::uid_to_inner(&escrow.id),
                circle_id: escrow.circle_id,
                cycle_no: escrow.snapshot.cycle_no,
                recipient: escrow.snapshot.recipient,
                contributors: escrow.contributors_count,
                total_refund: balance::value(&escrow.balance),
                refunded_at_ms: now,
            });
        };
        let refunded_count = refund_recorded_contributors(escrow, ctx);
        assert!(refunded_count > 0, E_NOTHING_TO_REFUND);
    }

    /// Returns each remaining recorded contributor their exact recorded
    /// contribution and removes them from the `contributed` table, so
    /// repeated calls are idempotent (already-refunded members are gone
    /// from the table and can never be paid twice). Returns the number
    /// of contributors refunded in this call.
    fun refund_recorded_contributors<T>(
        escrow: &mut CycleEscrow<T>,
        ctx: &mut TxContext
    ): u64 {
        let members = escrow.snapshot.members;
        let per_member = escrow.snapshot.contribution_amount;
        let escrow_id = object::uid_to_inner(&escrow.id);
        let cycle_no = escrow.snapshot.cycle_no;
        let len = vector::length(&members);
        let mut i = 0;
        let mut refunded_count = 0u64;
        let mut last_refunded = @0x0;
        while (i < len) {
            let addr = *vector::borrow(&members, i);
            if (table::contains(&escrow.contributed, addr)) {
                table::remove(&mut escrow.contributed, addr);
                escrow.contributors_count = escrow.contributors_count - 1;
                // Defensive clamp: contributions are recorded at exactly
                // `per_member`, so the balance always covers the refund;
                // never abort mid-drain if an invariant ever broke.
                let available = balance::value(&escrow.balance);
                let refund_amount = if (per_member <= available) { per_member } else { available };
                if (refund_amount > 0) {
                    let refund_balance = balance::split(&mut escrow.balance, refund_amount);
                    transfer::public_transfer(coin::from_balance(refund_balance, ctx), addr);
                };
                event::emit(ContributionRefunded {
                    escrow_id,
                    cycle_no,
                    contributor: addr,
                    amount: refund_amount,
                });
                refunded_count = refunded_count + 1;
                last_refunded = addr;
            };
            i = i + 1;
        };
        // Once no recorded contributor remains, sweep any rounding
        // remainder (none expected: equal contributions divide exactly)
        // to the last refunded contributor so the escrow drains to zero.
        if (refunded_count > 0 && escrow.contributors_count == 0) {
            let remainder = balance::value(&escrow.balance);
            if (remainder > 0) {
                let rem_balance = balance::split(&mut escrow.balance, remainder);
                transfer::public_transfer(coin::from_balance(rem_balance, ctx), last_refunded);
                event::emit(ContributionRefunded {
                    escrow_id,
                    cycle_no,
                    contributor: last_refunded,
                    amount: remainder,
                });
            };
        };
        refunded_count
    }

    // ----------------------------------------------------------
    // Read accessors (used by indexers + frontend)
    // ----------------------------------------------------------
    public fun cycle_no<T>(escrow: &CycleEscrow<T>): u64 { escrow.snapshot.cycle_no }
    public fun circle_id<T>(escrow: &CycleEscrow<T>): ID { escrow.circle_id }
    public fun recipient<T>(escrow: &CycleEscrow<T>): address { escrow.snapshot.recipient }
    public fun contribution_amount<T>(escrow: &CycleEscrow<T>): u64 { escrow.snapshot.contribution_amount }
    public fun required_contributors<T>(escrow: &CycleEscrow<T>): u64 { escrow.snapshot.required_contributors }
    public fun contributor_count<T>(escrow: &CycleEscrow<T>): u64 { escrow.contributors_count }
    public fun total_contributed<T>(escrow: &CycleEscrow<T>): u64 { balance::value(&escrow.balance) }
    public fun is_finalized<T>(escrow: &CycleEscrow<T>): bool { escrow.finalized }
    public fun is_claimed<T>(escrow: &CycleEscrow<T>): bool { escrow.claimed }
    public fun is_refunded<T>(escrow: &CycleEscrow<T>): bool { escrow.refunded }
    public fun claim_expires_at_ms<T>(escrow: &CycleEscrow<T>): u64 { escrow.claim_expires_at_ms }
    public fun due_at_ms<T>(escrow: &CycleEscrow<T>): u64 { escrow.snapshot.due_at_ms }
    public fun opened_at_ms<T>(escrow: &CycleEscrow<T>): u64 { escrow.snapshot.opened_at_ms }
    public fun cancel_grace_ms(): u64 { CANCEL_GRACE_MS }
    public fun claim_window_ms(): u64 { CLAIM_WINDOW_MS }
    public fun requires_attestation<T>(escrow: &CycleEscrow<T>): bool { escrow.requires_attestation }
    public fun pinned_compliance_config_id<T>(escrow: &CycleEscrow<T>): Option<ID> {
        escrow.compliance_config_id
    }
    public fun has_member_contributed<T>(escrow: &CycleEscrow<T>, addr: address): bool {
        table::contains(&escrow.contributed, addr)
    }
    public fun snapshot_asset_type<T>(escrow: &CycleEscrow<T>): vector<u8> {
        escrow.snapshot.asset_type
    }

    // ----------------------------------------------------------
    // Internal helpers
    // ----------------------------------------------------------

    fun mint_claim<T>(
        escrow: &mut CycleEscrow<T>,
        clock: &Clock,
        ctx: &mut TxContext
    ): Claim<T> {
        // Public path enforces the gate one more time for belt-and-braces.
        assert!(!escrow.requires_attestation, E_COMPLIANCE_ATTESTATION_REQUIRED);
        mint_claim_internal<T>(escrow, clock, ctx)
    }

    /// Same as `mint_claim` but skips the requires_attestation check so
    /// gated call paths can run after their own attestation validation.
    fun mint_claim_internal<T>(
        escrow: &mut CycleEscrow<T>,
        clock: &Clock,
        ctx: &mut TxContext
    ): Claim<T> {
        assert!(!escrow.finalized, E_ALREADY_FINALIZED);
        assert!(!escrow.refunded, E_ESCROW_REFUNDED);
        assert!(escrow.contributors_count >= escrow.snapshot.required_contributors, E_NOT_FULLY_FUNDED);
        escrow.finalized = true;

        let amount = balance::value(&escrow.balance);
        let escrow_id = object::uid_to_inner(&escrow.id);
        let cycle_no = escrow.snapshot.cycle_no;
        let recipient = escrow.snapshot.recipient;
        let expires_at_ms = clock::timestamp_ms(clock) + CLAIM_WINDOW_MS;
        // Mirror the claim expiry on the escrow so the expired-claim
        // refund path can run without access to the owned Claim object.
        escrow.claim_expires_at_ms = expires_at_ms;

        event::emit(CycleFinalized {
            escrow_id,
            cycle_no,
            recipient,
            amount,
            finalized_by: tx_context::sender(ctx),
        });

        Claim<T> {
            id: object::new(ctx),
            escrow_id,
            cycle_no,
            recipient,
            amount,
            expires_at_ms,
        }
    }

    fun canonical_type_bytes<T>(): vector<u8> {
        ascii::into_bytes(type_name::into_string(type_name::get<T>()))
    }

    fun pow10(exp: u8): u64 {
        let mut result = 1u64;
        let mut i = 0u8;
        while (i < exp) {
            // Guard every step: 10^20 would silently wrap u64 otherwise.
            assert!(result <= MAX_U64 / 10, E_AMOUNT_OVERFLOW);
            result = result * 10;
            i = i + 1;
        };
        result
    }

    /// Converts the circle's stored USD contribution (in cents) into the
    /// base units of a USD-pegged stablecoin with `stable_decimals`
    /// decimals. e.g. 30 cents at 6 decimals (USDC) → 300000 base units.
    /// Both the decimals range and the final multiplication are guarded
    /// so a hostile caller-supplied `stable_decimals` aborts instead of
    /// wrapping into a tiny (or huge) contribution target.
    /// The per-member amount of the round an open is about to mint. A
    /// circle with pinned asset terms always pays its pinned contribution,
    /// and any caller-supplied decimals must equal the pinned decimals; a
    /// circle without pinned terms keeps the legacy derivation (SUI config
    /// amount, or USD cents at the caller's stablecoin decimals).
    fun round_amount(circle: &Circle, stable_decimals: Option<u8>): u64 {
        let policy_opt = circles::asset_policy(circle);
        if (option::is_some(&policy_opt)) {
            let terms = circles::policy_settlement_terms(option::borrow(&policy_opt));
            if (option::is_some(&stable_decimals)) {
                assert!(
                    *option::borrow(&stable_decimals) == circles::terms_decimals(&terms),
                    E_DECIMALS_MISMATCH
                );
            };
            circles::terms_contribution_amount(&terms)
        } else if (option::is_some(&stable_decimals)) {
            stable_contribution_amount(circle, *option::borrow(&stable_decimals))
        } else {
            circles::get_contribution_amount_raw(circle)
        }
    }

    fun stable_contribution_amount(circle: &Circle, stable_decimals: u8): u64 {
        assert!(
            stable_decimals >= 2 && stable_decimals <= MAX_STABLE_DECIMALS,
            E_INVALID_DECIMALS
        );
        let cents = circles::get_contribution_amount_usd(circle);
        let scale = pow10(stable_decimals - 2);
        assert!(cents <= MAX_U64 / scale, E_AMOUNT_OVERFLOW);
        cents * scale
    }

    fun filter_active_members(rotation: &vector<address>): vector<address> {
        let mut out = vector::empty<address>();
        let mut i = 0;
        let len = vector::length(rotation);
        while (i < len) {
            let addr = *vector::borrow(rotation, i);
            if (addr != @0x0 && !vector::contains(&out, &addr)) {
                vector::push_back(&mut out, addr);
            };
            i = i + 1;
        };
        out
    }

    fun is_member(members: &vector<address>, candidate: address): bool {
        vector::contains(members, &candidate)
    }

    /// Test-only: mints an indexed escrow without the v11 open checks
    /// (running/paused guard, pinned terms), the shape of rounds opened
    /// before a circle's terms were pinned.
    #[test_only]
    public fun open_round_as_pre_v11_for_testing<T>(
        circle: &mut Circle,
        contribution_amount: u64,
        clock: &Clock,
        ctx: &mut TxContext
    ): ID {
        let cycle_no = circles::get_current_cycle(circle);
        let recipient = option::destroy_some(circles::get_next_payout_recipient(circle));
        let live_round = circles::open_round(circle);
        if (option::is_some(&live_round)) {
            let live = option::borrow(&live_round);
            assert!(
                !(circles::open_round_cycle_no(live) == cycle_no
                    && circles::open_round_recipient(live) == recipient),
                E_ROUND_ALREADY_OPEN
            );
        };
        let members = filter_active_members(&circles::get_rotation_order(circle));
        let required_contributors = vector::length(&members) - 1;
        let escrow = CycleEscrow<T> {
            id: object::new(ctx),
            circle_id: circles::get_id(circle),
            snapshot: CycleSnapshot {
                cycle_no,
                recipient,
                members,
                required_contributors,
                contribution_amount,
                asset_type: canonical_type_bytes<T>(),
                due_at_ms: circles::get_next_payout_time(circle),
                opened_at_ms: clock::timestamp_ms(clock),
            },
            contributed: table::new<address, bool>(ctx),
            contributors_count: 0,
            balance: balance::zero<T>(),
            finalized: false,
            claimed: false,
            requires_attestation: false,
            compliance_config_id: option::none(),
            refunded: false,
            claim_expires_at_ms: 0,
        };
        let escrow_id = object::uid_to_inner(&escrow.id);
        transfer::share_object(escrow);
        index_open(circle, escrow_id);
        escrow_id
    }

    #[test_only]
    public fun filter_active_members_for_testing(
        rotation: vector<address>
    ): vector<address> {
        filter_active_members(&rotation)
    }

    #[test]
    fun test_filter_active_members_drops_zero_and_dedupes() {
        let v = vector[@0x1, @0x0, @0x2, @0x1, @0x3];
        let out = filter_active_members_for_testing(v);
        assert!(vector::length(&out) == 3, 9100);
        assert!(*vector::borrow(&out, 0) == @0x1, 9101);
        assert!(*vector::borrow(&out, 1) == @0x2, 9102);
        assert!(*vector::borrow(&out, 2) == @0x3, 9103);
    }

    #[test]
    fun test_canonical_type_bytes_matches_type_name() {
        let bytes = canonical_type_bytes<sui::sui::SUI>();
        let expected = b"0000000000000000000000000000000000000000000000000000000000000002::sui::SUI";
        assert!(bytes == expected, 9110);
    }

    // ----------------------------------------------------------
    // Lifecycle tests: contribute / cancel / finalize / expire /
    // refund / redeem / advance. These run the REAL entrypoints
    // against a shared test circle (see njangi_circles test factory).
    // ----------------------------------------------------------

    #[test_only] use sui::test_scenario as ts;
    #[test_only] use sui::sui::SUI;
    #[test_only] use njangi::njangi_compliance::AttestorCap;

    #[test_only] const TEST_ADMIN: address = @0xA11CE;
    #[test_only] const TEST_BOB: address = @0xB0B;
    #[test_only] const TEST_CAROL: address = @0xCA801;
    #[test_only] const TEST_ISSUER: address = @0x155;
    #[test_only] const TEST_MULTISIG: address = @0x156;
    #[test_only] const TEST_ROGUE: address = @0x157;
    #[test_only] const TEST_CONTRIBUTION: u64 = 1_000_000_000; // 1 SUI
    #[test_only] const TEST_USD_CENTS: u64 = 250;
    #[test_only] const TEST_START_MS: u64 = 1_000_000;
    #[test_only] const TEST_SEVEN_DAYS_MS: u64 = 604_800_000;
    #[test_only] const TEST_TTL_MS: u64 = 86_400_000; // 24h

    /// tx1 (admin): share a 3-member active circle; tx2 (admin): open
    /// the ungated SUI escrow for the current cycle. Recipient is the
    /// admin (rotation position 0), so BOB + CAROL are the 2 required
    /// contributors. Returns the test clock (set to TEST_START_MS).
    #[test_only]
    fun setup_circle_and_escrow(scenario: &mut ts::Scenario): Clock {
        let mut clock = clock::create_for_testing(ts::ctx(scenario));
        clock::set_for_testing(&mut clock, TEST_START_MS);
        circles::share_circle_for_testing(
            vector[TEST_ADMIN, TEST_BOB, TEST_CAROL],
            TEST_CONTRIBUTION,
            TEST_USD_CENTS,
            &clock,
            ts::ctx(scenario)
        );

        ts::next_tx(scenario, TEST_ADMIN);
        let circle = ts::take_shared<Circle>(scenario);
        open_cycle<SUI>(&circle, &clock, ts::ctx(scenario));
        ts::return_shared(circle);
        clock
    }

    #[test_only]
    fun contribute_as(scenario: &mut ts::Scenario, who: address) {
        ts::next_tx(scenario, who);
        let mut escrow = ts::take_shared<CycleEscrow<SUI>>(scenario);
        let payment = coin::mint_for_testing<SUI>(TEST_CONTRIBUTION, ts::ctx(scenario));
        contribute(&mut escrow, payment, ts::ctx(scenario));
        ts::return_shared(escrow);
    }

    #[test_only]
    fun setup_circle_and_indexed_escrow(scenario: &mut ts::Scenario): Clock {
        let mut clock = clock::create_for_testing(ts::ctx(scenario));
        clock::set_for_testing(&mut clock, TEST_START_MS);
        circles::share_circle_for_testing(
            vector[TEST_ADMIN, TEST_BOB, TEST_CAROL],
            TEST_CONTRIBUTION,
            TEST_USD_CENTS,
            &clock,
            ts::ctx(scenario)
        );

        ts::next_tx(scenario, TEST_ADMIN);
        let mut circle = ts::take_shared<Circle>(scenario);
        open_cycle_indexed<SUI>(&mut circle, &clock, ts::ctx(scenario));
        ts::return_shared(circle);
        clock
    }

    #[test_only]
    fun contribute_timed_as(scenario: &mut ts::Scenario, who: address, clock: &Clock) {
        ts::next_tx(scenario, who);
        let mut escrow = ts::take_shared<CycleEscrow<SUI>>(scenario);
        let payment = coin::mint_for_testing<SUI>(TEST_CONTRIBUTION, ts::ctx(scenario));
        contribute_timed(&mut escrow, payment, clock, ts::ctx(scenario));
        ts::return_shared(escrow);
    }

    // ----------------------------------------------------------
    // Circle Record v1.1: escrow history + contribution timestamps
    // ----------------------------------------------------------

    #[test]
    fun test_indexed_open_records_escrow_history() {
        let mut scenario = ts::begin(TEST_ADMIN);
        let clock = setup_circle_and_indexed_escrow(&mut scenario);

        ts::next_tx(&mut scenario, TEST_ADMIN);
        let circle = ts::take_shared<Circle>(&mut scenario);
        let escrow = ts::take_shared<CycleEscrow<SUI>>(&mut scenario);

        let history = circles::get_escrow_history(&circle);
        assert!(vector::length(&history) == 1, 9300);
        assert!(*vector::borrow(&history, 0) == object::id(&escrow), 9301);
        // v1.2: the same open also pins the round as live.
        let marker = circles::open_round(&circle);
        assert!(option::is_some(&marker), 9302);
        let live = option::borrow(&marker);
        assert!(circles::open_round_escrow_id(live) == object::id(&escrow), 9303);
        assert!(circles::open_round_cycle_no(live) == cycle_no(&escrow), 9304);
        assert!(circles::open_round_recipient(live) == TEST_ADMIN, 9305);

        ts::return_shared(escrow);
        ts::return_shared(circle);
        clock::destroy_for_testing(clock);
        ts::end(scenario);
    }

    #[test]
    fun test_plain_open_leaves_history_empty() {
        // Circles that only ever used the original opens must read as
        // "no data", not "no cycles" — this pins the empty baseline.
        let mut scenario = ts::begin(TEST_ADMIN);
        let clock = setup_circle_and_escrow(&mut scenario);

        ts::next_tx(&mut scenario, TEST_ADMIN);
        let circle = ts::take_shared<Circle>(&mut scenario);
        assert!(vector::length(&circles::get_escrow_history(&circle)) == 0, 9310);
        // ...and no open-round marker either: only the indexed opens write it.
        assert!(option::is_none(&circles::open_round(&circle)), 9311);
        ts::return_shared(circle);

        clock::destroy_for_testing(clock);
        ts::end(scenario);
    }

    #[test]
    fun test_contribute_timed_records_timestamp() {
        let mut scenario = ts::begin(TEST_ADMIN);
        let mut clock = setup_circle_and_indexed_escrow(&mut scenario);
        let paid_at = TEST_START_MS + 86_400_000; // one day in
        clock::set_for_testing(&mut clock, paid_at);

        contribute_timed_as(&mut scenario, TEST_BOB, &clock);

        ts::next_tx(&mut scenario, TEST_BOB);
        let escrow = ts::take_shared<CycleEscrow<SUI>>(&mut scenario);
        let recorded = get_contribution_time(&escrow, TEST_BOB);
        assert!(option::is_some(&recorded), 9320);
        assert!(*option::borrow(&recorded) == paid_at, 9321);
        // The contributed table stays the authority on WHO paid.
        assert!(has_member_contributed(&escrow, TEST_BOB), 9322);
        ts::return_shared(escrow);

        clock::destroy_for_testing(clock);
        ts::end(scenario);
    }

    #[test]
    fun test_plain_contribute_records_no_timestamp() {
        // A legacy-path contribution must read as "not recorded", never
        // as "not contributed" — the split the UI depends on.
        let mut scenario = ts::begin(TEST_ADMIN);
        let clock = setup_circle_and_indexed_escrow(&mut scenario);

        contribute_as(&mut scenario, TEST_BOB);

        ts::next_tx(&mut scenario, TEST_BOB);
        let escrow = ts::take_shared<CycleEscrow<SUI>>(&mut scenario);
        assert!(option::is_none(&get_contribution_time(&escrow, TEST_BOB)), 9330);
        assert!(has_member_contributed(&escrow, TEST_BOB), 9331);
        ts::return_shared(escrow);

        clock::destroy_for_testing(clock);
        ts::end(scenario);
    }

    #[test]
    #[expected_failure(abort_code = E_ALREADY_CONTRIBUTED)]
    fun test_contribute_timed_still_rejects_double_pay() {
        // The timed path must inherit every assert of the original — a
        // second payment aborts before any timestamp write.
        let mut scenario = ts::begin(TEST_ADMIN);
        let clock = setup_circle_and_indexed_escrow(&mut scenario);
        contribute_timed_as(&mut scenario, TEST_BOB, &clock);
        contribute_timed_as(&mut scenario, TEST_BOB, &clock);
        clock::destroy_for_testing(clock);
        ts::end(scenario);
    }

    /// Runs the current round to completion: BOB and CAROL pay in, the
    /// recipient collects, and anyone rotates the circle forward (which
    /// also clears the open-round marker).
    #[test_only]
    fun settle_round_and_advance(scenario: &mut ts::Scenario, clock: &Clock, recipient: address) {
        contribute_as(scenario, TEST_BOB);
        contribute_as(scenario, TEST_CAROL);

        ts::next_tx(scenario, recipient);
        let mut escrow = ts::take_shared<CycleEscrow<SUI>>(scenario);
        finalize_and_redeem(&mut escrow, clock, ts::ctx(scenario));
        ts::return_shared(escrow);
        assert_received_refund(scenario, recipient, 2 * TEST_CONTRIBUTION);

        ts::next_tx(scenario, TEST_BOB);
        let mut circle = ts::take_shared<Circle>(scenario);
        let escrow = ts::take_shared<CycleEscrow<SUI>>(scenario);
        advance_circle_after_claim(&mut circle, &escrow, clock, ts::ctx(scenario));
        ts::return_shared(escrow);
        ts::return_shared(circle);
    }

    #[test]
    fun test_indexed_open_appends() {
        // Two rounds -> two history entries, append-only. The second open
        // is legal only because the first round settled and the rotation
        // moved on (which clears the open-round marker); an open for the
        // SAME round is the duplicate the guard exists to refuse.
        let mut scenario = ts::begin(TEST_ADMIN);
        let clock = setup_circle_and_indexed_escrow(&mut scenario);
        settle_round_and_advance(&mut scenario, &clock, TEST_ADMIN);

        ts::next_tx(&mut scenario, TEST_ADMIN);
        let mut circle = ts::take_shared<Circle>(&mut scenario);
        assert!(option::is_none(&circles::open_round(&circle)), 9341);
        open_cycle_indexed<SUI>(&mut circle, &clock, ts::ctx(&mut scenario));
        let history = circles::get_escrow_history(&circle);
        assert!(vector::length(&history) == 2, 9340);
        // The marker moved on to BOB's round.
        let marker = option::destroy_some(circles::open_round(&circle));
        assert!(circles::open_round_escrow_id(&marker) == *vector::borrow(&history, 1), 9342);
        assert!(circles::open_round_recipient(&marker) == TEST_BOB, 9343);
        ts::return_shared(circle);

        clock::destroy_for_testing(clock);
        ts::end(scenario);
    }

    // ----------------------------------------------------------
    // Circle Record v1.2: duplicate-open guard + release
    // ----------------------------------------------------------

    #[test]
    #[expected_failure(abort_code = E_ROUND_ALREADY_OPEN)]
    fun test_indexed_open_twice_for_same_round_aborts() {
        // The 2026-08-30 incident, replayed: the same admin opens the same
        // round again while the first escrow is live. Must abort, and
        // must abort BEFORE the second escrow is minted (expected_failure
        // covers both: an escrow shared before the abort would still be
        // rolled back with the tx).
        let mut scenario = ts::begin(TEST_ADMIN);
        let clock = setup_circle_and_indexed_escrow(&mut scenario);

        ts::next_tx(&mut scenario, TEST_ADMIN);
        let mut circle = ts::take_shared<Circle>(&mut scenario);
        open_cycle_indexed<SUI>(&mut circle, &clock, ts::ctx(&mut scenario));
        abort 0
    }

    #[test]
    #[expected_failure(abort_code = E_ROUND_ALREADY_OPEN)]
    fun test_plain_open_after_indexed_open_aborts() {
        // The guard is a READ of the marker, so the original `&Circle`
        // entries are covered too: a hand-rolled `open_cycle` cannot slip
        // a second escrow past it.
        let mut scenario = ts::begin(TEST_ADMIN);
        let clock = setup_circle_and_indexed_escrow(&mut scenario);

        ts::next_tx(&mut scenario, TEST_BOB);
        let circle = ts::take_shared<Circle>(&mut scenario);
        open_cycle<SUI>(&circle, &clock, ts::ctx(&mut scenario));
        abort 0
    }

    #[test]
    #[expected_failure(abort_code = E_ROUND_STILL_OPEN)]
    fun test_release_live_escrow_aborts() {
        // Just opened, nothing wrong with it: release must refuse, or the
        // guard could be talked out of the way by anyone.
        let mut scenario = ts::begin(TEST_ADMIN);
        let clock = setup_circle_and_indexed_escrow(&mut scenario);

        ts::next_tx(&mut scenario, TEST_BOB);
        let mut circle = ts::take_shared<Circle>(&mut scenario);
        let escrow = ts::take_shared<CycleEscrow<SUI>>(&mut scenario);
        release_open_round(&mut circle, &escrow, &clock);
        abort 0
    }

    #[test]
    #[expected_failure(abort_code = E_ROUND_STILL_OPEN)]
    fun test_release_funded_escrow_past_grace_aborts() {
        // Past the cancel window but holding a contribution: the money
        // must go back through `cancel_unfinalized_escrow` first. Release
        // is for escrows that have nothing left to pay out.
        let mut scenario = ts::begin(TEST_ADMIN);
        let mut clock = setup_circle_and_indexed_escrow(&mut scenario);
        contribute_as(&mut scenario, TEST_BOB);
        clock::set_for_testing(&mut clock, TEST_START_MS + TEST_SEVEN_DAYS_MS + CANCEL_GRACE_MS);

        ts::next_tx(&mut scenario, TEST_CAROL);
        let mut circle = ts::take_shared<Circle>(&mut scenario);
        let escrow = ts::take_shared<CycleEscrow<SUI>>(&mut scenario);
        assert!(!is_abandoned(&escrow, &clock), 9350);
        release_open_round(&mut circle, &escrow, &clock);
        abort 0
    }

    #[test]
    fun test_release_after_cancel_allows_reopen() {
        // A stalled round: BOB paid, CAROL never did, the cancel window
        // passed and the escrow was refunded. The round is still this
        // circle's current round (same cycle, same recipient), so it has
        // to be openable again — release clears the marker, the re-open
        // appends a second history entry, and the new marker names it.
        let mut scenario = ts::begin(TEST_ADMIN);
        let mut clock = setup_circle_and_indexed_escrow(&mut scenario);
        contribute_as(&mut scenario, TEST_BOB);

        clock::set_for_testing(&mut clock, TEST_START_MS + TEST_SEVEN_DAYS_MS + CANCEL_GRACE_MS);
        ts::next_tx(&mut scenario, TEST_CAROL);
        let mut escrow = ts::take_shared<CycleEscrow<SUI>>(&mut scenario);
        cancel_unfinalized_escrow(&mut escrow, &clock, ts::ctx(&mut scenario));
        assert!(is_refunded(&escrow), 9360);
        ts::return_shared(escrow);
        assert_received_refund(&mut scenario, TEST_BOB, TEST_CONTRIBUTION);

        // Release + re-open in one tx, the way the client chains them.
        ts::next_tx(&mut scenario, TEST_ADMIN);
        let mut circle = ts::take_shared<Circle>(&mut scenario);
        let escrow = ts::take_shared<CycleEscrow<SUI>>(&mut scenario);
        let first_id = object::id(&escrow);
        assert!(is_abandoned(&escrow, &clock), 9361);
        release_open_round(&mut circle, &escrow, &clock);
        assert!(option::is_none(&circles::open_round(&circle)), 9362);
        open_cycle_indexed<SUI>(&mut circle, &clock, ts::ctx(&mut scenario));

        let history = circles::get_escrow_history(&circle);
        assert!(vector::length(&history) == 2, 9363);
        assert!(*vector::borrow(&history, 0) == first_id, 9364);
        let marker = option::destroy_some(circles::open_round(&circle));
        let second_id = circles::open_round_escrow_id(&marker);
        assert!(second_id != first_id, 9365);
        assert!(second_id == *vector::borrow(&history, 1), 9366);
        // Same round as the one that was refunded.
        assert!(circles::open_round_recipient(&marker) == TEST_ADMIN, 9367);
        assert!(circles::open_round_cycle_no(&marker) == cycle_no(&escrow), 9368);
        ts::return_shared(escrow);
        ts::return_shared(circle);

        clock::destroy_for_testing(clock);
        ts::end(scenario);
    }

    #[test]
    fun test_release_abandoned_empty_escrow_allows_reopen() {
        // Nobody paid in, so there is nothing to cancel — `cancel` aborts
        // E_NOTHING_TO_REFUND and `refunded` never flips. The round must
        // still come back once the cancel window has passed, or the
        // marker would pin the circle to a dead escrow forever.
        let mut scenario = ts::begin(TEST_ADMIN);
        let mut clock = setup_circle_and_indexed_escrow(&mut scenario);

        ts::next_tx(&mut scenario, TEST_ADMIN);
        let escrow = ts::take_shared<CycleEscrow<SUI>>(&mut scenario);
        // Not yet: the window has not opened.
        assert!(!is_abandoned(&escrow, &clock), 9370);
        clock::set_for_testing(&mut clock, TEST_START_MS + TEST_SEVEN_DAYS_MS + CANCEL_GRACE_MS);
        assert!(is_abandoned(&escrow, &clock), 9371);
        ts::return_shared(escrow);

        ts::next_tx(&mut scenario, TEST_ADMIN);
        let mut circle = ts::take_shared<Circle>(&mut scenario);
        let escrow = ts::take_shared<CycleEscrow<SUI>>(&mut scenario);
        release_open_round(&mut circle, &escrow, &clock);
        open_cycle_indexed<SUI>(&mut circle, &clock, ts::ctx(&mut scenario));
        assert!(vector::length(&circles::get_escrow_history(&circle)) == 2, 9372);
        ts::return_shared(escrow);
        ts::return_shared(circle);

        clock::destroy_for_testing(clock);
        ts::end(scenario);
    }

    #[test]
    fun test_release_of_stale_escrow_leaves_newer_round_pinned() {
        // Round 1 settled and rotated; round 2 is open. Releasing round
        // 1's (claimed) escrow is refused, and even a genuinely abandoned
        // OLD escrow could not unpin round 2: the marker names the newer
        // escrow, and clear_open_round only removes a matching one.
        let mut scenario = ts::begin(TEST_ADMIN);
        let clock = setup_circle_and_indexed_escrow(&mut scenario);
        settle_round_and_advance(&mut scenario, &clock, TEST_ADMIN);

        ts::next_tx(&mut scenario, TEST_ADMIN);
        let mut circle = ts::take_shared<Circle>(&mut scenario);
        let first = ts::take_shared<CycleEscrow<SUI>>(&mut scenario);
        let first_id = object::id(&first);
        open_cycle_indexed<SUI>(&mut circle, &clock, ts::ctx(&mut scenario));
        // A settled escrow is not abandoned: its exit was the advance.
        assert!(!is_abandoned(&first, &clock), 9380);
        // Clearing by the stale id is a no-op; the round-2 marker stands.
        assert!(!circles::clear_open_round(&mut circle, first_id), 9381);
        let marker = option::destroy_some(circles::open_round(&circle));
        assert!(circles::open_round_recipient(&marker) == TEST_BOB, 9382);
        assert!(circles::open_round_escrow_id(&marker) != first_id, 9383);
        ts::return_shared(first);
        ts::return_shared(circle);

        clock::destroy_for_testing(clock);
        ts::end(scenario);
    }

    #[test_only]
    fun assert_received_refund(scenario: &mut ts::Scenario, who: address, amount: u64) {
        ts::next_tx(scenario, who);
        let refund = ts::take_from_sender<Coin<SUI>>(scenario);
        assert!(coin::value(&refund) == amount, 9201);
        coin::burn_for_testing(refund);
    }

    // --- cancel path -------------------------------------------------

    #[test]
    fun test_contribute_then_cancel_refunds_exact_amounts() {
        let mut scenario = ts::begin(TEST_ADMIN);
        let mut clock = setup_circle_and_escrow(&mut scenario);

        // Underfunded cycle: only BOB pays in; CAROL drops out.
        contribute_as(&mut scenario, TEST_BOB);

        // Anyone may cancel once due date + grace has elapsed.
        clock::set_for_testing(&mut clock, TEST_START_MS + TEST_SEVEN_DAYS_MS + CANCEL_GRACE_MS);
        ts::next_tx(&mut scenario, TEST_CAROL);
        let mut escrow = ts::take_shared<CycleEscrow<SUI>>(&scenario);
        cancel_unfinalized_escrow(&mut escrow, &clock, ts::ctx(&mut scenario));
        assert!(is_refunded(&escrow), 9202);
        assert!(contributor_count(&escrow) == 0, 9203);
        assert!(total_contributed(&escrow) == 0, 9204);
        ts::return_shared(escrow);

        // BOB got back exactly what he recorded.
        assert_received_refund(&mut scenario, TEST_BOB, TEST_CONTRIBUTION);

        clock::destroy_for_testing(clock);
        ts::end(scenario);
    }

    #[test]
    #[expected_failure(abort_code = E_CANCEL_TOO_EARLY)]
    fun test_cancel_before_deadline_aborts() {
        let mut scenario = ts::begin(TEST_ADMIN);
        let mut clock = setup_circle_and_escrow(&mut scenario);
        contribute_as(&mut scenario, TEST_BOB);

        // One millisecond before due + grace: must abort.
        clock::set_for_testing(&mut clock, TEST_START_MS + TEST_SEVEN_DAYS_MS + CANCEL_GRACE_MS - 1);
        ts::next_tx(&mut scenario, TEST_CAROL);
        let mut escrow = ts::take_shared<CycleEscrow<SUI>>(&scenario);
        cancel_unfinalized_escrow(&mut escrow, &clock, ts::ctx(&mut scenario));
        abort 0
    }

    // --- due-date floor: a late-opened round is never born cancellable ---

    /// Shares the 3-member circle at TEST_START_MS (scheduled due =
    /// start + 7 days), then opens the round `late_by_ms` later than that.
    #[test_only]
    fun setup_circle_and_late_escrow(scenario: &mut ts::Scenario, late_by_ms: u64): Clock {
        let mut clock = clock::create_for_testing(ts::ctx(scenario));
        clock::set_for_testing(&mut clock, TEST_START_MS);
        circles::share_circle_for_testing(
            vector[TEST_ADMIN, TEST_BOB, TEST_CAROL],
            TEST_CONTRIBUTION,
            TEST_USD_CENTS,
            &clock,
            ts::ctx(scenario)
        );
        clock::set_for_testing(&mut clock, TEST_START_MS + TEST_SEVEN_DAYS_MS + late_by_ms);
        ts::next_tx(scenario, TEST_ADMIN);
        let circle = ts::take_shared<Circle>(scenario);
        open_cycle<SUI>(&circle, &clock, ts::ctx(scenario));
        ts::return_shared(circle);
        clock
    }

    #[test]
    fun test_late_open_due_date_is_floored_at_open_plus_window() {
        // The organizer opens the round 30 days after the circle's
        // scheduled due date (the "every month" rhythm). Before the floor,
        // the snapshot carried the stale date and the round could be
        // cancelled by anyone as soon as one share landed.
        let late_by = 30 * TEST_SEVEN_DAYS_MS / 7;
        let mut scenario = ts::begin(TEST_ADMIN);
        let mut clock = setup_circle_and_late_escrow(&mut scenario, late_by);
        let opened_at = TEST_START_MS + TEST_SEVEN_DAYS_MS + late_by;

        ts::next_tx(&mut scenario, TEST_BOB);
        let escrow = ts::take_shared<CycleEscrow<SUI>>(&scenario);
        assert!(due_at_ms(&escrow) == opened_at + MIN_ROUND_WINDOW_MS, 9260);
        assert!(opened_at_ms(&escrow) == opened_at, 9261);
        ts::return_shared(escrow);

        contribute_as(&mut scenario, TEST_BOB);

        // Window + grace from the OPEN, not from the stale schedule.
        clock::set_for_testing(&mut clock, opened_at + MIN_ROUND_WINDOW_MS + CANCEL_GRACE_MS);
        ts::next_tx(&mut scenario, TEST_CAROL);
        let mut escrow = ts::take_shared<CycleEscrow<SUI>>(&scenario);
        cancel_unfinalized_escrow(&mut escrow, &clock, ts::ctx(&mut scenario));
        assert!(is_refunded(&escrow), 9262);
        ts::return_shared(escrow);
        assert_received_refund(&mut scenario, TEST_BOB, TEST_CONTRIBUTION);

        clock::destroy_for_testing(clock);
        ts::end(scenario);
    }

    #[test]
    #[expected_failure(abort_code = E_CANCEL_TOO_EARLY)]
    fun test_late_open_round_cannot_be_cancelled_at_open() {
        // Opened 30 days late with one share paid: the pre-floor contract
        // let this cancel go through immediately. It must wait.
        let late_by = 30 * TEST_SEVEN_DAYS_MS / 7;
        let mut scenario = ts::begin(TEST_ADMIN);
        let mut clock = setup_circle_and_late_escrow(&mut scenario, late_by);
        let opened_at = TEST_START_MS + TEST_SEVEN_DAYS_MS + late_by;
        contribute_as(&mut scenario, TEST_BOB);

        // One millisecond short of open + window + grace.
        clock::set_for_testing(&mut clock, opened_at + MIN_ROUND_WINDOW_MS + CANCEL_GRACE_MS - 1);
        ts::next_tx(&mut scenario, TEST_CAROL);
        let mut escrow = ts::take_shared<CycleEscrow<SUI>>(&scenario);
        cancel_unfinalized_escrow(&mut escrow, &clock, ts::ctx(&mut scenario));
        abort 0
    }

    #[test]
    fun test_on_time_open_keeps_the_scheduled_due_date() {
        // Opened at the start: the scheduled due (start + 7 days) is not
        // earlier than open + window, so the snapshot keeps it and every
        // existing cancel-window test above still holds.
        let mut scenario = ts::begin(TEST_ADMIN);
        let clock = setup_circle_and_escrow(&mut scenario);
        ts::next_tx(&mut scenario, TEST_BOB);
        let escrow = ts::take_shared<CycleEscrow<SUI>>(&scenario);
        assert!(due_at_ms(&escrow) == TEST_START_MS + TEST_SEVEN_DAYS_MS, 9263);
        ts::return_shared(escrow);
        clock::destroy_for_testing(clock);
        ts::end(scenario);
    }

    #[test]
    #[expected_failure(abort_code = E_NOTHING_TO_REFUND)]
    fun test_double_cancel_aborts_cleanly() {
        let mut scenario = ts::begin(TEST_ADMIN);
        let mut clock = setup_circle_and_escrow(&mut scenario);
        contribute_as(&mut scenario, TEST_BOB);

        clock::set_for_testing(&mut clock, TEST_START_MS + TEST_SEVEN_DAYS_MS + CANCEL_GRACE_MS);
        ts::next_tx(&mut scenario, TEST_CAROL);
        let mut escrow = ts::take_shared<CycleEscrow<SUI>>(&scenario);
        cancel_unfinalized_escrow(&mut escrow, &clock, ts::ctx(&mut scenario));
        ts::return_shared(escrow);

        // Second cancel: everything already refunded — abort cleanly.
        ts::next_tx(&mut scenario, TEST_BOB);
        let mut escrow = ts::take_shared<CycleEscrow<SUI>>(&scenario);
        cancel_unfinalized_escrow(&mut escrow, &clock, ts::ctx(&mut scenario));
        abort 0
    }

    #[test]
    #[expected_failure(abort_code = E_ALREADY_FINALIZED)]
    fun test_cancel_after_finalize_aborts() {
        let mut scenario = ts::begin(TEST_ADMIN);
        let mut clock = setup_circle_and_escrow(&mut scenario);
        contribute_as(&mut scenario, TEST_BOB);
        contribute_as(&mut scenario, TEST_CAROL);

        ts::next_tx(&mut scenario, TEST_BOB);
        let mut escrow = ts::take_shared<CycleEscrow<SUI>>(&scenario);
        finalize_to_recipient(&mut escrow, &clock, ts::ctx(&mut scenario));
        ts::return_shared(escrow);

        clock::set_for_testing(&mut clock, TEST_START_MS + TEST_SEVEN_DAYS_MS + CANCEL_GRACE_MS);
        ts::next_tx(&mut scenario, TEST_CAROL);
        let mut escrow = ts::take_shared<CycleEscrow<SUI>>(&scenario);
        cancel_unfinalized_escrow(&mut escrow, &clock, ts::ctx(&mut scenario));
        abort 0
    }

    #[test]
    #[expected_failure(abort_code = E_ESCROW_REFUNDED)]
    fun test_contribute_after_cancel_aborts() {
        let mut scenario = ts::begin(TEST_ADMIN);
        let mut clock = setup_circle_and_escrow(&mut scenario);
        contribute_as(&mut scenario, TEST_BOB);

        clock::set_for_testing(&mut clock, TEST_START_MS + TEST_SEVEN_DAYS_MS + CANCEL_GRACE_MS);
        ts::next_tx(&mut scenario, TEST_BOB);
        let mut escrow = ts::take_shared<CycleEscrow<SUI>>(&scenario);
        cancel_unfinalized_escrow(&mut escrow, &clock, ts::ctx(&mut scenario));
        ts::return_shared(escrow);

        // The escrow is dead; late contributions must bounce.
        contribute_as(&mut scenario, TEST_CAROL);
        abort 0
    }

    // --- expired-claim refund path -----------------------------------

    #[test]
    fun test_finalize_then_expire_then_refund_returns_contributions() {
        let mut scenario = ts::begin(TEST_ADMIN);
        let mut clock = setup_circle_and_escrow(&mut scenario);
        contribute_as(&mut scenario, TEST_BOB);
        contribute_as(&mut scenario, TEST_CAROL);

        // Fully funded: anyone finalizes; Claim goes to the recipient.
        ts::next_tx(&mut scenario, TEST_BOB);
        let mut escrow = ts::take_shared<CycleEscrow<SUI>>(&scenario);
        finalize_to_recipient(&mut escrow, &clock, ts::ctx(&mut scenario));
        assert!(claim_expires_at_ms(&escrow) == TEST_START_MS + CLAIM_WINDOW_MS, 9210);
        ts::return_shared(escrow);

        // Recipient never redeems; window expires.
        clock::set_for_testing(&mut clock, TEST_START_MS + CLAIM_WINDOW_MS + 1);
        ts::next_tx(&mut scenario, TEST_CAROL);
        let mut escrow = ts::take_shared<CycleEscrow<SUI>>(&scenario);
        refund_expired_claim(&mut escrow, &clock, ts::ctx(&mut scenario));
        assert!(is_refunded(&escrow), 9211);
        assert!(!is_claimed(&escrow), 9212);
        assert!(total_contributed(&escrow) == 0, 9213);
        ts::return_shared(escrow);

        // Both contributors get back exactly their recorded amounts.
        assert_received_refund(&mut scenario, TEST_BOB, TEST_CONTRIBUTION);
        assert_received_refund(&mut scenario, TEST_CAROL, TEST_CONTRIBUTION);

        clock::destroy_for_testing(clock);
        ts::end(scenario);
    }

    #[test]
    #[expected_failure(abort_code = E_NOT_RECIPIENT)]
    fun test_finalize_by_non_recipient_aborts() {
        // Regression for the payout-denial grief. `finalize` hands back a
        // Claim, and Claim has `store`, so a non-recipient caller could
        // public_transfer it somewhere unreachable and strand the payout for
        // 30 days. Only the recipient may take custody of their own claim.
        let mut scenario = ts::begin(TEST_ADMIN);
        let clock = setup_circle_and_escrow(&mut scenario);
        contribute_as(&mut scenario, TEST_BOB);
        contribute_as(&mut scenario, TEST_CAROL);

        ts::next_tx(&mut scenario, TEST_BOB);
        let mut escrow = ts::take_shared<CycleEscrow<SUI>>(&scenario);
        let claim = finalize(&mut escrow, &clock, ts::ctx(&mut scenario));
        transfer::public_transfer(claim, @0xDEAD);
        abort 0
    }

    #[test]
    fun test_finalize_to_recipient_stays_permissionless() {
        // The counterpart guarantee: locking `finalize` must NOT make cycle
        // settlement require the recipient to be online. A third party can
        // still pay the gas — they just cannot hold the claim.
        let mut scenario = ts::begin(TEST_ADMIN);
        let clock = setup_circle_and_escrow(&mut scenario);
        contribute_as(&mut scenario, TEST_BOB);
        contribute_as(&mut scenario, TEST_CAROL);

        // Carol (not the recipient) settles the cycle.
        ts::next_tx(&mut scenario, TEST_CAROL);
        let mut escrow = ts::take_shared<CycleEscrow<SUI>>(&scenario);
        finalize_to_recipient(&mut escrow, &clock, ts::ctx(&mut scenario));
        ts::return_shared(escrow);

        // It landed with the snapshot recipient, not the caller.
        ts::next_tx(&mut scenario, TEST_ADMIN);
        let claim = ts::take_from_sender<Claim<SUI>>(&scenario);
        let mut escrow = ts::take_shared<CycleEscrow<SUI>>(&scenario);
        let payout = redeem_claim(&mut escrow, claim, &clock, ts::ctx(&mut scenario));
        assert!(coin::value(&payout) == TEST_CONTRIBUTION * 2, 0);
        transfer::public_transfer(payout, TEST_ADMIN);
        ts::return_shared(escrow);

        clock::destroy_for_testing(clock);
        ts::end(scenario);
    }

    // ------------------------------------------------------------------
    // Contribution-rule enforcement.
    //
    // The escrow's compliance argument rests on the snapshot being binding:
    // fixed amount, fixed member set, one contribution each, recipient
    // excluded. Refunds were already well covered; these are the rules half,
    // which had no tests at all.
    // ------------------------------------------------------------------

    #[test]
    #[expected_failure(abort_code = E_BAD_AMOUNT)]
    fun test_contribute_with_wrong_amount_aborts() {
        // Exact equality, not >=. An over-payment is as invalid as an
        // under-payment: the snapshot fixes the amount, and accepting a
        // different one would make the payout total unpredictable.
        let mut scenario = ts::begin(TEST_ADMIN);
        let clock = setup_circle_and_escrow(&mut scenario);

        ts::next_tx(&mut scenario, TEST_BOB);
        let mut escrow = ts::take_shared<CycleEscrow<SUI>>(&scenario);
        let payment = coin::mint_for_testing<SUI>(TEST_CONTRIBUTION + 1, ts::ctx(&mut scenario));
        contribute(&mut escrow, payment, ts::ctx(&mut scenario));
        ts::return_shared(escrow);
        clock::destroy_for_testing(clock);
        ts::end(scenario);
    }

    #[test]
    #[expected_failure(abort_code = E_BAD_AMOUNT)]
    fun test_contribute_with_short_amount_aborts() {
        let mut scenario = ts::begin(TEST_ADMIN);
        let clock = setup_circle_and_escrow(&mut scenario);

        ts::next_tx(&mut scenario, TEST_BOB);
        let mut escrow = ts::take_shared<CycleEscrow<SUI>>(&scenario);
        let payment = coin::mint_for_testing<SUI>(TEST_CONTRIBUTION - 1, ts::ctx(&mut scenario));
        contribute(&mut escrow, payment, ts::ctx(&mut scenario));
        ts::return_shared(escrow);
        clock::destroy_for_testing(clock);
        ts::end(scenario);
    }

    #[test]
    #[expected_failure(abort_code = E_ALREADY_CONTRIBUTED)]
    fun test_double_contribution_aborts() {
        // Without this a single member could fund the whole pot and the
        // refund table would owe them more than one share.
        let mut scenario = ts::begin(TEST_ADMIN);
        let clock = setup_circle_and_escrow(&mut scenario);
        contribute_as(&mut scenario, TEST_BOB);
        contribute_as(&mut scenario, TEST_BOB);
        clock::destroy_for_testing(clock);
        ts::end(scenario);
    }

    #[test]
    #[expected_failure(abort_code = E_NOT_MEMBER)]
    fun test_non_member_contribution_aborts() {
        // The member set is frozen at open. An outsider paying in would be
        // owed a refund the snapshot has no record of.
        let mut scenario = ts::begin(TEST_ADMIN);
        let clock = setup_circle_and_escrow(&mut scenario);
        contribute_as(&mut scenario, @0xDEAD);
        clock::destroy_for_testing(clock);
        ts::end(scenario);
    }

    #[test]
    #[expected_failure(abort_code = E_RECIPIENT_CANNOT_CONTRIBUTE)]
    fun test_recipient_contribution_aborts() {
        // required_contributors is member_count - 1 precisely because the
        // recipient does not pay into their own payout. Letting them
        // contribute would inflate the count and finalize the cycle a
        // contributor short.
        let mut scenario = ts::begin(TEST_ADMIN);
        let clock = setup_circle_and_escrow(&mut scenario);
        contribute_as(&mut scenario, TEST_ADMIN);
        clock::destroy_for_testing(clock);
        ts::end(scenario);
    }

    #[test]
    #[expected_failure(abort_code = E_NOT_RECIPIENT)]
    fun test_redeem_by_non_recipient_aborts() {
        // The single most important assert in the module: the payout is
        // redeemable only by the address frozen into the snapshot at open.
        let mut scenario = ts::begin(TEST_ADMIN);
        let clock = setup_circle_and_escrow(&mut scenario);
        contribute_as(&mut scenario, TEST_BOB);
        contribute_as(&mut scenario, TEST_CAROL);

        ts::next_tx(&mut scenario, TEST_BOB);
        let mut escrow = ts::take_shared<CycleEscrow<SUI>>(&scenario);
        finalize_to_recipient(&mut escrow, &clock, ts::ctx(&mut scenario));
        ts::return_shared(escrow);

        // Bob gets hold of the recipient's Claim and tries to cash it.
        ts::next_tx(&mut scenario, TEST_BOB);
        let mut escrow = ts::take_shared<CycleEscrow<SUI>>(&scenario);
        let claim = ts::take_from_address<Claim<SUI>>(&scenario, TEST_ADMIN);
        let payout = redeem_claim(&mut escrow, claim, &clock, ts::ctx(&mut scenario));
        transfer::public_transfer(payout, TEST_BOB);
        abort 0
    }

    #[test]
    #[expected_failure(abort_code = E_ESCROW_REFUNDED)]
    fun test_redeem_after_refund_aborts() {
        let mut scenario = ts::begin(TEST_ADMIN);
        let mut clock = setup_circle_and_escrow(&mut scenario);
        contribute_as(&mut scenario, TEST_BOB);
        contribute_as(&mut scenario, TEST_CAROL);

        ts::next_tx(&mut scenario, TEST_BOB);
        let mut escrow = ts::take_shared<CycleEscrow<SUI>>(&scenario);
        finalize_to_recipient(&mut escrow, &clock, ts::ctx(&mut scenario));
        ts::return_shared(escrow);

        clock::set_for_testing(&mut clock, TEST_START_MS + CLAIM_WINDOW_MS + 1);
        ts::next_tx(&mut scenario, TEST_CAROL);
        let mut escrow = ts::take_shared<CycleEscrow<SUI>>(&scenario);
        refund_expired_claim(&mut escrow, &clock, ts::ctx(&mut scenario));
        ts::return_shared(escrow);

        // The recipient surfaces with the stale Claim: must abort.
        ts::next_tx(&mut scenario, TEST_ADMIN);
        let mut escrow = ts::take_shared<CycleEscrow<SUI>>(&scenario);
        let claim = ts::take_from_sender<Claim<SUI>>(&scenario);
        let payout = redeem_claim(&mut escrow, claim, &clock, ts::ctx(&mut scenario));
        transfer::public_transfer(payout, TEST_ADMIN);
        abort 0
    }

    #[test]
    #[expected_failure(abort_code = E_ALREADY_CLAIMED)]
    fun test_refund_after_redeem_aborts() {
        let mut scenario = ts::begin(TEST_ADMIN);
        let mut clock = setup_circle_and_escrow(&mut scenario);
        contribute_as(&mut scenario, TEST_BOB);
        contribute_as(&mut scenario, TEST_CAROL);

        // Recipient collects the pot inside the window.
        ts::next_tx(&mut scenario, TEST_ADMIN);
        let mut escrow = ts::take_shared<CycleEscrow<SUI>>(&scenario);
        finalize_and_redeem(&mut escrow, &clock, ts::ctx(&mut scenario));
        ts::return_shared(escrow);

        // Even after expiry, a redeemed escrow can never be refunded.
        clock::set_for_testing(&mut clock, TEST_START_MS + CLAIM_WINDOW_MS + 1);
        ts::next_tx(&mut scenario, TEST_BOB);
        let mut escrow = ts::take_shared<CycleEscrow<SUI>>(&scenario);
        refund_expired_claim(&mut escrow, &clock, ts::ctx(&mut scenario));
        abort 0
    }

    #[test]
    #[expected_failure(abort_code = E_CLAIM_NOT_EXPIRED)]
    fun test_refund_before_expiry_aborts() {
        let mut scenario = ts::begin(TEST_ADMIN);
        let mut clock = setup_circle_and_escrow(&mut scenario);
        contribute_as(&mut scenario, TEST_BOB);
        contribute_as(&mut scenario, TEST_CAROL);

        ts::next_tx(&mut scenario, TEST_BOB);
        let mut escrow = ts::take_shared<CycleEscrow<SUI>>(&scenario);
        finalize_to_recipient(&mut escrow, &clock, ts::ctx(&mut scenario));
        ts::return_shared(escrow);

        // Exactly at expiry the claim is still redeemable: refund must wait.
        clock::set_for_testing(&mut clock, TEST_START_MS + CLAIM_WINDOW_MS);
        ts::next_tx(&mut scenario, TEST_CAROL);
        let mut escrow = ts::take_shared<CycleEscrow<SUI>>(&scenario);
        refund_expired_claim(&mut escrow, &clock, ts::ctx(&mut scenario));
        abort 0
    }

    // --- recovery wire-in --------------------------------------------

    #[test]
    fun test_cancel_for_recovery_skips_grace_period() {
        let mut scenario = ts::begin(TEST_ADMIN);
        let clock = setup_circle_and_escrow(&mut scenario);
        contribute_as(&mut scenario, TEST_BOB);

        // Circle recovery executes well before the cycle due date.
        ts::next_tx(&mut scenario, TEST_ADMIN);
        let mut circle = ts::take_shared<Circle>(&scenario);
        circles::mark_recovery_stopped_for_testing(&mut circle, &clock);
        ts::return_shared(circle);

        // Escrow refund is immediately available, permissionlessly.
        ts::next_tx(&mut scenario, TEST_CAROL);
        let mut escrow = ts::take_shared<CycleEscrow<SUI>>(&scenario);
        let circle = ts::take_shared<Circle>(&scenario);
        cancel_unfinalized_escrow_for_recovery(&mut escrow, &circle, &clock, ts::ctx(&mut scenario));
        assert!(is_refunded(&escrow), 9220);
        assert!(total_contributed(&escrow) == 0, 9221);
        ts::return_shared(circle);
        ts::return_shared(escrow);

        assert_received_refund(&mut scenario, TEST_BOB, TEST_CONTRIBUTION);

        clock::destroy_for_testing(clock);
        ts::end(scenario);
    }

    #[test]
    #[expected_failure(abort_code = E_CIRCLE_NOT_IN_RECOVERY)]
    fun test_cancel_for_recovery_requires_recovery_state() {
        let mut scenario = ts::begin(TEST_ADMIN);
        let clock = setup_circle_and_escrow(&mut scenario);
        contribute_as(&mut scenario, TEST_BOB);

        // Healthy circle: the no-wait recovery path must refuse.
        ts::next_tx(&mut scenario, TEST_CAROL);
        let mut escrow = ts::take_shared<CycleEscrow<SUI>>(&scenario);
        let circle = ts::take_shared<Circle>(&scenario);
        cancel_unfinalized_escrow_for_recovery(&mut escrow, &circle, &clock, ts::ctx(&mut scenario));
        abort 0
    }

    // --- advance_circle_after_claim ----------------------------------

    #[test]
    fun test_advance_circle_after_claim_happy_path() {
        let mut scenario = ts::begin(TEST_ADMIN);
        let clock = setup_circle_and_escrow(&mut scenario);
        contribute_as(&mut scenario, TEST_BOB);
        contribute_as(&mut scenario, TEST_CAROL);

        // Recipient collects the pot.
        ts::next_tx(&mut scenario, TEST_ADMIN);
        let mut escrow = ts::take_shared<CycleEscrow<SUI>>(&scenario);
        finalize_and_redeem(&mut escrow, &clock, ts::ctx(&mut scenario));
        assert!(is_claimed(&escrow), 9230);
        ts::return_shared(escrow);
        // The pot was 2 contributions (recipient does not pay in).
        assert_received_refund(&mut scenario, TEST_ADMIN, 2 * TEST_CONTRIBUTION);

        // Anyone rotates the circle forward off the claimed escrow.
        ts::next_tx(&mut scenario, TEST_BOB);
        let mut circle = ts::take_shared<Circle>(&scenario);
        let escrow = ts::take_shared<CycleEscrow<SUI>>(&scenario);
        advance_circle_after_claim(&mut circle, &escrow, &clock, ts::ctx(&mut scenario));
        assert!(circles::get_current_position(&circle) == 1, 9231);
        let next_recipient = circles::get_next_payout_recipient(&circle);
        assert!(option::is_some(&next_recipient), 9232);
        assert!(*option::borrow(&next_recipient) == TEST_BOB, 9233);
        ts::return_shared(escrow);
        ts::return_shared(circle);

        clock::destroy_for_testing(clock);
        ts::end(scenario);
    }

    #[test]
    #[expected_failure(abort_code = E_ALREADY_ADVANCED)]
    fun test_advance_circle_after_claim_rejects_replay() {
        let mut scenario = ts::begin(TEST_ADMIN);
        let clock = setup_circle_and_escrow(&mut scenario);
        contribute_as(&mut scenario, TEST_BOB);
        contribute_as(&mut scenario, TEST_CAROL);

        ts::next_tx(&mut scenario, TEST_ADMIN);
        let mut escrow = ts::take_shared<CycleEscrow<SUI>>(&scenario);
        finalize_and_redeem(&mut escrow, &clock, ts::ctx(&mut scenario));
        ts::return_shared(escrow);

        ts::next_tx(&mut scenario, TEST_BOB);
        let mut circle = ts::take_shared<Circle>(&scenario);
        let escrow = ts::take_shared<CycleEscrow<SUI>>(&scenario);
        advance_circle_after_claim(&mut circle, &escrow, &clock, ts::ctx(&mut scenario));
        ts::return_shared(escrow);
        ts::return_shared(circle);

        // Replay: the circle has moved on to BOB's round — must abort.
        ts::next_tx(&mut scenario, TEST_CAROL);
        let mut circle = ts::take_shared<Circle>(&scenario);
        let escrow = ts::take_shared<CycleEscrow<SUI>>(&scenario);
        advance_circle_after_claim(&mut circle, &escrow, &clock, ts::ctx(&mut scenario));
        abort 0
    }

    #[test]
    #[expected_failure(abort_code = E_NOT_CLAIMED)]
    fun test_advance_circle_after_claim_requires_claimed_escrow() {
        let mut scenario = ts::begin(TEST_ADMIN);
        let clock = setup_circle_and_escrow(&mut scenario);
        contribute_as(&mut scenario, TEST_BOB);
        contribute_as(&mut scenario, TEST_CAROL);

        // Finalized but never redeemed: rotation must not advance.
        ts::next_tx(&mut scenario, TEST_BOB);
        let mut escrow = ts::take_shared<CycleEscrow<SUI>>(&scenario);
        finalize_to_recipient(&mut escrow, &clock, ts::ctx(&mut scenario));
        ts::return_shared(escrow);

        ts::next_tx(&mut scenario, TEST_CAROL);
        let mut circle = ts::take_shared<Circle>(&scenario);
        let escrow = ts::take_shared<CycleEscrow<SUI>>(&scenario);
        advance_circle_after_claim(&mut circle, &escrow, &clock, ts::ctx(&mut scenario));
        abort 0
    }

    // --- collect after a third-party finalize --------------------------
    //
    // `finalize_to_recipient` is permissionless, so the recipient can find
    // their round already finalized, with the Claim<T> in their wallet or,
    // since it is transferable, somewhere else entirely. Either way they can
    // collect: redeem that Claim (`redeem_claim`), or call
    // `finalize_and_redeem`, which pays a finalized escrow out from its own
    // record of the claim and needs no Claim at all. Both are recipient-only
    // and both leave the rotation to `advance_circle_after_claim`.

    #[test_only]
    fun settle_round_as(scenario: &mut ts::Scenario, who: address, clock: &Clock) {
        ts::next_tx(scenario, who);
        let mut escrow = ts::take_shared<CycleEscrow<SUI>>(scenario);
        finalize_to_recipient(&mut escrow, clock, ts::ctx(scenario));
        ts::return_shared(escrow);
    }

    #[test_only]
    fun collect_as(scenario: &mut ts::Scenario, who: address, clock: &Clock) {
        ts::next_tx(scenario, who);
        let mut escrow = ts::take_shared<CycleEscrow<SUI>>(scenario);
        finalize_and_redeem(&mut escrow, clock, ts::ctx(scenario));
        ts::return_shared(escrow);
    }

    #[test]
    fun test_redeem_after_third_party_finalize_then_advance() {
        let mut scenario = ts::begin(TEST_ADMIN);
        let clock = setup_circle_and_escrow(&mut scenario);
        contribute_as(&mut scenario, TEST_BOB);
        contribute_as(&mut scenario, TEST_CAROL);

        // Carol (not the recipient) settles the round.
        ts::next_tx(&mut scenario, TEST_CAROL);
        let mut escrow = ts::take_shared<CycleEscrow<SUI>>(&scenario);
        finalize_to_recipient(&mut escrow, &clock, ts::ctx(&mut scenario));
        ts::return_shared(escrow);

        // The recipient's Collect: redeem, pay the escrow's recipient, advance.
        ts::next_tx(&mut scenario, TEST_ADMIN);
        let claim = ts::take_from_sender<Claim<SUI>>(&scenario);
        let mut escrow = ts::take_shared<CycleEscrow<SUI>>(&scenario);
        let mut circle = ts::take_shared<Circle>(&scenario);
        let payout = redeem_claim(&mut escrow, claim, &clock, ts::ctx(&mut scenario));
        transfer::public_transfer(payout, recipient(&escrow));
        advance_circle_after_claim(&mut circle, &escrow, &clock, ts::ctx(&mut scenario));
        assert!(is_claimed(&escrow), 9234);
        assert!(circles::get_current_position(&circle) == 1, 9235);
        let next_recipient = circles::get_next_payout_recipient(&circle);
        assert!(option::is_some(&next_recipient), 9236);
        assert!(*option::borrow(&next_recipient) == TEST_BOB, 9237);
        ts::return_shared(circle);
        ts::return_shared(escrow);

        // The whole pot (two contributions) reached the recipient.
        assert_received_refund(&mut scenario, TEST_ADMIN, 2 * TEST_CONTRIBUTION);

        clock::destroy_for_testing(clock);
        ts::end(scenario);
    }

    #[test]
    fun test_finalize_and_redeem_collects_after_third_party_finalize() {
        let mut scenario = ts::begin(TEST_ADMIN);
        let clock = setup_circle_and_escrow(&mut scenario);
        contribute_as(&mut scenario, TEST_BOB);
        contribute_as(&mut scenario, TEST_CAROL);
        settle_round_as(&mut scenario, TEST_CAROL, &clock);

        // One call collects (the Claim stays untouched in the recipient's
        // wallet), and the rotation advances in the same transaction.
        ts::next_tx(&mut scenario, TEST_ADMIN);
        let mut escrow = ts::take_shared<CycleEscrow<SUI>>(&scenario);
        let mut circle = ts::take_shared<Circle>(&scenario);
        finalize_and_redeem(&mut escrow, &clock, ts::ctx(&mut scenario));
        advance_circle_after_claim(&mut circle, &escrow, &clock, ts::ctx(&mut scenario));
        assert!(is_claimed(&escrow), 9280);
        assert!(total_contributed(&escrow) == 0, 9281);
        assert!(circles::get_current_position(&circle) == 1, 9282);
        ts::return_shared(circle);
        ts::return_shared(escrow);

        // The whole pot (two contributions) reached the recipient.
        assert_received_refund(&mut scenario, TEST_ADMIN, 2 * TEST_CONTRIBUTION);

        clock::destroy_for_testing(clock);
        ts::end(scenario);
    }

    #[test]
    fun test_finalize_and_redeem_collects_when_claim_is_elsewhere() {
        // The Claim is transferable, so it may not be where the recipient
        // is. Collecting must not depend on it.
        let mut scenario = ts::begin(TEST_ADMIN);
        let clock = setup_circle_and_escrow(&mut scenario);
        contribute_as(&mut scenario, TEST_BOB);
        contribute_as(&mut scenario, TEST_CAROL);

        ts::next_tx(&mut scenario, TEST_ADMIN);
        let mut escrow = ts::take_shared<CycleEscrow<SUI>>(&scenario);
        let claim = finalize(&mut escrow, &clock, ts::ctx(&mut scenario));
        transfer::public_transfer(claim, @0xDEAD);
        ts::return_shared(escrow);

        collect_as(&mut scenario, TEST_ADMIN, &clock);
        assert_received_refund(&mut scenario, TEST_ADMIN, 2 * TEST_CONTRIBUTION);

        clock::destroy_for_testing(clock);
        ts::end(scenario);
    }

    #[test]
    fun test_finalize_and_redeem_on_last_ms_of_claim_window() {
        // Same boundary as redeem_claim: the expiry ms itself still pays.
        let mut scenario = ts::begin(TEST_ADMIN);
        let mut clock = setup_circle_and_escrow(&mut scenario);
        contribute_as(&mut scenario, TEST_BOB);
        contribute_as(&mut scenario, TEST_CAROL);
        settle_round_as(&mut scenario, TEST_CAROL, &clock);

        clock::set_for_testing(&mut clock, TEST_START_MS + CLAIM_WINDOW_MS);
        collect_as(&mut scenario, TEST_ADMIN, &clock);
        assert_received_refund(&mut scenario, TEST_ADMIN, 2 * TEST_CONTRIBUTION);

        clock::destroy_for_testing(clock);
        ts::end(scenario);
    }

    #[test]
    #[expected_failure(abort_code = E_ALREADY_CLAIMED)]
    fun test_claim_is_void_after_claimless_collect() {
        // Collecting without the Claim spends it: the pot cannot be paid twice.
        let mut scenario = ts::begin(TEST_ADMIN);
        let clock = setup_circle_and_escrow(&mut scenario);
        contribute_as(&mut scenario, TEST_BOB);
        contribute_as(&mut scenario, TEST_CAROL);
        settle_round_as(&mut scenario, TEST_CAROL, &clock);
        collect_as(&mut scenario, TEST_ADMIN, &clock);

        ts::next_tx(&mut scenario, TEST_ADMIN);
        let claim = ts::take_from_sender<Claim<SUI>>(&scenario);
        let mut escrow = ts::take_shared<CycleEscrow<SUI>>(&scenario);
        let payout = redeem_claim(&mut escrow, claim, &clock, ts::ctx(&mut scenario));
        transfer::public_transfer(payout, TEST_ADMIN);
        abort 0
    }

    #[test]
    #[expected_failure(abort_code = E_ALREADY_CLAIMED)]
    fun test_finalize_and_redeem_twice_aborts() {
        let mut scenario = ts::begin(TEST_ADMIN);
        let clock = setup_circle_and_escrow(&mut scenario);
        contribute_as(&mut scenario, TEST_BOB);
        contribute_as(&mut scenario, TEST_CAROL);
        collect_as(&mut scenario, TEST_ADMIN, &clock);
        collect_as(&mut scenario, TEST_ADMIN, &clock);
        abort 0
    }

    #[test]
    #[expected_failure(abort_code = E_NOT_RECIPIENT)]
    fun test_finalize_and_redeem_of_finalized_round_by_non_recipient_aborts() {
        let mut scenario = ts::begin(TEST_ADMIN);
        let clock = setup_circle_and_escrow(&mut scenario);
        contribute_as(&mut scenario, TEST_BOB);
        contribute_as(&mut scenario, TEST_CAROL);
        settle_round_as(&mut scenario, TEST_CAROL, &clock);
        collect_as(&mut scenario, TEST_BOB, &clock);
        abort 0
    }

    #[test]
    #[expected_failure(abort_code = E_CLAIM_EXPIRED)]
    fun test_finalize_and_redeem_after_claim_window_aborts() {
        // Past the window the pot belongs to the refund path, as with a Claim.
        let mut scenario = ts::begin(TEST_ADMIN);
        let mut clock = setup_circle_and_escrow(&mut scenario);
        contribute_as(&mut scenario, TEST_BOB);
        contribute_as(&mut scenario, TEST_CAROL);
        settle_round_as(&mut scenario, TEST_CAROL, &clock);

        clock::set_for_testing(&mut clock, TEST_START_MS + CLAIM_WINDOW_MS + 1);
        collect_as(&mut scenario, TEST_ADMIN, &clock);
        abort 0
    }

    #[test]
    #[expected_failure(abort_code = E_ESCROW_REFUNDED)]
    fun test_finalize_and_redeem_after_expired_refund_aborts() {
        // `refunded` is checked before the expiry, exactly as in redeem_claim.
        let mut scenario = ts::begin(TEST_ADMIN);
        let mut clock = setup_circle_and_escrow(&mut scenario);
        contribute_as(&mut scenario, TEST_BOB);
        contribute_as(&mut scenario, TEST_CAROL);
        settle_round_as(&mut scenario, TEST_CAROL, &clock);

        clock::set_for_testing(&mut clock, TEST_START_MS + CLAIM_WINDOW_MS + 1);
        ts::next_tx(&mut scenario, TEST_CAROL);
        let mut escrow = ts::take_shared<CycleEscrow<SUI>>(&scenario);
        refund_expired_claim(&mut escrow, &clock, ts::ctx(&mut scenario));
        ts::return_shared(escrow);

        collect_as(&mut scenario, TEST_ADMIN, &clock);
        abort 0
    }

    #[test]
    #[expected_failure(abort_code = E_ALREADY_CLAIMED)]
    fun test_refund_after_claimless_collect_aborts() {
        let mut scenario = ts::begin(TEST_ADMIN);
        let mut clock = setup_circle_and_escrow(&mut scenario);
        contribute_as(&mut scenario, TEST_BOB);
        contribute_as(&mut scenario, TEST_CAROL);
        settle_round_as(&mut scenario, TEST_CAROL, &clock);
        collect_as(&mut scenario, TEST_ADMIN, &clock);

        clock::set_for_testing(&mut clock, TEST_START_MS + CLAIM_WINDOW_MS + 1);
        ts::next_tx(&mut scenario, TEST_CAROL);
        let mut escrow = ts::take_shared<CycleEscrow<SUI>>(&scenario);
        refund_expired_claim(&mut escrow, &clock, ts::ctx(&mut scenario));
        abort 0
    }

    // --- compliance gate ----------------------------------------------

    #[test_only]
    fun hash32(): vector<u8> {
        x"0202020202020202020202020202020202020202020202020202020202020202"
    }

    /// tx1 (admin): share a 3-member circle; tx2 (issuer): real
    /// compliance bootstrap (cap + singleton config to TEST_ISSUER);
    /// tx3 (admin): pin the canonical config + flip the circle's
    /// on-chain requires_attestation flag ON, then open the escrow via
    /// the UNGATED entrypoint — the circle flag must force the gate
    /// (and carry the admin's pin) anyway. Returns the test clock
    /// (set to TEST_START_MS).
    #[test_only]
    fun setup_gated_circle_and_escrow(scenario: &mut ts::Scenario): Clock {
        let mut clock = clock::create_for_testing(ts::ctx(scenario));
        clock::set_for_testing(&mut clock, TEST_START_MS);
        circles::share_circle_for_testing(
            vector[TEST_ADMIN, TEST_BOB, TEST_CAROL],
            TEST_CONTRIBUTION,
            TEST_USD_CENTS,
            &clock,
            ts::ctx(scenario)
        );

        ts::next_tx(scenario, TEST_ISSUER);
        compliance::init_for_testing(ts::ctx(scenario));

        ts::next_tx(scenario, TEST_ADMIN);
        let mut circle = ts::take_shared<Circle>(scenario);
        let config = ts::take_shared<ComplianceConfig>(scenario);
        circles::set_requires_attestation(
            &mut circle, &config, true, &clock, ts::ctx(scenario)
        );
        // Deliberately the UNGATED open: a permissionless caller must not
        // be able to mint an ungated escrow for a gated circle.
        open_cycle<SUI>(&circle, &clock, ts::ctx(scenario));
        ts::return_shared(config);
        ts::return_shared(circle);
        clock
    }

    #[test_only]
    fun issue_attestation_to(
        scenario: &mut ts::Scenario,
        subject: address,
        ttl_ms: u64,
        clock: &Clock
    ) {
        ts::next_tx(scenario, TEST_ISSUER);
        let cap = ts::take_from_sender<AttestorCap>(scenario);
        compliance::issue(&cap, subject, hash32(), hash32(), ttl_ms, clock, ts::ctx(scenario));
        ts::return_to_sender(scenario, cap);
    }

    #[test_only]
    fun contribute_with_attestation_as(
        scenario: &mut ts::Scenario,
        who: address,
        clock: &Clock
    ) {
        ts::next_tx(scenario, who);
        let mut escrow = ts::take_shared<CycleEscrow<SUI>>(scenario);
        let config = ts::take_shared<ComplianceConfig>(scenario);
        let attestation = ts::take_from_sender<ComplianceAttestation>(scenario);
        let payment = coin::mint_for_testing<SUI>(TEST_CONTRIBUTION, ts::ctx(scenario));
        contribute_with_attestation(
            &mut escrow, payment, &attestation, &config, clock, ts::ctx(scenario)
        );
        ts::return_to_sender(scenario, attestation);
        ts::return_shared(config);
        ts::return_shared(escrow);
    }

    #[test]
    #[expected_failure(abort_code = E_COMPLIANCE_ATTESTATION_REQUIRED)]
    fun test_gated_circle_rejects_unattested_contributor() {
        let mut scenario = ts::begin(TEST_ADMIN);
        let _clock = setup_gated_circle_and_escrow(&mut scenario);
        // BOB hand-rolls the ungated contribute on a gated circle's escrow.
        contribute_as(&mut scenario, TEST_BOB);
        abort 0
    }

    #[test]
    fun test_gated_circle_full_lifecycle_with_attestations() {
        let mut scenario = ts::begin(TEST_ADMIN);
        let clock = setup_gated_circle_and_escrow(&mut scenario);

        // The UNGATED open inherited the circle's on-chain gate AND the
        // admin-pinned config id.
        ts::next_tx(&mut scenario, TEST_BOB);
        let escrow = ts::take_shared<CycleEscrow<SUI>>(&scenario);
        let config = ts::take_shared<ComplianceConfig>(&scenario);
        assert!(requires_attestation(&escrow), 9260);
        let pin = pinned_compliance_config_id(&escrow);
        assert!(option::is_some(&pin), 9262);
        assert!(*option::borrow(&pin) == object::id(&config), 9263);
        ts::return_shared(config);
        ts::return_shared(escrow);

        issue_attestation_to(&mut scenario, TEST_BOB, TEST_TTL_MS, &clock);
        issue_attestation_to(&mut scenario, TEST_CAROL, TEST_TTL_MS, &clock);
        issue_attestation_to(&mut scenario, TEST_ADMIN, TEST_TTL_MS, &clock);

        // Attested members pass the gate.
        contribute_with_attestation_as(&mut scenario, TEST_BOB, &clock);
        contribute_with_attestation_as(&mut scenario, TEST_CAROL, &clock);

        // The recipient collects with their own attestation.
        ts::next_tx(&mut scenario, TEST_ADMIN);
        let mut escrow = ts::take_shared<CycleEscrow<SUI>>(&scenario);
        let config = ts::take_shared<ComplianceConfig>(&scenario);
        let attestation = ts::take_from_sender<ComplianceAttestation>(&scenario);
        finalize_and_redeem_with_attestation(
            &mut escrow, &attestation, &config, &clock, ts::ctx(&mut scenario)
        );
        assert!(is_claimed(&escrow), 9261);
        ts::return_to_sender(&mut scenario, attestation);
        ts::return_shared(config);
        ts::return_shared(escrow);

        assert_received_refund(&mut scenario, TEST_ADMIN, 2 * TEST_CONTRIBUTION);

        clock::destroy_for_testing(clock);
        ts::end(scenario);
    }

    #[test]
    #[expected_failure(abort_code = E_ATTESTATION_EXPIRED)]
    fun test_gated_contribute_rejects_expired_attestation() {
        let mut scenario = ts::begin(TEST_ADMIN);
        let mut clock = setup_gated_circle_and_escrow(&mut scenario);
        issue_attestation_to(&mut scenario, TEST_BOB, 1_000, &clock);

        // One millisecond past expiry: the pass is dead.
        clock::set_for_testing(&mut clock, TEST_START_MS + 1_001);
        contribute_with_attestation_as(&mut scenario, TEST_BOB, &clock);
        abort 0
    }

    #[test]
    #[expected_failure(abort_code = E_ATTESTATION_WRONG_ISSUER)]
    fun test_gated_contribute_rejects_wrong_issuer() {
        let mut scenario = ts::begin(TEST_ADMIN);
        let clock = setup_gated_circle_and_escrow(&mut scenario);

        // A rogue cap issues BOB a pass from a non-pinned address; the
        // gate must reject it even though the attestation itself is real.
        ts::next_tx(&mut scenario, TEST_ROGUE);
        let rogue_cap = compliance::new_attestor_cap_for_testing(ts::ctx(&mut scenario));
        compliance::issue(
            &rogue_cap, TEST_BOB, hash32(), hash32(), TEST_TTL_MS, &clock,
            ts::ctx(&mut scenario)
        );
        compliance::destroy_attestor_cap_for_testing(rogue_cap);

        contribute_with_attestation_as(&mut scenario, TEST_BOB, &clock);
        abort 0
    }

    #[test]
    #[expected_failure(abort_code = E_ATTESTATION_REVOKED)]
    fun test_gated_contribute_rejects_attestation_revoked_after_cap_transfer() {
        let mut scenario = ts::begin(TEST_ADMIN);
        let clock = setup_gated_circle_and_escrow(&mut scenario);
        issue_attestation_to(&mut scenario, TEST_BOB, TEST_TTL_MS, &clock);

        // The issuance cap moves to the operations multisig...
        ts::next_tx(&mut scenario, TEST_ISSUER);
        let cap = ts::take_from_sender<AttestorCap>(&scenario);
        compliance::transfer_attestor_cap(cap, TEST_MULTISIG, ts::ctx(&mut scenario));

        // ...whose holder revokes BOB's pass by id, even though it was
        // issued by the OLD address and lives in BOB's account.
        ts::next_tx(&mut scenario, TEST_BOB);
        let attestation = ts::take_from_sender<ComplianceAttestation>(&scenario);
        let id = compliance::attestation_id(&attestation);
        ts::return_to_sender(&mut scenario, attestation);

        ts::next_tx(&mut scenario, TEST_MULTISIG);
        let cap = ts::take_from_sender<AttestorCap>(&scenario);
        let mut config = ts::take_shared<ComplianceConfig>(&scenario);
        compliance::revoke(&cap, &mut config, id, &clock, ts::ctx(&mut scenario));
        ts::return_shared(config);
        ts::return_to_sender(&mut scenario, cap);

        contribute_with_attestation_as(&mut scenario, TEST_BOB, &clock);
        abort 0
    }

    #[test]
    #[expected_failure(abort_code = E_COMPLIANCE_ATTESTATION_INVALID)]
    fun test_gated_contribute_rejects_borrowed_attestation() {
        let mut scenario = ts::begin(TEST_ADMIN);
        let clock = setup_gated_circle_and_escrow(&mut scenario);
        issue_attestation_to(&mut scenario, TEST_CAROL, TEST_TTL_MS, &clock);

        // BOB presents CAROL's pass: subject != sender must abort.
        ts::next_tx(&mut scenario, TEST_BOB);
        let mut escrow = ts::take_shared<CycleEscrow<SUI>>(&scenario);
        let config = ts::take_shared<ComplianceConfig>(&scenario);
        let attestation = ts::take_from_address<ComplianceAttestation>(&scenario, TEST_CAROL);
        let payment = coin::mint_for_testing<SUI>(TEST_CONTRIBUTION, ts::ctx(&mut scenario));
        contribute_with_attestation(
            &mut escrow, payment, &attestation, &config, &clock, ts::ctx(&mut scenario)
        );
        abort 0
    }

    #[test]
    #[expected_failure(abort_code = E_COMPLIANCE_ATTESTATION_REQUIRED)]
    fun test_gated_escrow_rejects_ungated_finalize() {
        let mut scenario = ts::begin(TEST_ADMIN);
        let clock = setup_gated_circle_and_escrow(&mut scenario);
        issue_attestation_to(&mut scenario, TEST_BOB, TEST_TTL_MS, &clock);
        issue_attestation_to(&mut scenario, TEST_CAROL, TEST_TTL_MS, &clock);
        contribute_with_attestation_as(&mut scenario, TEST_BOB, &clock);
        contribute_with_attestation_as(&mut scenario, TEST_CAROL, &clock);

        // Fully funded, but the ungated finalize path must stay closed.
        ts::next_tx(&mut scenario, TEST_BOB);
        let mut escrow = ts::take_shared<CycleEscrow<SUI>>(&scenario);
        finalize_to_recipient(&mut escrow, &clock, ts::ctx(&mut scenario));
        abort 0
    }

    /// Regression test for the June 2026 adversarial-review exploit:
    /// a member of a gated circle manufactures a parallel compliance
    /// universe — their own ComplianceConfig (admin + expected_issuer =
    /// themselves) and their own AttestorCap — then self-issues a
    /// "valid" pass and supplies BOTH objects in their own PTB. Every
    /// pre-existing check passes against the rogue config (subject ==
    /// sender, issuer == that config's expected_issuer, not revoked,
    /// not expired); only the escrow's pinned config id stops it.
    /// (On-chain, creating the rogue config at all now also requires
    /// this lineage's UpgradeCap — see the njangi_compliance tests; this
    /// test reaches past that first wall via the test-only init to prove
    /// the second wall holds independently.)
    #[test]
    #[expected_failure(abort_code = E_COMPLIANCE_CONFIG_MISMATCH)]
    fun test_gated_contribute_rejects_fabricated_config() {
        let mut scenario = ts::begin(TEST_ADMIN);
        let clock = setup_gated_circle_and_escrow(&mut scenario);

        // TEST_ROGUE bootstraps their own config + cap...
        ts::next_tx(&mut scenario, TEST_ROGUE);
        compliance::init_for_testing(ts::ctx(&mut scenario));

        // ...and self-issues TEST_BOB (a real circle member) a pass that
        // is perfectly valid against the rogue config.
        ts::next_tx(&mut scenario, TEST_ROGUE);
        let rogue_config_id = option::destroy_some(
            ts::most_recent_id_shared<ComplianceConfig>()
        );
        let rogue_cap = ts::take_from_sender<AttestorCap>(&scenario);
        compliance::issue(
            &rogue_cap, TEST_BOB, hash32(), hash32(), TEST_TTL_MS, &clock,
            ts::ctx(&mut scenario)
        );
        ts::return_to_sender(&mut scenario, rogue_cap);

        // BOB presents the rogue pass + rogue config: the pinned config
        // id must kill it.
        ts::next_tx(&mut scenario, TEST_BOB);
        let mut escrow = ts::take_shared<CycleEscrow<SUI>>(&scenario);
        let rogue_config = ts::take_shared_by_id<ComplianceConfig>(
            &scenario, rogue_config_id
        );
        let attestation = ts::take_from_sender<ComplianceAttestation>(&scenario);
        let payment = coin::mint_for_testing<SUI>(TEST_CONTRIBUTION, ts::ctx(&mut scenario));
        contribute_with_attestation(
            &mut escrow, payment, &attestation, &rogue_config, &clock,
            ts::ctx(&mut scenario)
        );
        abort 0
    }

    /// Opt-in gate on an UNGATED circle: the opener's presented config
    /// becomes the escrow's pin.
    #[test]
    fun test_open_cycle_with_gate_pins_opener_config() {
        let mut scenario = ts::begin(TEST_ADMIN);
        let mut clock = clock::create_for_testing(ts::ctx(&mut scenario));
        clock::set_for_testing(&mut clock, TEST_START_MS);
        circles::share_circle_for_testing(
            vector[TEST_ADMIN, TEST_BOB, TEST_CAROL],
            TEST_CONTRIBUTION,
            TEST_USD_CENTS,
            &clock,
            ts::ctx(&mut scenario)
        );

        ts::next_tx(&mut scenario, TEST_ISSUER);
        compliance::init_for_testing(ts::ctx(&mut scenario));

        ts::next_tx(&mut scenario, TEST_ADMIN);
        let circle = ts::take_shared<Circle>(&scenario);
        let config = ts::take_shared<ComplianceConfig>(&scenario);
        open_cycle_with_gate<SUI>(&circle, &config, &clock, ts::ctx(&mut scenario));
        ts::return_shared(circle);

        ts::next_tx(&mut scenario, TEST_ADMIN);
        let escrow = ts::take_shared<CycleEscrow<SUI>>(&scenario);
        assert!(requires_attestation(&escrow), 9270);
        let pin = pinned_compliance_config_id(&escrow);
        assert!(option::is_some(&pin), 9271);
        assert!(*option::borrow(&pin) == object::id(&config), 9272);
        ts::return_shared(escrow);
        ts::return_shared(config);

        clock::destroy_for_testing(clock);
        ts::end(scenario);
    }

    // --- arithmetic guards -------------------------------------------

    #[test_only]
    public fun pow10_for_testing(exp: u8): u64 { pow10(exp) }

    #[test]
    fun test_pow10_in_range() {
        assert!(pow10_for_testing(0) == 1, 9240);
        assert!(pow10_for_testing(4) == 10_000, 9241);
        assert!(pow10_for_testing(19) == 10_000_000_000_000_000_000, 9242);
    }

    #[test]
    #[expected_failure(abort_code = E_AMOUNT_OVERFLOW)]
    fun test_pow10_overflow_aborts() {
        pow10_for_testing(20);
    }

    #[test]
    fun test_open_cycle_stable_derives_target_from_usd() {
        let mut scenario = ts::begin(TEST_ADMIN);
        let mut clock = clock::create_for_testing(ts::ctx(&mut scenario));
        clock::set_for_testing(&mut clock, TEST_START_MS);
        circles::share_circle_for_testing(
            vector[TEST_ADMIN, TEST_BOB, TEST_CAROL],
            TEST_CONTRIBUTION,
            TEST_USD_CENTS, // $2.50
            &clock,
            ts::ctx(&mut scenario)
        );

        ts::next_tx(&mut scenario, TEST_ADMIN);
        let circle = ts::take_shared<Circle>(&scenario);
        open_cycle_stable<SUI>(&circle, 6, &clock, ts::ctx(&mut scenario));
        ts::return_shared(circle);

        // 250 cents at 6 decimals => 250 * 10^4 = 2_500_000 base units.
        ts::next_tx(&mut scenario, TEST_ADMIN);
        let escrow = ts::take_shared<CycleEscrow<SUI>>(&scenario);
        assert!(contribution_amount(&escrow) == 2_500_000, 9250);
        ts::return_shared(escrow);

        clock::destroy_for_testing(clock);
        ts::end(scenario);
    }

    #[test]
    #[expected_failure(abort_code = E_INVALID_DECIMALS)]
    fun test_open_cycle_stable_rejects_oversized_decimals() {
        let mut scenario = ts::begin(TEST_ADMIN);
        let mut clock = clock::create_for_testing(ts::ctx(&mut scenario));
        clock::set_for_testing(&mut clock, TEST_START_MS);
        circles::share_circle_for_testing(
            vector[TEST_ADMIN, TEST_BOB, TEST_CAROL],
            TEST_CONTRIBUTION,
            TEST_USD_CENTS,
            &clock,
            ts::ctx(&mut scenario)
        );

        ts::next_tx(&mut scenario, TEST_ADMIN);
        let circle = ts::take_shared<Circle>(&scenario);
        open_cycle_stable<SUI>(&circle, 19, &clock, ts::ctx(&mut scenario));
        abort 0
    }

    #[test]
    #[expected_failure(abort_code = E_AMOUNT_OVERFLOW)]
    fun test_open_cycle_stable_overflow_aborts() {
        let mut scenario = ts::begin(TEST_ADMIN);
        let mut clock = clock::create_for_testing(ts::ctx(&mut scenario));
        clock::set_for_testing(&mut clock, TEST_START_MS);
        // $20.00 at 18 decimals would need 2000 * 10^16 > u64::MAX.
        circles::share_circle_for_testing(
            vector[TEST_ADMIN, TEST_BOB, TEST_CAROL],
            TEST_CONTRIBUTION,
            2_000,
            &clock,
            ts::ctx(&mut scenario)
        );

        ts::next_tx(&mut scenario, TEST_ADMIN);
        let circle = ts::take_shared<Circle>(&scenario);
        open_cycle_stable<SUI>(&circle, 18, &clock, ts::ctx(&mut scenario));
        abort 0
    }

    // ----------------------------------------------------------
    // End-to-end: the escrow rail across the lap-1 -> lap-2 boundary.
    //
    // Every step is a real entrypoint: security deposits through
    // circles::member_deposit_security_deposit into a real custody wallet,
    // each round through open_cycle_indexed -> contribute ->
    // finalize_and_redeem -> advance_circle_after_claim, the pause produced
    // by the last advance of the lap, and circles::resume_cycle. Before the
    // 2026-09 fix resume_cycle cleared deposit_paid on everyone, so these
    // would fail at the first deposit assertion after resume.
    // ----------------------------------------------------------

    #[test_only] use njangi::njangi_custody::{Self as custody, CustodyWallet};
    #[test_only] use njangi::njangi_members as members;

    #[test_only] const TEST_DAVE: address = @0xDA4E;
    // share_circle_for_testing sets security_deposit = contribution / 2.
    #[test_only] const TEST_DEPOSIT: u64 = 500_000_000;

    /// tx1 (admin): share the ACTIVE circle plus its custody wallet.
    #[test_only]
    fun setup_circle_with_wallet(scenario: &mut ts::Scenario, roster: vector<address>): Clock {
        let mut clock = clock::create_for_testing(ts::ctx(scenario));
        clock::set_for_testing(&mut clock, TEST_START_MS);
        let circle_id = circles::share_circle_for_testing(
            roster,
            TEST_CONTRIBUTION,
            TEST_USD_CENTS,
            &clock,
            ts::ctx(scenario)
        );
        custody::create_custody_wallet(circle_id, TEST_START_MS, ts::ctx(scenario));
        clock
    }

    #[test_only]
    fun deposit_security_sui_as(scenario: &mut ts::Scenario, who: address, clock: &Clock) {
        ts::next_tx(scenario, who);
        let mut circle = ts::take_shared<Circle>(scenario);
        let mut wallet = ts::take_shared<CustodyWallet>(scenario);
        let deposit = coin::mint_for_testing<SUI>(TEST_DEPOSIT, ts::ctx(scenario));
        circles::legacy_deposit_for_testing<SUI>(
            &mut circle, &mut wallet, deposit, clock, ts::ctx(scenario)
        );
        ts::return_shared(circle);
        ts::return_shared(wallet);
    }

    #[test_only]
    fun assert_deposit_held(circle: &Circle, who: address, code: u64) {
        let member = circles::get_member(circle, who);
        assert!(members::has_paid_deposit(member), code);
        assert!(members::get_deposit_balance(member) == TEST_DEPOSIT, code + 1);
    }

    #[test_only]
    fun assert_all_deposits_held(circle: &Circle, roster: &vector<address>, code: u64) {
        let mut i = 0;
        while (i < vector::length(roster)) {
            assert_deposit_held(circle, *vector::borrow(roster, i), code + (i * 2));
            i = i + 1;
        };
    }

    /// One complete round on the escrow rail for the circle's current
    /// recipient: open, every other seated member pays in, the recipient
    /// collects (asserting the pot is one contribution per payer), and a
    /// bystander advances the rotation. Checks the round is the expected
    /// (cycle, recipient) pair before opening so a wrong pointer is caught
    /// where it happens, not three rounds later.
    #[test_only]
    fun run_escrow_round(
        scenario: &mut ts::Scenario,
        roster: &vector<address>,
        expected_cycle: u64,
        expected_recipient: address,
        clock: &Clock
    ) {
        ts::next_tx(scenario, expected_recipient);
        let mut circle = ts::take_shared<Circle>(scenario);
        assert!(circles::get_current_cycle(&circle) == expected_cycle, 9700);
        assert!(!circles::is_paused_after_cycle(&circle), 9701);
        let recipient_opt = circles::get_next_payout_recipient(&circle);
        assert!(option::is_some(&recipient_opt), 9702);
        assert!(*option::borrow(&recipient_opt) == expected_recipient, 9703);
        open_cycle_indexed<SUI>(&mut circle, clock, ts::ctx(scenario));
        ts::return_shared(circle);

        let n = vector::length(roster);
        let mut i = 0;
        while (i < n) {
            let who = *vector::borrow(roster, i);
            if (who != expected_recipient) {
                contribute_as(scenario, who);
            };
            i = i + 1;
        };

        ts::next_tx(scenario, expected_recipient);
        let mut escrow = ts::take_shared<CycleEscrow<SUI>>(scenario);
        assert!(cycle_no(&escrow) == expected_cycle, 9704);
        assert!(recipient(&escrow) == expected_recipient, 9705);
        assert!(required_contributors(&escrow) == n - 1, 9706);
        finalize_and_redeem(&mut escrow, clock, ts::ctx(scenario));
        assert!(is_claimed(&escrow), 9707);
        ts::return_shared(escrow);
        assert_received_refund(scenario, expected_recipient, (n - 1) * TEST_CONTRIBUTION);

        // Whoever is first in the roster and not the recipient pays the gas.
        let bystander = if (*vector::borrow(roster, 0) == expected_recipient) {
            *vector::borrow(roster, 1)
        } else {
            *vector::borrow(roster, 0)
        };
        ts::next_tx(scenario, bystander);
        let mut circle = ts::take_shared<Circle>(scenario);
        let escrow = ts::take_shared<CycleEscrow<SUI>>(scenario);
        advance_circle_after_claim(&mut circle, &escrow, clock, ts::ctx(scenario));
        ts::return_shared(escrow);
        ts::return_shared(circle);
    }

    #[test]
    fun test_escrow_rail_runs_lap_two_after_resume_with_deposits_held() {
        let roster = vector[TEST_ADMIN, TEST_BOB, TEST_CAROL];
        let mut scenario = ts::begin(TEST_ADMIN);
        let mut clock = setup_circle_with_wallet(&mut scenario, roster);
        deposit_security_sui_as(&mut scenario, TEST_ADMIN, &clock);
        deposit_security_sui_as(&mut scenario, TEST_BOB, &clock);
        deposit_security_sui_as(&mut scenario, TEST_CAROL, &clock);

        // Lap 1: three rounds, one per seat, a week apart.
        run_escrow_round(&mut scenario, &roster, 1, TEST_ADMIN, &clock);
        clock::increment_for_testing(&mut clock, TEST_SEVEN_DAYS_MS);
        run_escrow_round(&mut scenario, &roster, 1, TEST_BOB, &clock);
        clock::increment_for_testing(&mut clock, TEST_SEVEN_DAYS_MS);
        run_escrow_round(&mut scenario, &roster, 1, TEST_CAROL, &clock);

        // The last advance pauses the circle. Deposits are untouched.
        ts::next_tx(&mut scenario, TEST_ADMIN);
        let mut circle = ts::take_shared<Circle>(&scenario);
        assert!(circles::is_paused_after_cycle(&circle), 9710);
        assert!(circles::get_current_cycle(&circle) == 1, 9711);
        assert!(circles::get_current_position(&circle) == 2, 9712);
        assert_all_deposits_held(&circle, &roster, 9720);

        // Resume: cycle 2 from the top, and NOBODY owes a new deposit.
        circles::resume_cycle(&mut circle, &clock, ts::ctx(&mut scenario));
        assert!(!circles::is_paused_after_cycle(&circle), 9730);
        assert!(circles::get_current_cycle(&circle) == 2, 9731);
        assert!(circles::get_current_position(&circle) == 0, 9732);
        assert_all_deposits_held(&circle, &roster, 9740);
        ts::return_shared(circle);

        // Lap 2 on the same rail, with no deposit step for anyone.
        clock::increment_for_testing(&mut clock, TEST_SEVEN_DAYS_MS);
        run_escrow_round(&mut scenario, &roster, 2, TEST_ADMIN, &clock);
        clock::increment_for_testing(&mut clock, TEST_SEVEN_DAYS_MS);
        run_escrow_round(&mut scenario, &roster, 2, TEST_BOB, &clock);
        clock::increment_for_testing(&mut clock, TEST_SEVEN_DAYS_MS);
        run_escrow_round(&mut scenario, &roster, 2, TEST_CAROL, &clock);

        // Lap 2 completes exactly like lap 1: paused again, deposits still
        // held, six escrows in the circle's record.
        ts::next_tx(&mut scenario, TEST_ADMIN);
        let circle = ts::take_shared<Circle>(&scenario);
        assert!(circles::is_paused_after_cycle(&circle), 9750);
        assert!(circles::get_current_cycle(&circle) == 2, 9751);
        assert_all_deposits_held(&circle, &roster, 9760);
        assert!(vector::length(&circles::get_escrow_history(&circle)) == 6, 9770);
        ts::return_shared(circle);

        clock::destroy_for_testing(clock);
        ts::end(scenario);
    }

    #[test]
    fun test_member_admitted_between_laps_deposits_after_resume_and_joins_lap_two() {
        let lap_one = vector[TEST_ADMIN, TEST_BOB, TEST_CAROL];
        let lap_two = vector[TEST_ADMIN, TEST_BOB, TEST_CAROL, TEST_DAVE];
        let mut scenario = ts::begin(TEST_ADMIN);
        let mut clock = setup_circle_with_wallet(&mut scenario, lap_one);
        deposit_security_sui_as(&mut scenario, TEST_ADMIN, &clock);
        deposit_security_sui_as(&mut scenario, TEST_BOB, &clock);
        deposit_security_sui_as(&mut scenario, TEST_CAROL, &clock);

        run_escrow_round(&mut scenario, &lap_one, 1, TEST_ADMIN, &clock);
        clock::increment_for_testing(&mut clock, TEST_SEVEN_DAYS_MS);
        run_escrow_round(&mut scenario, &lap_one, 1, TEST_BOB, &clock);
        clock::increment_for_testing(&mut clock, TEST_SEVEN_DAYS_MS);
        run_escrow_round(&mut scenario, &lap_one, 1, TEST_CAROL, &clock);

        // Between laps the admin admits DAVE and seats them last.
        ts::next_tx(&mut scenario, TEST_ADMIN);
        let mut circle = ts::take_shared<Circle>(&scenario);
        assert!(circles::is_paused_after_cycle(&circle), 9780);
        circles::set_max_members_for_testing(&mut circle, 4);
        circles::admin_approve_member(&mut circle, TEST_DAVE, &clock, ts::ctx(&mut scenario));
        circles::set_rotation_position(&mut circle, TEST_DAVE, 3, &clock, ts::ctx(&mut scenario));
        assert!(!members::has_paid_deposit(circles::get_member(&circle, TEST_DAVE)), 9781);

        // Resume keeps the newcomer's obligation and everyone else's deposit.
        circles::resume_cycle(&mut circle, &clock, ts::ctx(&mut scenario));
        assert!(circles::get_current_cycle(&circle) == 2, 9782);
        assert!(!members::has_paid_deposit(circles::get_member(&circle, TEST_DAVE)), 9783);
        assert_all_deposits_held(&circle, &lap_one, 9790);
        ts::return_shared(circle);

        // DAVE can post it now (balance 0) and is then held like the others.
        deposit_security_sui_as(&mut scenario, TEST_DAVE, &clock);
        ts::next_tx(&mut scenario, TEST_ADMIN);
        let circle = ts::take_shared<Circle>(&scenario);
        assert_all_deposits_held(&circle, &lap_two, 9800);
        ts::return_shared(circle);

        // Lap 2 has four seats: DAVE pays into the first three rounds and
        // collects the fourth, after which the circle pauses again.
        clock::increment_for_testing(&mut clock, TEST_SEVEN_DAYS_MS);
        run_escrow_round(&mut scenario, &lap_two, 2, TEST_ADMIN, &clock);
        clock::increment_for_testing(&mut clock, TEST_SEVEN_DAYS_MS);
        run_escrow_round(&mut scenario, &lap_two, 2, TEST_BOB, &clock);
        clock::increment_for_testing(&mut clock, TEST_SEVEN_DAYS_MS);
        run_escrow_round(&mut scenario, &lap_two, 2, TEST_CAROL, &clock);
        clock::increment_for_testing(&mut clock, TEST_SEVEN_DAYS_MS);
        run_escrow_round(&mut scenario, &lap_two, 2, TEST_DAVE, &clock);

        ts::next_tx(&mut scenario, TEST_ADMIN);
        let circle = ts::take_shared<Circle>(&scenario);
        assert!(circles::is_paused_after_cycle(&circle), 9810);
        assert!(circles::get_current_cycle(&circle) == 2, 9811);
        assert_all_deposits_held(&circle, &lap_two, 9820);
        ts::return_shared(circle);

        clock::destroy_for_testing(clock);
        ts::end(scenario);
    }
}
