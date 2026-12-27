module njangi::njangi_members {
    use sui::clock::{Self, Clock};
    use std::string::String;
    
    use njangi::njangi_core as core;
    
    // ----------------------------------------------------------
    // Member struct
    // ----------------------------------------------------------
    public struct Member has store, drop {
        joined_at: u64,
        last_contribution: u64,
        total_contributed: u64,   // in SUI decimals
        recovery_sui_contributions: u64,
        recovery_stablecoin_contributions: u64,
        received_payout: bool,
        payout_position: Option<u64>,
        deposit_balance: u64,     // in SUI decimals
        recovery_sui_deposit: u64,
        recovery_stablecoin_deposit: u64,
        missed_payments: u64,
        missed_meetings: u64,
        status: u8,
        warning_count: u8,
        reputation_score: u8,
        last_warning_time: u64,
        suspension_end_time: Option<u64>,
        total_meetings_attended: u64,
        total_meetings_required: u64,
        consecutive_on_time_payments: u64,
        exit_requested: bool,
        exit_request_time: Option<u64>,
        unpaid_penalties: u64,    // in SUI decimals
        warnings_with_penalties: vector<u64>, // Timestamps of each warning with penalty
        activated_at: Option<u64>, // Timestamp when the member was activated
        deposit_paid: bool,
    }
    
    // ----------------------------------------------------------
    // Events
    // ----------------------------------------------------------
    public struct MemberJoined has copy, drop {
        circle_id: ID,
        member: address,
        position: Option<u64>,
    }
    
    
    public struct MemberActivated has copy, drop {
        circle_id: ID,
        member: address,
        deposit_amount: u64,
    }
    
    
    
    // ----------------------------------------------------------
    // Create a new member
    // ----------------------------------------------------------
    public fun create_member(
        joined_at: u64,
        payout_position: Option<u64>,
        deposit_balance: u64,
        status: u8
    ): Member {
        Member {
            joined_at,
            last_contribution: 0,
            total_contributed: 0,
            recovery_sui_contributions: 0,
            recovery_stablecoin_contributions: 0,
            received_payout: false,
            payout_position,
            deposit_balance,
            recovery_sui_deposit: 0,
            recovery_stablecoin_deposit: 0,
            missed_payments: 0,
            missed_meetings: 0,
            status,
            warning_count: 0,
            reputation_score: 0,
            last_warning_time: 0,
            suspension_end_time: option::none(),
            total_meetings_attended: 0,
            total_meetings_required: 0,
            consecutive_on_time_payments: 0,
            exit_requested: false,
            exit_request_time: option::none(),
            unpaid_penalties: 0,
            warnings_with_penalties: vector::empty(),
            activated_at: option::none(),
            deposit_paid: false,
        }
    }
    
    // ----------------------------------------------------------
    // Contribution management
    // ----------------------------------------------------------
    
    // Reset a member's contribution status for a new position/cycle
    // This doesn't affect their total contributions, just resets their status
    // for the current cycle/position
    public(package) fun reset_contribution_status(member: &mut Member) {
        // Reset last_contribution to indicate they need to contribute again
        member.last_contribution = 0;
    }

    public fun get_recovery_sui_deposit(member: &Member): u64 {
        member.recovery_sui_deposit
    }

    public fun set_recovery_sui_deposit(member: &mut Member, amount: u64) {
        member.recovery_sui_deposit = amount;
    }

    public fun clear_recovery_sui_deposit(member: &mut Member) {
        member.recovery_sui_deposit = 0;
    }

    public fun get_recovery_stablecoin_deposit(member: &Member): u64 {
        member.recovery_stablecoin_deposit
    }

    public fun set_recovery_stablecoin_deposit(member: &mut Member, amount: u64) {
        member.recovery_stablecoin_deposit = amount;
    }

    public fun clear_recovery_stablecoin_deposit(member: &mut Member) {
        member.recovery_stablecoin_deposit = 0;
    }

    public fun clear_all_recovery_balances(member: &mut Member) {
        member.recovery_sui_contributions = 0;
        member.recovery_stablecoin_contributions = 0;
        member.recovery_sui_deposit = 0;
        member.recovery_stablecoin_deposit = 0;
    }
    
    // ----------------------------------------------------------
    // Getters for member properties
    // ----------------------------------------------------------
    
    // Get deposit balance
    public fun get_deposit_balance(member: &Member): u64 {
        member.deposit_balance
    }
    
    // Set deposit balance
    public fun set_deposit_balance(member: &mut Member, amount: u64) {
        member.deposit_balance = amount;
    }
    
    
    
    // Get member status
    public fun get_status(member: &Member): u8 {
        member.status
    }
    
    
    // Get received payout
    public fun has_received_payout(member: &Member): bool {
        member.received_payout
    }
    
    // Set received payout
    public fun set_received_payout(member: &mut Member, received: bool) {
        member.received_payout = received;
    }
    
    
    
    
    // Get payout position
    public fun get_payout_position(member: &Member): Option<u64> {
        member.payout_position
    }
    
    // Set payout position
    public fun set_payout_position(member: &mut Member, position: Option<u64>) {
        member.payout_position = position;
    }
    
    
    
    
    // Add getter for suspension_end_time
    public fun get_suspension_end_time(member: &Member): Option<u64> {
        member.suspension_end_time
    }
    
    
    // ----------------------------------------------------------
    // Member status constants for public use
    // ----------------------------------------------------------
    public fun member_status_pending(): u8 { core::member_status_pending() }
    public fun member_status_active(): u8 { core::member_status_active() }
    public fun member_status_suspended(): u8 { core::member_status_suspended() }
    
    // ----------------------------------------------------------
    // Accessor functions for Member fields
    // ----------------------------------------------------------
    
    
    public fun set_deposit_paid(member: &mut Member, paid: bool) {
        member.deposit_paid = paid;
    }
    
    public fun has_paid_deposit(member: &Member): bool {
        member.deposit_paid
    }
} 
