/// Rehearsal package for docs/upgrade-key-multisig.md.
///
/// It does nothing. To make "version 2" for the upgrade step, change the
/// number that `version` returns from 1 to 2 and save the file.
module multisig_rehearsal::rehearsal;

public fun version(): u64 { 1 }
