// Shared goals under the launch limits: who may open and pay into a goal, how
// much it can hold, that every goal ends by itself, and that payouts and
// refunds never depend on the limits.
//
// Like njangi_launch_limits_tests, these start from the production
// `init_registry`, not the open test registry.
#[test_only]
module njangi::njangi_goal_limits_tests {
    use sui::test_scenario::{Self as ts, Scenario};
    use sui::clock::{Self, Clock};
    use sui::coin::{Self, Coin};
    use sui::sui::SUI;

    use njangi::njangi_compliance::{Self as compliance, ComplianceConfig};
    use njangi::njangi_goal_pool::{Self as goals, GoalPool};
    use njangi::njangi_price_validator::{Self as pv, AssetRegistry};
    use njangi::njangi_core as core;

    public struct TESTUSDC has drop {}

    const OPERATOR: address = @0x0FE;
    const ORGANIZER: address = @0xA11CE;
    const BOB: address = @0xB0B;
    const CAROL: address = @0xCA801;
    const STRANGER: address = @0x5A5A;

    const DOLLAR: u64 = 1_000_000;
    const DAY: u64 = 86_400_000;
    const NOW: u64 = 1_000_000;

    const AMOUNT: u8 = 0;
    const DATE: u8 = 1;
    const AMOUNT_BY_DATE: u8 = 2;

    // ---------------- helpers ----------------

    /// $100 a contribution, $1,000 held; organizer, Bob and Carol invited.
    fun start(): (Scenario, Clock) {
        let mut scenario = ts::begin(OPERATOR);
        let mut clock = clock::create_for_testing(ts::ctx(&mut scenario));
        clock::set_for_testing(&mut clock, NOW);
        pv::init_registry(ts::ctx(&mut scenario));
        ts::next_tx(&mut scenario, OPERATOR);
        let mut registry = ts::take_shared<AssetRegistry>(&scenario);
        let cap = sui::package::test_publish(object::id_from_address(@njangi), ts::ctx(&mut scenario));
        pv::bless_canonical(&mut registry, &cap, ts::ctx(&mut scenario));
        transfer::public_transfer(cap, OPERATOR);
        pv::register_asset_for_testing<TESTUSDC>(&mut registry, 6, 7, ts::ctx(&mut scenario));
        set_limits(&mut registry, 100, 1_000, &mut scenario);
        pv::invite_accounts(&mut registry, vector[ORGANIZER, BOB, CAROL], ts::ctx(&mut scenario));
        ts::return_shared(registry);
        (scenario, clock)
    }

    fun set_limits(registry: &mut AssetRegistry, contribution: u64, funds: u64, scenario: &mut Scenario) {
        pv::set_asset_limits(
            registry, core::coin_type_bytes<TESTUSDC>(), contribution * DOLLAR, funds * DOLLAR, ts::ctx(scenario)
        );
    }

    fun finish(scenario: Scenario, clock: Clock) {
        clock::destroy_for_testing(clock);
        ts::end(scenario);
    }

    fun open_as<T>(
        scenario: &mut Scenario, who: address, beneficiary: address,
        kind: u8, target: u64, date: u64, deadline: u64, clock: &Clock
    ) {
        ts::next_tx(scenario, who);
        let registry = ts::take_shared<AssetRegistry>(scenario);
        goals::open_goal<T>(b"goal", beneficiary, kind, target, date, deadline, &registry, clock, ts::ctx(scenario));
        ts::return_shared(registry);
    }

    /// $300 for Carol within 30 days, or everyone is refunded.
    fun open_amount_goal(scenario: &mut Scenario, clock: &Clock) {
        open_as<TESTUSDC>(scenario, ORGANIZER, CAROL, AMOUNT, 300 * DOLLAR, 0, NOW + 30 * DAY, clock);
    }

    fun open_date_goal(scenario: &mut Scenario, clock: &Clock) {
        open_as<TESTUSDC>(scenario, ORGANIZER, CAROL, DATE, 0, NOW + 30 * DAY, 0, clock);
    }

    fun pay_units(scenario: &mut Scenario, who: address, amount: u64, clock: &Clock) {
        ts::next_tx(scenario, who);
        let mut pool = ts::take_shared<GoalPool<TESTUSDC>>(scenario);
        let registry = ts::take_shared<AssetRegistry>(scenario);
        let payment = coin::mint_for_testing<TESTUSDC>(amount, ts::ctx(scenario));
        goals::contribute_to_goal(&mut pool, payment, &registry, clock, ts::ctx(scenario));
        ts::return_shared(registry);
        ts::return_shared(pool);
    }

    fun pay(scenario: &mut Scenario, who: address, dollars: u64, clock: &Clock) {
        pay_units(scenario, who, dollars * DOLLAR, clock)
    }

