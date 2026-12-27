// Launch limits: the invite list and the per-asset amount limits on the
// canonical AssetRegistry, where they are enforced, and what they must never
// touch (payouts, refunds, a running circle's rounds).
//
// These start from the production `init_registry`, not the open test
// registry the other suites use.
#[test_only]
module njangi::njangi_launch_limits_tests {
    use sui::test_scenario::{Self as ts, Scenario};
    use sui::clock::{Self, Clock};
    use sui::coin::{Self, Coin};

    use njangi::njangi_circles::{Self as circles, Circle};
    use njangi::njangi_custody::CustodyWallet;
    use njangi::njangi_cycle_escrow::{Self as escrow, CycleEscrow};
    use njangi::njangi_price_validator::{Self as pv, AssetRegistry};
    use njangi::njangi_core as core;

    public struct TESTUSDC has drop {}

    const OPERATOR: address = @0x0FE;
    const ADMIN: address = @0xA11CE;
    const BOB: address = @0xB0B;
    const CAROL: address = @0xCA801;
    const DAVE: address = @0xDA4E;
    const STRANGER: address = @0x5A5A;

    const DOLLAR: u64 = 1_000_000;
    const MAX_CONTRIBUTION: u64 = 100_000_000;   // $100
    const MAX_CIRCLE_FUNDS: u64 = 1_000_000_000; // $1,000

    // ---------------- helpers ----------------

    fun start(): (Scenario, Clock) {
        let mut scenario = ts::begin(OPERATOR);
        let mut clock = clock::create_for_testing(ts::ctx(&mut scenario));
        clock::set_for_testing(&mut clock, 1_000_000);
        (scenario, clock)
    }

    fun finish(scenario: Scenario, clock: Clock) {
        clock::destroy_for_testing(clock);
        ts::end(scenario);
    }

    /// A blessed registry as a fresh publish leaves it: nobody invited, no
    /// limits set.
    fun fresh_registry(scenario: &mut Scenario) {
        ts::next_tx(scenario, OPERATOR);
        pv::init_registry(ts::ctx(scenario));
        ts::next_tx(scenario, OPERATOR);
        let mut registry = ts::take_shared<AssetRegistry>(scenario);
        let cap = sui::package::test_publish(object::id_from_address(@njangi), ts::ctx(scenario));
        pv::bless_canonical(&mut registry, &cap, ts::ctx(scenario));
        transfer::public_transfer(cap, OPERATOR);
        ts::return_shared(registry);
    }

    fun usdc(): vector<u8> { core::coin_type_bytes<TESTUSDC>() }

    fun launch_registry(scenario: &mut Scenario, invited: vector<address>) {
        fresh_registry(scenario);
        ts::next_tx(scenario, OPERATOR);
        let mut registry = ts::take_shared<AssetRegistry>(scenario);
        pv::register_asset_for_testing<TESTUSDC>(&mut registry, 6, 7, ts::ctx(scenario));
        pv::set_asset_limits(&mut registry, usdc(), MAX_CONTRIBUTION, MAX_CIRCLE_FUNDS, ts::ctx(scenario));
        pv::invite_accounts(&mut registry, invited, ts::ctx(scenario));
        ts::return_shared(registry);
    }

    fun create_as<T>(scenario: &mut Scenario, who: address, dollars: u64, deposit_dollars: u64, max_members: u64, clock: &Clock) {
        ts::next_tx(scenario, who);
        let registry = ts::take_shared<AssetRegistry>(scenario);
        circles::create_circle_with_asset<T>(
            b"launch circle", b"USD",
            dollars * 100, dollars * 100, deposit_dollars * 100, deposit_dollars * 100,
            dollars * DOLLAR, deposit_dollars * DOLLAR,
            0, 0, 0, max_members, 0, vector[false, false],
            option::none(), option::none(), option::none(), option::none(),
            false, true, 5_184_000_000, option::some(BOB), // away protection (60 days), required
            &registry, clock, ts::ctx(scenario)
        );
        ts::return_shared(registry);
    }

