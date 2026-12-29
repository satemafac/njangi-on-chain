// The pace of a circle: one round, so one payout, per week, per 2 weeks or
// per calendar month, whatever the number of members. The schedule used to
// divide the period by the member count, so "monthly" sent the whole circle
// round in a month and "every 2 weeks" paid out weekly.
#[test_only]
module njangi::njangi_round_pace_tests {
    use sui::test_scenario::{Self as ts, Scenario};
    use sui::clock::{Self, Clock};
    use njangi::njangi_circles::{Self as circles, Circle};
    use njangi::njangi_core as core;

    const WEEKLY: u64 = 0;
    const MONTHLY: u64 = 1;
    const QUARTERLY: u64 = 2;
    const EVERY_2_WEEKS: u64 = 3;

    const ADMIN: address = @0xA;
    const DAY: u64 = 86_400_000;

    fun date(y: u64, m: u64, d: u64): u64 { core::date_to_timestamp(y, m, d) }

    #[test]
    fun test_first_round_every_2_weeks_is_on_the_next_chosen_weekday() {
        // Monday 2027-01-04. A circle started on the Tuesday, or later on the
        // Monday itself, is due the Monday after, not three weeks out.
        let monday = date(2027, 1, 4);
        assert!(core::get_weekday(monday) == 0, 0);
        assert!(core::calculate_next_payout_time(EVERY_2_WEEKS, 0, monday + DAY) == monday + 7 * DAY, 1);
        assert!(core::calculate_next_payout_time(EVERY_2_WEEKS, 0, monday + 1) == monday + 7 * DAY, 2);
        assert!(core::calculate_next_payout_time(EVERY_2_WEEKS, 0, monday - DAY) == monday, 3);
    }

    #[test]
    fun test_next_round_is_one_full_period_later() {
        let monday = date(2027, 1, 4);
        assert!(core::next_round_time(WEEKLY, 0, monday, monday) == monday + 7 * DAY, 0);
        assert!(core::next_round_time(EVERY_2_WEEKS, 0, monday, monday) == monday + 14 * DAY, 1);
        // The calendar day holds across short months, leap years and New Year.
        assert!(core::next_round_time(MONTHLY, 28, date(2027, 1, 28), 0) == date(2027, 2, 28), 2);
        assert!(core::next_round_time(MONTHLY, 28, date(2027, 2, 28), 0) == date(2027, 3, 28), 3);
        assert!(core::next_round_time(MONTHLY, 1, date(2028, 2, 1), 0) == date(2028, 3, 1), 4);
        assert!(core::next_round_time(MONTHLY, 1, date(2027, 12, 1), 0) == date(2028, 1, 1), 5);
        assert!(core::next_round_time(QUARTERLY, 15, date(2027, 11, 15), 0) == date(2028, 2, 15), 6);
    }

    #[test]
    fun test_missed_dates_are_skipped_and_the_rhythm_is_kept() {
        let monday = date(2027, 1, 4);
        // Collected 30 days late: 14 and 28 days on have passed, 42 has not.
        assert!(core::next_round_time(EVERY_2_WEEKS, 0, monday, monday + 30 * DAY) == monday + 42 * DAY, 0);
        // The result is always ahead: a date equal to now is skipped too.
        assert!(core::next_round_time(WEEKLY, 0, monday, monday + 7 * DAY) == monday + 14 * DAY, 1);
        assert!(core::next_round_time(MONTHLY, 1, date(2027, 1, 1), date(2027, 4, 10)) == date(2027, 5, 1), 2);
    }

    #[test]
    fun test_a_date_off_the_chosen_day_returns_to_it() {
        // Circles paused under v13 carry the moment of the pause, and its
        // monthly circles carry dates a third of a month apart.
        let wednesday = date(2027, 1, 6) + 12_345;
        assert!(core::next_round_time(WEEKLY, 0, wednesday, wednesday) == date(2027, 1, 11), 0);
        assert!(core::next_round_time(EVERY_2_WEEKS, 0, wednesday, wednesday) == date(2027, 1, 18), 1);
        assert!(core::next_round_time(MONTHLY, 1, wednesday, wednesday) == date(2027, 2, 1), 2);
    }