    fun release_as(scenario: &mut Scenario, who: address, clock: &Clock) {
        ts::next_tx(scenario, who);
        let mut pool = ts::take_shared<GoalPool<TESTUSDC>>(scenario);
        goals::release(&mut pool, clock, ts::ctx(scenario));
        ts::return_shared(pool);
    }

    fun expire_as(scenario: &mut Scenario, who: address, clock: &Clock) {
        ts::next_tx(scenario, who);
        let mut pool = ts::take_shared<GoalPool<TESTUSDC>>(scenario);
        goals::cancel_after_deadline(&mut pool, clock, ts::ctx(scenario));
        ts::return_shared(pool);
    }

    fun refund_as(scenario: &mut Scenario, who: address) {
        ts::next_tx(scenario, who);
        let mut pool = ts::take_shared<GoalPool<TESTUSDC>>(scenario);
        goals::claim_refund(&mut pool, ts::ctx(scenario));
        ts::return_shared(pool);
    }

    fun assert_received(scenario: &mut Scenario, who: address, dollars: u64) {
        ts::next_tx(scenario, who);
        let coin = ts::take_from_address<Coin<TESTUSDC>>(scenario, who);
        assert!(coin::value(&coin) == dollars * DOLLAR, 1);
        ts::return_to_address(who, coin);
    }

    /// The operator shuts everything: nobody invited, tiny limits, coin off.
    fun lock_down(scenario: &mut Scenario) {
        ts::next_tx(scenario, OPERATOR);
        let mut registry = ts::take_shared<AssetRegistry>(scenario);
        pv::uninvite_accounts(&mut registry, vector[ORGANIZER, BOB, CAROL], ts::ctx(scenario));
        set_limits(&mut registry, 1, 1, scenario);
        pv::set_asset_enabled(&mut registry, core::coin_type_bytes<TESTUSDC>(), false, ts::ctx(scenario));
        ts::return_shared(registry);
    }

    // ---------------- the happy paths ----------------

    #[test]
    fun test_amount_goal_fills_and_pays_the_beneficiary() {
        let (mut scenario, clock) = start();
        open_amount_goal(&mut scenario, &clock);
        pay(&mut scenario, ORGANIZER, 100, &clock);
        pay(&mut scenario, BOB, 100, &clock);
        pay(&mut scenario, BOB, 100, &clock);
        release_as(&mut scenario, STRANGER, &clock);
        assert_received(&mut scenario, CAROL, 300);
        finish(scenario, clock);
    }

    #[test]
    fun test_a_goal_can_fill_to_exactly_the_funds_limit() {
        let (mut scenario, clock) = start();
        open_as<TESTUSDC>(&mut scenario, ORGANIZER, CAROL, AMOUNT, 1_000 * DOLLAR, 0, NOW + 30 * DAY, &clock);
        let mut i = 0;
        while (i < 10) { pay(&mut scenario, BOB, 100, &clock); i = i + 1; };
        release_as(&mut scenario, BOB, &clock);
        assert_received(&mut scenario, CAROL, 1_000);
        finish(scenario, clock);
    }

    // ---------------- who may put money in ----------------

    #[test]
    #[expected_failure(abort_code = 113, location = njangi::njangi_price_validator)]
    fun test_uninvited_account_cannot_open() {
        let (mut scenario, clock) = start();
        open_as<TESTUSDC>(&mut scenario, STRANGER, CAROL, DATE, 0, NOW + DAY, 0, &clock);
        abort 0
    }

    #[test]
    #[expected_failure(abort_code = 113, location = njangi::njangi_price_validator)]
    fun test_beneficiary_must_be_invited() {
        let (mut scenario, clock) = start();
        open_as<TESTUSDC>(&mut scenario, ORGANIZER, STRANGER, DATE, 0, NOW + DAY, 0, &clock);
        abort 0
    }

    #[test]
    #[expected_failure(abort_code = 113, location = njangi::njangi_price_validator)]
    fun test_uninvited_account_cannot_contribute() {
        let (mut scenario, clock) = start();
        open_date_goal(&mut scenario, &clock);
        pay(&mut scenario, STRANGER, 1, &clock);
        abort 0
    }

    /// Anyone can create a registry of their own; only the blessed one counts.
    #[test]
    #[expected_failure(abort_code = 109, location = njangi::njangi_price_validator)]
    fun test_a_registry_of_ones_own_does_not_work() {
        let (mut scenario, clock) = start();
        open_date_goal(&mut scenario, &clock);
        ts::next_tx(&mut scenario, STRANGER);
        let fake_id = pv::init_registry_for_testing(ts::ctx(&mut scenario));
        ts::next_tx(&mut scenario, STRANGER);
        let mut fake = ts::take_shared_by_id<AssetRegistry>(&scenario, fake_id);
        pv::register_asset_for_testing<TESTUSDC>(&mut fake, 6, 7, ts::ctx(&mut scenario));
        let mut pool = ts::take_shared<GoalPool<TESTUSDC>>(&scenario);
        let payment = coin::mint_for_testing<TESTUSDC>(DOLLAR, ts::ctx(&mut scenario));
        goals::contribute_to_goal(&mut pool, payment, &fake, &clock, ts::ctx(&mut scenario));
        abort 0
    }