    fun seat(scenario: &mut Scenario, who: address, position: u64, clock: &Clock) {
        ts::next_tx(scenario, ADMIN);
        let mut circle = ts::take_shared<Circle>(scenario);
        circles::admin_approve_member(&mut circle, who, clock, ts::ctx(scenario));
        circles::set_rotation_position(&mut circle, who, position, clock, ts::ctx(scenario));
        ts::return_shared(circle);
    }

    fun post_as(scenario: &mut Scenario, who: address, amount: u64, clock: &Clock) {
        ts::next_tx(scenario, who);
        let mut circle = ts::take_shared<Circle>(scenario);
        let mut wallet = ts::take_shared<CustodyWallet>(scenario);
        let registry = ts::take_shared<AssetRegistry>(scenario);
        let deposit = coin::mint_for_testing<TESTUSDC>(amount, ts::ctx(scenario));
        circles::post_security_deposit<TESTUSDC>(&mut circle, &mut wallet, &registry, deposit, clock, ts::ctx(scenario));
        ts::return_shared(registry);
        ts::return_shared(wallet);
        ts::return_shared(circle);
    }

    fun activate(scenario: &mut Scenario, clock: &Clock) {
        ts::next_tx(scenario, ADMIN);
        let mut circle = ts::take_shared<Circle>(scenario);
        circles::activate_circle(&mut circle, clock, ts::ctx(scenario));
        ts::return_shared(circle);
    }

    fun running_circle(scenario: &mut Scenario, clock: &Clock) {
        launch_registry(scenario, vector[ADMIN, BOB, CAROL]);
        create_as<TESTUSDC>(scenario, ADMIN, 100, 50, 5, clock);
        seat(scenario, BOB, 1, clock);
        seat(scenario, CAROL, 2, clock);
        post_as(scenario, ADMIN, 50 * DOLLAR, clock);
        post_as(scenario, BOB, 50 * DOLLAR, clock);
        post_as(scenario, CAROL, 50 * DOLLAR, clock);
        activate(scenario, clock);
    }

    fun open_as(scenario: &mut Scenario, who: address, clock: &Clock): ID {
        ts::next_tx(scenario, who);
        let mut circle = ts::take_shared<Circle>(scenario);
        let registry = ts::take_shared<AssetRegistry>(scenario);
        escrow::open_round<TESTUSDC>(&mut circle, &registry, clock, ts::ctx(scenario));
        ts::return_shared(registry);
        ts::return_shared(circle);
        ts::next_tx(scenario, who);
        option::destroy_some(ts::most_recent_id_shared<CycleEscrow<TESTUSDC>>())
    }

    fun pay_as(scenario: &mut Scenario, who: address, round_id: ID, clock: &Clock) {
        ts::next_tx(scenario, who);
        let circle = ts::take_shared<Circle>(scenario);
        let mut round = ts::take_shared_by_id<CycleEscrow<TESTUSDC>>(scenario, round_id);
        let payment = coin::mint_for_testing<TESTUSDC>(100 * DOLLAR, ts::ctx(scenario));
        escrow::contribute_round<TESTUSDC>(&circle, &mut round, payment, clock, ts::ctx(scenario));
        ts::return_shared(round);
        ts::return_shared(circle);
    }

    fun uninvite(scenario: &mut Scenario, accounts: vector<address>) {
        ts::next_tx(scenario, OPERATOR);
        let mut registry = ts::take_shared<AssetRegistry>(scenario);
        pv::uninvite_accounts(&mut registry, accounts, ts::ctx(scenario));
        ts::return_shared(registry);
    }

