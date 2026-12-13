// pay-shortfall.ts — does the member hold enough to pay their share, asked
// before anything is built or signed?
//
// Without it, a member short of the round's coin pressed Pay, the payment
// builder refused ("Insufficient <coin type> balance: need … but wallet
// holds …"), and the panel showed that raw text with nothing to press next.
// Now the panel asks first and, when the wallet is short, says how much is
// missing beside Pay, with an Add funds button.
//
// What the builders can spend is coins plus the address balance
// (address-balance.ts), so that is what is compared: the wallet total that
// readBalance reports, through walletTotalBalance, never a coin-only read.
// A balance that could not be read is not a balance of zero: the check then
// claims no shortfall and the build decides. So is an answer that left the
// address balance out (readBalance's `addressBalance: null`): the coins
// alone cannot prove a shortfall the address balance might cover. A
// shortfall the build finds later (the funds moved after the check) is
// mapped to a plain line by insufficientBalanceUserMessage
// (user-error-messages.ts).

import { walletTotalBalance } from './address-balance';

export type PayShortfallCheck =
  /** The wallet holds at least the share. */
  | { kind: 'covered' }
  /** The wallet holds less than the share; `missing` is in the coin's base units. */
  | { kind: 'short'; missing: bigint }
  /** The balance could not be read: no shortfall is claimed. */
  | { kind: 'unread'; error: unknown };

/**
 * Compares the share with the wallet's total of the pay coin. `read` is the
 * balance read (readBalance for the member and the round's coin).
 */
export async function checkPayShortfall(
  read: () => Promise<unknown>,
  share: bigint,
): Promise<PayShortfallCheck> {
  let held: bigint;
  try {
    held = walletTotalBalance(await read());
  } catch (error) {
    return { kind: 'unread', error };
  }
  return held >= share ? { kind: 'covered' } : { kind: 'short', missing: share - held };
}