    // ---------------- how much ----------------

    #[test]
    #[expected_failure(abort_code = 116, location = njangi::njangi_price_validator)]
    fun test_target_over_the_funds_limit() {
        let (mut scenario, clock) = start();
        open_as<TESTUSDC>(&mut scenario, ORGANIZER, CAROL, AMOUNT, 1_000 * DOLLAR + 1, 0, NOW + DAY, &clock);
        abort 0
    }

    #[test]
    #[expected_failure(abort_code = 115, location = njangi::njangi_price_validator)]
    fun test_contribution_over_the_limit() {
        let (mut scenario, clock) = start();
        open_date_goal(&mut scenario, &clock);
        pay_units(&mut scenario, BOB, 100 * DOLLAR + 1, &clock);
        abort 0
    }

    /// A date goal has no target, so its total is what the limit bounds.
    #[test]
    #[expected_failure(abort_code = 116, location = njangi::njangi_price_validator)]
    fun test_date_goal_cannot_grow_past_the_funds_limit() {
        let (mut scenario, clock) = start();
        open_date_goal(&mut scenario, &clock);
        let mut i = 0;
        while (i < 10) { pay(&mut scenario, BOB, 100, &clock); i = i + 1; };
        pay_units(&mut scenario, BOB, 1, &clock);
        abort 0
    }

    /// The registry starts with SUI registered but approved for nothing.
    #[test]
    #[expected_failure(abort_code = 110, location = njangi::njangi_price_validator)]
    fun test_coin_not_approved_for_payments_cannot_hold_a_goal() {
        let (mut scenario, clock) = start();
        open_as<SUI>(&mut scenario, ORGANIZER, CAROL, DATE, 0, NOW + DAY, 0, &clock);
        abort 0
    }

    // ---------------- every goal ends by itself ----------------

    #[test]
    #[expected_failure(abort_code = 523, location = njangi::njangi_goal_pool)]
    fun test_amount_goal_needs_a_refund_deadline() {
        let (mut scenario, clock) = start();
        open_as<TESTUSDC>(&mut scenario, ORGANIZER, CAROL, AMOUNT, 300 * DOLLAR, 0, 0, &clock);
        abort 0
    }

    #[test]
    #[expected_failure(abort_code = 524, location = njangi::njangi_goal_pool)]
    fun test_deadline_over_a_year_away() {
        let (mut scenario, clock) = start();
        open_as<TESTUSDC>(&mut scenario, ORGANIZER, CAROL, AMOUNT, 300 * DOLLAR, 0, NOW + 366 * DAY + 1, &clock);
        abort 0
    }

    #[test]
    #[expected_failure(abort_code = 524, location = njangi::njangi_goal_pool)]
    fun test_release_date_over_a_year_away() {
        let (mut scenario, clock) = start();
        open_as<TESTUSDC>(&mut scenario, ORGANIZER, CAROL, AMOUNT_BY_DATE, 300 * DOLLAR, NOW + 366 * DAY + 1, 0, &clock);
        abort 0
    }

    #[test]
    fun test_a_goal_can_last_a_full_year() {
        let (mut scenario, clock) = start();
        open_as<TESTUSDC>(&mut scenario, ORGANIZER, CAROL, DATE, 0, NOW + 366 * DAY, 0, &clock);
        finish(scenario, clock);
    }

    #[test]
    #[expected_failure(abort_code = 514, location = njangi::njangi_goal_pool)]
    fun test_goal_with_a_release_date_takes_no_deadline() {
        let (mut scenario, clock) = start();
        open_as<TESTUSDC>(&mut scenario, ORGANIZER, CAROL, DATE, 0, NOW + 30 * DAY, NOW + DAY, &clock);
        abort 0
    }

    /// The organizer disappears: anyone opens the refunds, and each
    /// contributor gets back exactly what they put in.
    #[test]
    fun test_missed_goal_refunds_without_the_organizer() {
        let (mut scenario, mut clock) = start();
        open_amount_goal(&mut scenario, &clock);
        pay(&mut scenario, BOB, 100, &clock);
        pay(&mut scenario, CAROL, 50, &clock);
        clock::set_for_testing(&mut clock, NOW + 30 * DAY + 1);
        expire_as(&mut scenario, BOB, &clock);
        refund_as(&mut scenario, BOB);
        refund_as(&mut scenario, CAROL);
        assert_received(&mut scenario, BOB, 100);
        assert_received(&mut scenario, CAROL, 50);
        finish(scenario, clock);
    }