    fun collect_and_advance(scenario: &mut Scenario, who: address, round_id: ID, clock: &Clock) {
        ts::next_tx(scenario, who);
        let mut round = ts::take_shared_by_id<CycleEscrow<TESTUSDC>>(scenario, round_id);
        escrow::finalize_and_redeem<TESTUSDC>(&mut round, clock, ts::ctx(scenario));
        ts::return_shared(round);
        ts::next_tx(scenario, who);
        let mut circle = ts::take_shared<Circle>(scenario);
        let round = ts::take_shared_by_id<CycleEscrow<TESTUSDC>>(scenario, round_id);
        escrow::advance_circle_after_claim<TESTUSDC>(&mut circle, &round, clock, ts::ctx(scenario));
        ts::return_shared(round);
        ts::return_shared(circle);
    }

    // ---------------- fails closed ----------------

    #[test]
    #[expected_failure(abort_code = 113, location = njangi::njangi_price_validator)]
    fun test_unconfigured_registry_is_invite_only() {
        let (mut scenario, clock) = start();
        launch_registry(&mut scenario, vector[]);
        create_as<TESTUSDC>(&mut scenario, ADMIN, 100, 50, 5, &clock);
        abort 0
    }

    #[test]
    #[expected_failure(abort_code = 114, location = njangi::njangi_price_validator)]
    fun test_asset_without_limits_cannot_settle_a_circle() {
        let (mut scenario, clock) = start();
        fresh_registry(&mut scenario);
        ts::next_tx(&mut scenario, OPERATOR);
        let mut registry = ts::take_shared<AssetRegistry>(&scenario);
        // SUI is seeded by init_registry; it gets its roles but no limits.
        pv::set_asset_flags(&mut registry, core::coin_type_bytes<sui::sui::SUI>(), 3, ts::ctx(&mut scenario));
        pv::invite_accounts(&mut registry, vector[ADMIN], ts::ctx(&mut scenario));
        assert!(!pv::is_open_access(&registry), 1);
        ts::return_shared(registry);
        create_as<sui::sui::SUI>(&mut scenario, ADMIN, 100, 50, 5, &clock);
        abort 0
    }

    // ---------------- amount limits ----------------

    #[test]
    fun test_circle_exactly_at_both_limits_is_created() {
        let (mut scenario, clock) = start();
        launch_registry(&mut scenario, vector[ADMIN]);
        // 7 members: 7 * $50 deposits + 6 * $100 shares = $950.
        create_as<TESTUSDC>(&mut scenario, ADMIN, 100, 50, 7, &clock);
        // 5 members: 5 * $120 + 4 * $100 = $1,000 exactly.
        create_as<TESTUSDC>(&mut scenario, ADMIN, 100, 120, 5, &clock);
        ts::next_tx(&mut scenario, ADMIN);
        let circle = ts::take_shared<Circle>(&scenario);
        assert!(circles::circle_funds_limit(&circle) == option::some(MAX_CIRCLE_FUNDS), 1);
        ts::return_shared(circle);
        finish(scenario, clock);
    }

    #[test]
    #[expected_failure(abort_code = 115, location = njangi::njangi_price_validator)]
    fun test_contribution_over_limit_is_refused() {
        let (mut scenario, clock) = start();
        launch_registry(&mut scenario, vector[ADMIN]);
        create_as<TESTUSDC>(&mut scenario, ADMIN, 101, 51, 3, &clock);
        abort 0
    }

    #[test]
    #[expected_failure(abort_code = 116, location = njangi::njangi_price_validator)]
    fun test_too_many_members_for_the_circle_limit_is_refused() {
        let (mut scenario, clock) = start();
        launch_registry(&mut scenario, vector[ADMIN]);
        create_as<TESTUSDC>(&mut scenario, ADMIN, 100, 50, 8, &clock); // $1,100
        abort 0
    }

    #[test]
    #[expected_failure(abort_code = 116, location = njangi::njangi_price_validator)]
    fun test_oversized_deposit_is_refused() {
        let (mut scenario, clock) = start();
        launch_registry(&mut scenario, vector[ADMIN]);
        create_as<TESTUSDC>(&mut scenario, ADMIN, 1, 334, 3, &clock); // $1,004
        abort 0
    }