    /// A running circle of `members`, on `cycle_length`, first due `first`.
    fun circle_on(cycle_length: u64, day: u64, first: u64, members: vector<address>): (Scenario, Clock) {
        let mut scenario = ts::begin(ADMIN);
        let mut clock = clock::create_for_testing(ts::ctx(&mut scenario));
        clock::set_for_testing(&mut clock, first - 7 * DAY);
        circles::share_circle_for_testing(members, 1_000_000_000, 100, &clock, ts::ctx(&mut scenario));
        ts::next_tx(&mut scenario, ADMIN);
        let mut circle = ts::take_shared<Circle>(&scenario);
        circles::set_cycle_schedule_for_testing(&mut circle, cycle_length, day);
        assert!(circles::get_next_payout_time(&circle) == first, 100);
        ts::return_shared(circle);
        ts::next_tx(&mut scenario, ADMIN);
        (scenario, clock)
    }

    /// Everyone collects two days before the due date, for two laps with a
    /// resume in between; every due date must be the next one in `dates`.
    fun run_two_laps(cycle_length: u64, day: u64, members: vector<address>, dates: vector<u64>) {
        let first = *vector::borrow(&dates, 0);
        let (mut scenario, mut clock) = circle_on(cycle_length, day, first, members);
        let mut circle = ts::take_shared<Circle>(&scenario);
        let n = vector::length(&members);
        let mut i = 0;
        while (i < 2 * n) {
            let due = circles::get_next_payout_time(&circle);
            assert!(due == *vector::borrow(&dates, i), i);
            clock::set_for_testing(&mut clock, due - 2 * DAY);
            circles::advance_rotation_position_and_cycle(&mut circle, *vector::borrow(&members, i % n), &clock);
            if (i == n - 1) {
                circles::resume_cycle(&mut circle, &clock, ts::ctx(&mut scenario));
            };
            i = i + 1;
        };
        ts::return_shared(circle);
        clock::destroy_for_testing(clock);
        ts::end(scenario);
    }

    #[test]
    fun test_monthly_circle_pays_out_once_a_calendar_month() {
        run_two_laps(MONTHLY, 1, vector[ADMIN, @0xB, @0xC, @0xD, @0xE], vector[
            date(2027, 1, 1), date(2027, 2, 1), date(2027, 3, 1), date(2027, 4, 1), date(2027, 5, 1),
            date(2027, 6, 1), date(2027, 7, 1), date(2027, 8, 1), date(2027, 9, 1), date(2027, 10, 1),
        ]);
    }

    #[test]
    fun test_every_2_weeks_circle_pays_out_every_2_weeks() {
        let m = date(2027, 1, 4);
        run_two_laps(EVERY_2_WEEKS, 0, vector[ADMIN, @0xB, @0xC], vector[
            m, m + 14 * DAY, m + 28 * DAY, m + 42 * DAY, m + 56 * DAY, m + 70 * DAY,
        ]);
    }

    #[test]
    fun test_weekly_circle_still_pays_out_every_week() {
        let m = date(2027, 1, 4);
        run_two_laps(WEEKLY, 0, vector[ADMIN, @0xB, @0xC], vector[
            m, m + 7 * DAY, m + 14 * DAY, m + 21 * DAY, m + 28 * DAY, m + 35 * DAY,
        ]);
    }

    #[test]
    fun test_a_long_break_between_laps_resumes_on_the_next_regular_date() {
        let members = vector[ADMIN, @0xB, @0xC];
        let (mut scenario, mut clock) = circle_on(MONTHLY, 1, date(2027, 1, 1), members);
        let mut circle = ts::take_shared<Circle>(&scenario);
        let mut i = 0;
        while (i < 3) {
            circles::advance_rotation_position_and_cycle(&mut circle, *vector::borrow(&members, i), &clock);
            i = i + 1;
        };
        assert!(circles::get_next_payout_time(&circle) == date(2027, 4, 1), 0);
        clock::set_for_testing(&mut clock, date(2027, 6, 10));
        circles::resume_cycle(&mut circle, &clock, ts::ctx(&mut scenario));
        assert!(circles::get_next_payout_time(&circle) == date(2027, 7, 1), 1);
        ts::return_shared(circle);
        clock::destroy_for_testing(clock);
        ts::end(scenario);
    }
}