    // ---------------- no money into a decided goal ----------------

    /// Otherwise the beneficiary could top up a failed goal and take the pot
    /// before anyone opens the refunds.
    #[test]
    #[expected_failure(abort_code = 525, location = njangi::njangi_goal_pool)]
    fun test_no_top_up_after_the_deadline() {
        let (mut scenario, mut clock) = start();
        open_amount_goal(&mut scenario, &clock);
        pay(&mut scenario, BOB, 100, &clock);
        pay(&mut scenario, BOB, 100, &clock);
        clock::set_for_testing(&mut clock, NOW + 30 * DAY + 1);
        pay(&mut scenario, CAROL, 100, &clock);
        abort 0
    }

    #[test]
    #[expected_failure(abort_code = 518, location = njangi::njangi_goal_pool)]
    fun test_no_contribution_once_the_goal_is_met() {
        let (mut scenario, mut clock) = start();
        open_date_goal(&mut scenario, &clock);
        clock::set_for_testing(&mut clock, NOW + 30 * DAY);
        pay(&mut scenario, BOB, 1, &clock);
        abort 0
    }

    // ---------------- limits never touch money already in ----------------

    #[test]
    fun test_lockdown_does_not_block_a_payout() {
        let (mut scenario, mut clock) = start();
        open_date_goal(&mut scenario, &clock);
        pay(&mut scenario, BOB, 100, &clock);
        lock_down(&mut scenario);
        clock::set_for_testing(&mut clock, NOW + 30 * DAY);
        release_as(&mut scenario, BOB, &clock);
        assert_received(&mut scenario, CAROL, 100);
        finish(scenario, clock);
    }

    #[test]
    fun test_lockdown_does_not_block_a_refund() {
        let (mut scenario, clock) = start();
        open_amount_goal(&mut scenario, &clock);
        pay(&mut scenario, BOB, 100, &clock);
        lock_down(&mut scenario);
        ts::next_tx(&mut scenario, ORGANIZER);
        let mut pool = ts::take_shared<GoalPool<TESTUSDC>>(&scenario);
        goals::cancel(&mut pool, &clock, ts::ctx(&mut scenario));
        ts::return_shared(pool);
        refund_as(&mut scenario, BOB);
        assert_received(&mut scenario, BOB, 100);
        finish(scenario, clock);
    }

    // ---------------- the verification-gated twins ----------------

    fun open_gated(scenario: &mut Scenario, who: address, clock: &Clock) {
        ts::next_tx(scenario, OPERATOR);
        compliance::init_for_testing(ts::ctx(scenario));
        ts::next_tx(scenario, who);
        let registry = ts::take_shared<AssetRegistry>(scenario);
        let config = ts::take_shared<ComplianceConfig>(scenario);
        goals::open_goal_with_gate<TESTUSDC>(
            b"goal", CAROL, DATE, 0, NOW + DAY, 0, &config, &registry, clock, ts::ctx(scenario)
        );
        ts::return_shared(config);
        ts::return_shared(registry);
    }

    #[test]
    #[expected_failure(abort_code = 113, location = njangi::njangi_price_validator)]
    fun test_gated_open_reads_the_invite_list_too() {
        let (mut scenario, clock) = start();
        open_gated(&mut scenario, STRANGER, &clock);
        abort 0
    }

    #[test]
    #[expected_failure(abort_code = 519, location = njangi::njangi_goal_pool)]
    fun test_gated_goal_refuses_the_plain_contribution() {
        let (mut scenario, clock) = start();
        open_gated(&mut scenario, ORGANIZER, &clock);
        pay(&mut scenario, BOB, 1, &clock);
        abort 0
    }

    // ---------------- the old doors are shut ----------------

    #[test]
    #[expected_failure(abort_code = 89, location = njangi::njangi_goal_pool)]
    fun test_old_open_is_retired() {
        let (mut scenario, clock) = start();
        goals::open<TESTUSDC>(b"goal", CAROL, DATE, 0, NOW + DAY, 0, &clock, ts::ctx(&mut scenario));
        abort 0
    }

    #[test]
    #[expected_failure(abort_code = 89, location = njangi::njangi_goal_pool)]
    fun test_old_contribute_is_retired() {
        let (mut scenario, clock) = start();
        open_date_goal(&mut scenario, &clock);
        ts::next_tx(&mut scenario, BOB);
        let mut pool = ts::take_shared<GoalPool<TESTUSDC>>(&scenario);
        let payment = coin::mint_for_testing<TESTUSDC>(DOLLAR, ts::ctx(&mut scenario));
        goals::contribute(&mut pool, payment, ts::ctx(&mut scenario));
        abort 0
    }
}
