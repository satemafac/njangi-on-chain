// address-balance.ts — money a member holds in a Sui ADDRESS BALANCE, not only
// in Coin objects.
//
// Sui keeps fungible funds two ways: Coin<T> objects, which the app has always
// listed (getCoins) and split, and an address balance, one accumulator per
// address per coin type. `0x2::coin::send_funds` / `0x2::balance::send_funds`
// credit the address balance and create no Coin object, so USDC sent that way
// was invisible to the app: the member saw $0 and a share payment failed with
// "Insufficient … balance".
//
// Two jobs here:
//   - What to SHOW: coins plus address balance (balanceParts,
//     walletTotalBalance). The signing and reading clients keep `totalBalance`
//     as the COIN balance, which the SUI builders use to judge a split from the
//     gas coin (v2-tx-mapping.ts toJsonRpcBalance); the parts sit next to it.
//   - What a builder may SPEND: coins first, exactly as before. Only when they
//     fall short does the payment draw on the address balance (planCoinFunding),
//     through @mysten/sui's `CoinWithBalance` intent (addressBalanceBackedCoin).
//     The app's builders use the 1.x Transaction, which cannot express an
//     address-balance withdrawal, but the intent crosses to the 2.x build
//     unresolved (tx-transport.ts transactionJsonForV2Build), and 2.x resolves
//     it: it redeems what is needed from the SENDER's own address balance
//     (`0x2::coin::redeem_funds`), merges it with the sender's coins, splits the
//     exact amount and sends any remainder back to the sender's own address
//     balance (`0x2::coin::send_funds`). Nothing goes anywhere but the call the
//     builder makes and the member's own address.
//
// A payment the coins cover builds the same transaction as before, so its gas
// sponsorship is unchanged. One that needs the address balance is not offered
// to the sponsor yet (sponsored-tx-client.ts): its kind carries a
// FundsWithdrawal input that the sponsor's checks cannot read today.
//
// If the funds move between the builder's read and the 2.x build, 2.x refuses
// with its own wording, which names the coin type and the member's address;
// toasts show insufficientBalanceUserMessage's plain line instead
// (user-error-messages.ts).

import { coinWithBalance, type Transaction } from '@mysten/sui/transactions';

/** The SDK intent (1.x and 2.x alike) that the 2.x build resolves against coins and address balance. */
export const COIN_WITH_BALANCE_INTENT = 'CoinWithBalance';

const DECIMAL = /^\d+$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const decimal = (value: unknown): bigint | null => (typeof value === 'string' && DECIMAL.test(value) ? BigInt(value) : null);

export interface BalanceParts {
  /** Held in Coin objects. */
  coinBalance: bigint;
  /** Held in the address balance; null when the answer does not say. */
  addressBalance: bigint | null;
  /** Everything the member holds of the coin: what to show them. */
  totalBalance: bigint;
}

/**
 * The parts of a getBalance answer, from either shape the app's clients give:
 *   - the 2.x answer as v2-tx-mapping.ts maps it: `coinBalance` and
 *     `addressBalance`, with `totalBalance` the coins only;
 *   - JSON-RPC's own answer: `totalBalance` already includes the address
 *     balance, reported apart as `fundsInAddressBalance`. An answer without it
 *     leaves the address balance unknown, never zero.
 * Throws on an answer it cannot read: a failed read is not a zero balance.
 */
export function balanceParts(answer: unknown): BalanceParts {
  if (!isRecord(answer)) throw new Error('Balance answer could not be read');
  const coin = decimal(answer.coinBalance);
  const address = decimal(answer.addressBalance);
  if (coin !== null && address !== null) {
    return { coinBalance: coin, addressBalance: address, totalBalance: coin + address };
  }
  if (answer.coinBalance !== undefined || answer.addressBalance !== undefined) {
    throw new Error('Balance answer carries an unreadable coin or address balance');
  }
  const total = decimal(answer.totalBalance);
  if (total === null) throw new Error(`Balance answer has an unreadable total: ${String(answer.totalBalance)}`);
  if (answer.fundsInAddressBalance === undefined || answer.fundsInAddressBalance === null) {
    return { coinBalance: total, addressBalance: null, totalBalance: total };
  }
  const funds = decimal(answer.fundsInAddressBalance);
  if (funds === null || funds > total) {
    throw new Error(`Balance answer has an unreadable address balance: ${String(answer.fundsInAddressBalance)}`);
  }
  return { coinBalance: total - funds, addressBalance: funds, totalBalance: total };
}

/** Everything the member holds of the coin, coins plus address balance: the figure people see. */
export function walletTotalBalance(answer: unknown): bigint {
  return balanceParts(answer).totalBalance;
}

/** A client that may read balances: the signing and reading clients, or a stub. */
export interface BalanceReader {
  getBalance?: (input: { owner: string; coinType: string }) => Promise<unknown>;
}

/**
 * `owner`'s address balance of `coinType`, or null when this client cannot
 * say (no getBalance, or an answer that does not report it). A client that
 * cannot read an address balance cannot build a withdrawal from one either.
 * A read that fails throws.
 */
export async function readAddressBalance(
  client: BalanceReader,
  owner: string,
  coinType: string,
): Promise<bigint | null> {
  if (typeof client.getBalance !== 'function') return null;
  return balanceParts(await client.getBalance({ owner, coinType })).addressBalance;
}

export type CoinFunding =
  /** The coins cover the amount: build as before, from them alone. */
  | { kind: 'coins' }
  /** Coins plus the address balance cover it: use addressBalanceBackedCoin. */
  | { kind: 'address-balance'; available: bigint }
  /** They do not. `available` counts the address balance when it could be read. */
  | { kind: 'short'; available: bigint };

/**
 * How a payment of `amount` is funded, given the coins already listed
 * (`coinTotal`). The address balance is read only when the coins fall short,
 * so a member paid in Coin objects builds exactly what they built before.
 */
export async function planCoinFunding(input: {
  client: BalanceReader;
  owner: string;
  coinType: string;
  amount: bigint;
  coinTotal: bigint;
}): Promise<CoinFunding> {
  const { client, owner, coinType, amount, coinTotal } = input;
  if (coinTotal >= amount) return { kind: 'coins' };
  const addressBalance = await readAddressBalance(client, owner, coinType);
  if (addressBalance === null) return { kind: 'short', available: coinTotal };
  const available = coinTotal + addressBalance;
  return available >= amount ? { kind: 'address-balance', available } : { kind: 'short', available };
}

/**
 * A Coin<`coinType`> of exactly `amount`, drawn at build time from the
 * sender's coins and address balance. Never from the gas coin. The sender
 * must be set before the transaction is built (the signers set it).
 */
export function addressBalanceBackedCoin(txb: Transaction, coinType: string, amount: bigint) {
  return txb.add(coinWithBalance({ type: coinType, balance: amount, useGasCoin: false }));
}

/** True when the transaction holds a payment drawn on an address balance. */
export function usesAddressBalanceIntent(data: ReturnType<Transaction['getData']>): boolean {
  return data.commands.some((command) => command.$Intent?.name === COIN_WITH_BALANCE_INTENT);
}