    #[test]
    #[expected_failure(abort_code = 97, location = njangi::njangi_circles)]
    fun test_seats_cannot_be_raised_past_the_circle_limit() {
        let (mut scenario, clock) = start();
        launch_registry(&mut scenario, vector[ADMIN]);
        create_as<TESTUSDC>(&mut scenario, ADMIN, 100, 50, 5, &clock);
        ts::next_tx(&mut scenario, ADMIN);
        let mut circle = ts::take_shared<Circle>(&scenario);
        circles::admin_set_max_members(&mut circle, 7, &clock, ts::ctx(&mut scenario)); // $950: fine
        circles::admin_set_max_members(&mut circle, 8, &clock, ts::ctx(&mut scenario)); // $1,100
        abort 0
    }

    #[test]
    #[expected_failure(abort_code = 56, location = njangi::njangi_circles)]
    fun test_seats_cannot_be_raised_past_the_protocol_maximum() {
        let (mut scenario, clock) = start();
        launch_registry(&mut scenario, vector[ADMIN]);
        create_as<TESTUSDC>(&mut scenario, ADMIN, 1, 1, 5, &clock);
        ts::next_tx(&mut scenario, ADMIN);
        let mut circle = ts::take_shared<Circle>(&scenario);
        circles::admin_set_max_members(&mut circle, core::get_max_members() + 1, &clock, ts::ctx(&mut scenario));
        abort 0
    }

    // ---------------- invite list ----------------

    #[test]
    #[expected_failure(abort_code = 113, location = njangi::njangi_price_validator)]
    fun test_uninvited_member_cannot_post_a_deposit() {
        let (mut scenario, clock) = start();
        launch_registry(&mut scenario, vector[ADMIN]);
        create_as<TESTUSDC>(&mut scenario, ADMIN, 100, 50, 5, &clock);
        seat(&mut scenario, BOB, 1, &clock);
        post_as(&mut scenario, BOB, 50 * DOLLAR, &clock);
        abort 0
    }

    #[test]
    fun test_open_access_lets_anyone_in_and_can_be_closed_again() {
        let (mut scenario, clock) = start();
        launch_registry(&mut scenario, vector[BOB]);
        ts::next_tx(&mut scenario, OPERATOR);
        let mut registry = ts::take_shared<AssetRegistry>(&scenario);
        pv::set_open_access(&mut registry, true, ts::ctx(&mut scenario));
        pv::set_open_access(&mut registry, true, ts::ctx(&mut scenario)); // idempotent
        ts::return_shared(registry);
        create_as<TESTUSDC>(&mut scenario, STRANGER, 100, 50, 5, &clock);
        ts::next_tx(&mut scenario, OPERATOR);
        let mut registry = ts::take_shared<AssetRegistry>(&scenario);
        pv::set_open_access(&mut registry, false, ts::ctx(&mut scenario));
        assert!(!pv::is_open_access(&registry), 1);
        assert!(pv::is_invited(&registry, BOB) && !pv::is_invited(&registry, STRANGER), 2);
        // Inviting twice and removing someone absent are both harmless.
        pv::invite_accounts(&mut registry, vector[BOB, DAVE, DAVE], ts::ctx(&mut scenario));
        pv::uninvite_accounts(&mut registry, vector[DAVE, STRANGER], ts::ctx(&mut scenario));
        assert!(pv::is_invited(&registry, BOB) && !pv::is_invited(&registry, DAVE), 3);
        ts::return_shared(registry);
        finish(scenario, clock);
    }

