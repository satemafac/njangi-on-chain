module njangi::njangi_core {
    use sui::package::{Self, UpgradeCap};
    // ----------------------------------------------------------
    // Constants and Error codes
    // ----------------------------------------------------------
    const MIN_MEMBERS: u64 = 3;
    const MAX_MEMBERS: u64 = 20;
    
    // SUI specific constants
    const DECIMAL_SCALING: u64 = 1_000_000_000; // 10^9 for SUI decimals
    
    // Error constants (common to multiple modules)
    const ENotAdmin: u64 = 7;
    const EInvalidDecimalPrecision: u64 = 23;
    const EDecimalConversionOverflow: u64 = 24;
    const MAX_U64: u64 = 0xFFFF_FFFF_FFFF_FFFF;
    const MAX_DECIMAL_SHIFT: u8 = 18;
    
    // Time constants (all in milliseconds)
    const MS_PER_DAY: u64 = 86_400_000;       // 24 * 60 * 60 * 1000
    const MS_PER_WEEK: u64 = 604_800_000;     // 7  * 24 * 60 * 60 * 1000
    const MS_PER_BI_WEEK: u64 = 1_209_600_000;  // 14 * 24 * 60 * 60 * 1000
    const MS_PER_MONTH: u64 = 2_419_200_000;   // 28 * 24 * 60 * 60 * 1000
    public fun ms_per_day(): u64 { MS_PER_DAY }
    public fun ms_per_week(): u64 { MS_PER_WEEK }
    public fun ms_per_bi_week(): u64 { MS_PER_BI_WEEK }
    public fun ms_per_month(): u64 { MS_PER_MONTH }

    // Day constants (as u64 for consistent % operations)
    const DAYS_IN_WEEK: u64 = 7;
    const DAYS_IN_MONTH: u64 = 28;
    public fun days_in_month(): u64 { DAYS_IN_MONTH }
    
    // Member status constants
    const MEMBER_STATUS_ACTIVE: u8 = 0;
    const MEMBER_STATUS_PENDING: u8 = 1;  // New status for members who joined without deposit
    const MEMBER_STATUS_SUSPENDED: u8 = 2;
    const MEMBER_STATUS_EXITED: u8 = 3;
    public fun member_status_active(): u8 { MEMBER_STATUS_ACTIVE }
    public fun member_status_pending(): u8 { MEMBER_STATUS_PENDING }
    public fun member_status_suspended(): u8 { MEMBER_STATUS_SUSPENDED }
    public fun member_status_exited(): u8 { MEMBER_STATUS_EXITED }

    // Milestone type constants
    const MILESTONE_TYPE_MONETARY: u8 = 0;
    const MILESTONE_TYPE_TIME: u8 = 1;
    public fun milestone_type_monetary(): u8 { MILESTONE_TYPE_MONETARY }
    public fun milestone_type_time(): u8 { MILESTONE_TYPE_TIME }
    
    // Custody operation types
    const CUSTODY_OP_DEPOSIT: u8 = 0;
    const CUSTODY_OP_WITHDRAWAL: u8 = 1;
    const CUSTODY_OP_STABLECOIN_DEPOSIT: u8 = 3;
    public fun custody_op_deposit(): u8 { CUSTODY_OP_DEPOSIT }
    public fun custody_op_withdrawal(): u8 { CUSTODY_OP_WITHDRAWAL }
    public fun custody_op_stablecoin_deposit(): u8 { CUSTODY_OP_STABLECOIN_DEPOSIT }

    // ----------------------------------------------------------
    // Helper functions to handle SUI decimal scaling
    // ----------------------------------------------------------
    public fun to_decimals(amount: u64): u64 {
        // DECIMAL_SCALING is 10^9 (1_000_000_000).
        // Max u64 is 18,446,744,073,709,551,615, so any amount above
        // 18,446,744,073 whole units would overflow when scaled.
        //
        // Audit fix: this used to silently CLAMP oversized amounts to the
        // max scaled value, corrupting the caller's number without any
        // signal. Financial code must abort loudly instead — callers
        // (auction minimum bids, milestone targets) should never see a
        // different value than the one they asked for.
        assert!(amount <= MAX_U64 / DECIMAL_SCALING, EDecimalConversionOverflow);
        amount * DECIMAL_SCALING
    }

    public fun from_decimals(amount: u64): u64 {
        amount / DECIMAL_SCALING
    }
    
    // ----------------------------------------------------------
    // Time/Date Helper Functions
    // ----------------------------------------------------------
    
    // Convert timestamp to (year, month, day) tuple
    #[allow(unused_assignment)]
    public fun timestamp_to_date(timestamp: u64): (u64, u64, u64) {
        // Start with Unix epoch: January 1, 1970
        let mut total_days = timestamp / MS_PER_DAY;
        
        // Initial values
        let mut year = 1970;
        let mut month = 1;
        let mut day = 1; // This is used at the end, so keep it
        
        // Calculate year
        while (true) {
            let days_in_year = if (is_leap_year(year)) { 366 } else { 365 };
            if (total_days >= days_in_year) {
                total_days = total_days - days_in_year;
                year = year + 1;
            } else {
                break
            }
        };
        
        // Calculate month
        let mut month_days = vector[31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
        if (is_leap_year(year)) {
            // Update February for leap year
            let feb_days = vector::borrow_mut(&mut month_days, 1);
            *feb_days = 29;
        };
        
        while (month <= 12) {
            let days_in_month = *vector::borrow(&month_days, month - 1);
            if (total_days >= days_in_month) {
                total_days = total_days - days_in_month;
                month = month + 1;
            } else {
                break
            }
        };
        
        // Calculate day (1-based)
        day = total_days + 1;
        
        (year, month, day)
    }

    // Convert (year, month, day) to timestamp
    public fun date_to_timestamp(year: u64, month: u64, day: u64): u64 {
        // Calculate days since epoch (Jan 1, 1970)
        let mut days: u64 = 0;
        
        // Add days for years
        let mut y = 1970;
        while (y < year) {
            days = days + if (is_leap_year(y)) { 366 } else { 365 };
            y = y + 1;
        };
        
        // Add days for months
        let mut month_days = vector[31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
        if (is_leap_year(year)) {
            // Update February for leap year
            let feb_days = vector::borrow_mut(&mut month_days, 1);
            *feb_days = 29;
        };
        
        let mut m = 1;
        while (m < month) {
            days = days + *vector::borrow(&month_days, m - 1);
            m = m + 1;
        };
        
        // Add days of current month
        days = days + (day - 1);
        
        // Convert to milliseconds
        days * MS_PER_DAY
    }

    // Check if a year is a leap year
    public fun is_leap_year(year: u64): bool {
        if (year % 400 == 0) {
            true
        } else if (year % 100 == 0) {
            false
        } else {
            year % 4 == 0
        }
    }

    public fun get_day_ms(timestamp: u64): u64 {
        timestamp % MS_PER_DAY
    }

    public fun get_weekday(timestamp: u64): u64 {
        // Align Monday = 0, Sunday = 6
        // Jan 1, 1970 was a Thursday (3)
        ((timestamp / MS_PER_DAY + 3) % 7)
    }

    public fun get_day_of_month(timestamp: u64): u64 {
        let (_, _, day) = timestamp_to_date(timestamp);
        day
    }

    public fun get_day_of_quarter(timestamp: u64): u64 {
        let (year, month, day) = timestamp_to_date(timestamp);
        
        // Calculate first month of the quarter
        let quarter_start_month = ((month - 1) / 3) * 3 + 1;
        
        // Calculate days since start of quarter
        let mut days_since_quarter_start = 0;
        
        // Add days for full months
        let mut month_days = vector[31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
        if (is_leap_year(year)) {
            // Update February for leap year
            let feb_days = vector::borrow_mut(&mut month_days, 1);
            *feb_days = 29;
        };
        
        let mut m = quarter_start_month;
        while (m < month) {
            days_since_quarter_start = days_since_quarter_start + *vector::borrow(&month_days, m - 1);
            m = m + 1;
        };
        
        // Add days in current month
        days_since_quarter_start = days_since_quarter_start + day;
        
        days_since_quarter_start
    }

    
    // ----------------------------------------------------------
    // Calculate next payout time based on cycle
    // ----------------------------------------------------------
    public fun calculate_next_payout_time(cycle_length: u64, cycle_day: u64, current_time: u64): u64 {
        // Extract year, month, day from the timestamp
        let (year, month, day) = timestamp_to_date(current_time);
        let day_ms = get_day_ms(current_time);
        
        if (cycle_length == 0) {
            // Weekly payouts - handle future tense
            let weekday = get_weekday(current_time);
            let days_until = if (cycle_day > weekday) {
                // Selected day is later this week
                (cycle_day - weekday) as u64
            } else if (cycle_day < weekday || (cycle_day == weekday && day_ms > 0)) {
                // Selected day is earlier than today, so schedule for next week
                (DAYS_IN_WEEK - weekday + cycle_day) as u64
            } else {
                // Selected day is today with no time elapsed
                0
            };
            
            if (days_until == 0 && day_ms > 0) {
                // We're on the selected day but with time elapsed, so schedule for next week
                current_time + (MS_PER_WEEK - day_ms)
            } else {
                // Schedule for the selected day this week (if it's in the future)
                // or next week (if it's in the past)
                current_time + (days_until * MS_PER_DAY) - day_ms
            }
        } else if (cycle_length == 1) {
            // Monthly payouts - always set future date
            let mut next_month = month;
            let mut next_year = year;
            
            // If today's date is greater than the selected day, move to next month
            // This ensures we get the next occurrence of the day
            if (day > cycle_day || (day == cycle_day && day_ms > 0)) {
                next_month = month + 1;
                if (next_month > 12) {
                    next_month = 1;
                    next_year = year + 1;
                };
            };
            
            // We know cycle_day is always ≤ 28 and all months have at least 28 days
            // So we don't need to check month length anymore
            
            // Get timestamp for the target day of next month/current month (always in the future)
            date_to_timestamp(next_year, next_month, cycle_day)
        } else if (cycle_length == 3) {
            // Bi-weekly payouts - handle like weekly but advance by 14 days
            let weekday = get_weekday(current_time);
            let days_until = if (cycle_day > weekday) {
                // Selected day is later this week
                (cycle_day - weekday) as u64
            } else if (cycle_day < weekday || (cycle_day == weekday && day_ms > 0)) {
                // Selected day is earlier than today, so schedule for the next cycle (in 1 or 2 weeks)
                (DAYS_IN_WEEK - weekday + cycle_day) as u64
            } else {
                // Selected day is today with no time elapsed
                0
            };

            // Calculate the base timestamp for the next occurrence of the target day
            let next_occurrence_base_ts = current_time + (days_until * MS_PER_DAY) - day_ms;

            // Refined simple approach:
            // If target weekday is later this week -> schedule it.
            // If target weekday is today or earlier -> schedule it + 14 days from start of that day.
            if (days_until == 0 && day_ms == 0) {
               // Target is exactly now, return current time
               current_time
            } else if (cycle_day <= weekday) { // Target day is today (after 00:00) or has passed this week
                // Schedule 14 days after the *start* of the calculated next occurrence day
                next_occurrence_base_ts + MS_PER_BI_WEEK
            } else { // Target day is later this week
                // Schedule for the upcoming day this week
                next_occurrence_base_ts
            }
        } else { // Quarterly cycle_length == 2
            // Quarterly works similar to monthly, but we need to calculate the next quarter date
            let day_of_month = day;

            let (next_year, next_month) = if (day_of_month > cycle_day || (day_of_month == cycle_day && day_ms > 0)) {
                let mut candidate_month = month + 3;
                let mut candidate_year = year;
                if (candidate_month > 12) {
                    candidate_month = candidate_month - 12;
                    candidate_year = year + 1;
                };
                (candidate_year, candidate_month)
            } else {
                let mut candidate_month = month + (3 - (month - 1) % 3);
                let mut candidate_year = year;
                if (candidate_month > 12) {
                    candidate_month = candidate_month - 12;
                    candidate_year = year + 1;
                };
                (candidate_year, candidate_month)
            };
            
            // Get timestamp for the target day of next quarter (always in the future)
            date_to_timestamp(next_year, next_month, cycle_day)
        }
    }

    // ----------------------------------------------------------
    // Package marker
    // ----------------------------------------------------------
    /// Exists only so `runtime_package_id` can read this package's id from it.
    public struct PackageMarker has drop {}
    
    // ----------------------------------------------------------
    // Helper functions for module visibility
    // ----------------------------------------------------------
    public fun assert_admin(sender: address, admin: address) {
        assert!(sender == admin, ENotAdmin);
    }
    
    public fun get_min_members(): u64 {
        MIN_MEMBERS
    }
    
    public fun get_max_members(): u64 {
        MAX_MEMBERS
    }
    
    // Get the minimum safe security deposit
    public fun min_security_deposit(contribution_amount: u64): u64 {
        contribution_amount / 2
    }
    
    // Helper to get sample addresses for testing
    public fun get_sample_addresses(): vector<address> {
        let mut addrs = vector::empty<address>();
        
        // In a real implementation, we would need a better approach
        // This is a simplified mock for demonstration purposes
        vector::push_back(&mut addrs, @0x1);
        
        addrs
    }

    // ----------------------------------------------------------
    // Stablecoin utility functions
    // ----------------------------------------------------------

    // Convert between different coin decimal precisions
    // For example, to convert an amount from USDC (6 decimals) to SUI decimal scale (9 decimals)
    // call adjust_decimals(usdc_amount, 6, 9)
    public fun adjust_decimals(amount: u64, from_decimals: u8, to_decimals: u8): u64 {
        assert!(from_decimals <= MAX_DECIMAL_SHIFT, EInvalidDecimalPrecision);
        assert!(to_decimals <= MAX_DECIMAL_SHIFT, EInvalidDecimalPrecision);

        if (from_decimals == to_decimals) {
            return amount
        };
        
        if (from_decimals < to_decimals) {
            // Scale up (e.g. USDC 6 decimals to SUI 9 decimals)
            let mut scale_factor = 1u64;
            let diff = (to_decimals - from_decimals) as u64;
            let mut i = 0u64;
            while (i < diff) {
                assert!(scale_factor <= MAX_U64 / 10, EDecimalConversionOverflow);
                scale_factor = scale_factor * 10;
                i = i + 1;
            };
            assert!(amount <= MAX_U64 / scale_factor, EDecimalConversionOverflow);
            amount * scale_factor
        } else {
            // Scale down (e.g. SUI 9 decimals to USDC 6 decimals)
            // Note: This can lose precision if not an exact multiple
            let mut scale_factor = 1u64;
            let diff = (from_decimals - to_decimals) as u64;
            let mut i = 0u64;
            while (i < diff) {
                assert!(scale_factor <= MAX_U64 / 10, EDecimalConversionOverflow);
                scale_factor = scale_factor * 10;
                i = i + 1;
            };
            amount / scale_factor
        }
    }

    // ----------------------------------------------------------
    // Which package is this?
    // ----------------------------------------------------------
    /// The id this package was first published under (its runtime id), read
    /// from one of its own types.
    ///
    /// Do not use `@njangi` for this. A publish fills in the package's own
    /// address in its types and calls, not in address constants, so on chain
    /// `@njangi` is still the 0x0 it was compiled with.
    public(package) fun runtime_package_id(): ID {
        let name = std::type_name::with_original_ids<PackageMarker>();
        object::id_from_address(sui::address::from_ascii_bytes(
            std::ascii::as_bytes(&std::type_name::address_string(&name))
        ))
    }

    /// Whether `cap` governs THIS package's lineage. A cap of ANY package
    /// satisfies `&UpgradeCap`, so callers must check. Accepts exactly:
    ///
    ///   1. a cap pointing at this package's runtime id: a lineage that was
    ///      never upgraded. Caps are born pointing at their own package, and
    ///      an upgrade only re-points them at a package of the same lineage;
    ///   2. the pinned UpgradeCap object (`njangi_upgrade_cap` in
    ///      move/config/{testnet,mainnet}.toml), whose id never changes. From
    ///      the first upgrade on, this is the arm that matches.
    ///
    /// A cap in the middle of an upgrade points at 0x0, so 0x0 must never
    /// count as this package.
    public(package) fun is_lineage_upgrade_cap(cap: &UpgradeCap): bool {
        package::upgrade_package(cap) == runtime_package_id()
            || object::id(cap) == object::id_from_address(@njangi_upgrade_cap)
    }

    // ----------------------------------------------------------
    // Canonical coin-type bytes (v11)
    //
    // `<64-hex address>::<module>::<Name>`, no `0x` prefix — the one
    // encoding shared by the AssetRegistry keys, the custody wallet's v11
    // deposit-record keys, circle asset policies and per-round escrow
    // snapshots, so an asset compares equal everywhere it is recorded.
    // ----------------------------------------------------------
    #[allow(deprecated_usage)]
    public fun coin_type_bytes<T>(): vector<u8> {
        std::ascii::into_bytes(std::type_name::into_string(std::type_name::get<T>()))
    }

    public fun is_sui<T>(): bool {
        coin_type_bytes<T>() == coin_type_bytes<sui::sui::SUI>()
    }

    // 10^exp with overflow protection (u64).
    public fun pow10(exp: u8): u64 {
        let mut result = 1u64;
        let mut i = 0u8;
        while (i < exp) {
            assert!(result <= MAX_U64 / 10, EDecimalConversionOverflow);
            result = result * 10;
            i = i + 1;
        };
        result
    }

    // USD cents -> base units of a USD-pegged coin with `decimals` decimals
    // (`cents * 10^(decimals - 2)`). Aborts instead of wrapping.
    public fun usd_cents_to_pegged_units(usd_cents: u64, decimals: u8): u64 {
        assert!(decimals >= 2 && decimals <= MAX_DECIMAL_SHIFT, EInvalidDecimalPrecision);
        let scale = pow10(decimals - 2);
        assert!(usd_cents <= MAX_U64 / scale, EDecimalConversionOverflow);
        usd_cents * scale
    }

    #[test]
    fun test_to_decimals_scales_and_round_trips() {
        assert!(to_decimals(0) == 0, 9200);
        assert!(to_decimals(1) == 1_000_000_000, 9201);
        assert!(to_decimals(42) == 42_000_000_000, 9202);
        // Largest amount that scales without overflow.
        let max_safe = MAX_U64 / DECIMAL_SCALING; // 18_446_744_073
        assert!(to_decimals(max_safe) == max_safe * DECIMAL_SCALING, 9203);
        assert!(from_decimals(to_decimals(max_safe)) == max_safe, 9204);
    }

    #[test]
    #[expected_failure(abort_code = EDecimalConversionOverflow)]
    fun test_to_decimals_aborts_instead_of_clamping_on_overflow() {
        // Used to silently clamp; must now abort loudly.
        to_decimals(18_446_744_074);
    }

    #[test]
    fun test_coin_type_bytes_and_pegged_units() {
        assert!(
            coin_type_bytes<sui::sui::SUI>()
                == b"0000000000000000000000000000000000000000000000000000000000000002::sui::SUI",
            9210
        );
        assert!(is_sui<sui::sui::SUI>(), 9211);
        assert!(!is_sui<PackageMarker>(), 9212);
        // $0.30 in a 6-decimal USD coin = 300_000 base units.
        assert!(usd_cents_to_pegged_units(30, 6) == 300_000, 9213);
        assert!(usd_cents_to_pegged_units(1_234, 2) == 1_234, 9214);
    }

    #[test]
    #[expected_failure(abort_code = EInvalidDecimalPrecision)]
    fun test_pegged_units_rejects_sub_cent_decimals() {
        usd_cents_to_pegged_units(100, 1);
    }
}