    /// Taking everyone off the list and lowering the limit mid-circle: the
    /// round still opens, fills and pays out, and the deposits come back.
    #[test]
    fun test_uninviting_and_lower_limits_never_touch_a_running_circle() {
        let (mut scenario, clock) = start();
        running_circle(&mut scenario, &clock);
        uninvite(&mut scenario, vector[ADMIN, BOB, CAROL]);
        ts::next_tx(&mut scenario, OPERATOR);
        let mut registry = ts::take_shared<AssetRegistry>(&scenario);
        pv::set_asset_limits(&mut registry, usdc(), 1, 1, ts::ctx(&mut scenario));
        ts::return_shared(registry);

        let round = open_as(&mut scenario, BOB, &clock);
        pay_as(&mut scenario, BOB, round, &clock);
        pay_as(&mut scenario, CAROL, round, &clock);
        collect_and_advance(&mut scenario, ADMIN, round, &clock);
        ts::next_tx(&mut scenario, ADMIN);
        let pot = ts::take_from_address<Coin<TESTUSDC>>(&scenario, ADMIN);
        assert!(coin::value(&pot) == 200 * DOLLAR, 1);
        coin::burn_for_testing(pot);

        // Emergency stop, then every deposit back.
        ts::next_tx(&mut scenario, ADMIN);
        let mut circle = ts::take_shared<Circle>(&scenario);
        circles::propose_emergency_stop(&mut circle, &clock, ts::ctx(&mut scenario));
        ts::return_shared(circle);
        let voters = vector[BOB, CAROL];
        let mut i = 0;
        while (i < 2) {
            ts::next_tx(&mut scenario, *vector::borrow(&voters, i));
            let mut circle = ts::take_shared<Circle>(&scenario);
            circles::vote_emergency_stop(&mut circle, true, &clock, ts::ctx(&mut scenario));
            ts::return_shared(circle);
            i = i + 1;
        };
        ts::next_tx(&mut scenario, BOB);
        let mut circle = ts::take_shared<Circle>(&scenario);
        let mut wallet = ts::take_shared<CustodyWallet>(&scenario);
        circles::stop_for_recovery(&mut circle, &clock, ts::ctx(&mut scenario));
        circles::refund_asset<TESTUSDC>(&mut circle, &mut wallet, &clock, ts::ctx(&mut scenario));
        ts::return_shared(wallet);
        ts::return_shared(circle);
        ts::next_tx(&mut scenario, BOB);
        let back = ts::take_from_address<Coin<TESTUSDC>>(&scenario, CAROL);
        assert!(coin::value(&back) == 50 * DOLLAR, 2);
        coin::burn_for_testing(back);
        finish(scenario, clock);
    }

    // Runs one full lap, admits DAVE while paused and starts the next lap.
    fun lap_then_admit_dave(scenario: &mut Scenario, clock: &Clock) {
        running_circle(scenario, clock);
        let members = vector[ADMIN, BOB, CAROL];
        let mut r = 0;
        while (r < 3) {
            let recipient = *vector::borrow(&members, r);
            let round = open_as(scenario, ADMIN, clock);
            let mut m = 0;
            while (m < 3) {
                if (m != r) { pay_as(scenario, *vector::borrow(&members, m), round, clock) };
                m = m + 1;
            };
            collect_and_advance(scenario, recipient, round, clock);
            r = r + 1;
        };
        seat(scenario, DAVE, 3, clock);
        ts::next_tx(scenario, ADMIN);
        let mut circle = ts::take_shared<Circle>(scenario);
        circles::resume_cycle(&mut circle, clock, ts::ctx(scenario));
        ts::return_shared(circle);
    }

    /// The deposit is where the invite list is checked, so a member admitted
    /// between laps must not reach a round without one.
    #[test]
    #[expected_failure(abort_code = 244, location = njangi::njangi_cycle_escrow)]
    fun test_round_does_not_open_with_a_seat_that_never_posted_a_deposit() {
        let (mut scenario, clock) = start();
        lap_then_admit_dave(&mut scenario, &clock);
        open_as(&mut scenario, ADMIN, &clock);
        abort 0
    }

    /// Same rule through the older open entrypoint, which takes no registry.
    #[test]
    #[expected_failure(abort_code = 244, location = njangi::njangi_cycle_escrow)]
    fun test_older_open_entrypoint_has_the_same_deposit_rule() {
        let (mut scenario, clock) = start();
        lap_then_admit_dave(&mut scenario, &clock);
        ts::next_tx(&mut scenario, ADMIN);
        let mut circle = ts::take_shared<Circle>(&scenario);
        escrow::open_cycle_indexed<TESTUSDC>(&mut circle, &clock, ts::ctx(&mut scenario));
        abort 0
    }

    #[test]
    fun test_round_opens_once_the_new_member_is_invited_and_deposits() {
        let (mut scenario, clock) = start();
        lap_then_admit_dave(&mut scenario, &clock);
        ts::next_tx(&mut scenario, OPERATOR);
        let mut registry = ts::take_shared<AssetRegistry>(&scenario);
        pv::invite_accounts(&mut registry, vector[DAVE], ts::ctx(&mut scenario));
        ts::return_shared(registry);
        post_as(&mut scenario, DAVE, 50 * DOLLAR, &clock);
        open_as(&mut scenario, ADMIN, &clock);
        finish(scenario, clock);
    }

    // ---------------- who may change them ----------------

    #[test]
    #[expected_failure(abort_code = 106, location = njangi::njangi_price_validator)]
    fun test_only_the_registry_admin_invites() {
        let (mut scenario, _clock) = start();
        launch_registry(&mut scenario, vector[]);
        ts::next_tx(&mut scenario, STRANGER);
        let mut registry = ts::take_shared<AssetRegistry>(&scenario);
        pv::invite_accounts(&mut registry, vector[STRANGER], ts::ctx(&mut scenario));
        abort 0
    }

    #[test]
    #[expected_failure(abort_code = 106, location = njangi::njangi_price_validator)]
    fun test_only_the_registry_admin_uninvites() {
        let (mut scenario, _clock) = start();
        launch_registry(&mut scenario, vector[BOB]);
        ts::next_tx(&mut scenario, STRANGER);
        let mut registry = ts::take_shared<AssetRegistry>(&scenario);
        pv::uninvite_accounts(&mut registry, vector[BOB], ts::ctx(&mut scenario));
        abort 0
    }

    #[test]
    #[expected_failure(abort_code = 106, location = njangi::njangi_price_validator)]
    fun test_only_the_registry_admin_opens_access() {
        let (mut scenario, _clock) = start();
        launch_registry(&mut scenario, vector[]);
        ts::next_tx(&mut scenario, STRANGER);
        let mut registry = ts::take_shared<AssetRegistry>(&scenario);
        pv::set_open_access(&mut registry, true, ts::ctx(&mut scenario));
        abort 0
    }

    #[test]
    #[expected_failure(abort_code = 106, location = njangi::njangi_price_validator)]
    fun test_only_the_registry_admin_sets_limits() {
        let (mut scenario, _clock) = start();
        launch_registry(&mut scenario, vector[]);
        ts::next_tx(&mut scenario, STRANGER);
        let mut registry = ts::take_shared<AssetRegistry>(&scenario);
        pv::set_asset_limits(&mut registry, usdc(), 1, 1, ts::ctx(&mut scenario));
        abort 0
    }

    #[test]
    #[expected_failure(abort_code = 117, location = njangi::njangi_price_validator)]
    fun test_limits_must_make_sense() {
        let (mut scenario, _clock) = start();
        launch_registry(&mut scenario, vector[]);
        ts::next_tx(&mut scenario, OPERATOR);
        let mut registry = ts::take_shared<AssetRegistry>(&scenario);
        pv::set_asset_limits(&mut registry, usdc(), 2, 1, ts::ctx(&mut scenario));
        abort 0
    }
}
