// transaction-history-notices.ts — what the dashboard's transaction history
// can and cannot show, in plain words (NJA-4876).
//
// Every pooled client reads an address's transactions through Sui GraphQL
// (reading-sui-client.ts → sui-graphql-transactions.ts), and that serves
// only the transactions the address SENT (`{ FromAddress }`). `{ ToAddress }`
// has no exact GraphQL counterpart and always throws, so the history used
// to ask for it, fail every time, and say nothing. The list therefore read
// as a complete record while missing every payment someone else sent.
//
// The history now asks only for what can be read, and always says what it
// leaves out. These are the words it uses.

/** The only filter the history asks for: the transactions this address made. */
export function historyTransactionFilter(address: string): { FromAddress: string } {
  return { FromAddress: address };
}

/** Under the dialog title. */
export const HISTORY_DESCRIPTION = 'Recent transactions you made from your wallet.';

/** Shown with the list and with the empty state: what the list leaves out. */
export const HISTORY_RECEIVED_NOT_SHOWN =
  "This list has only the transactions you made. Money other people sent you isn't shown here.";

/** The list is empty and was read in full. */
export const HISTORY_EMPTY_TITLE = "You haven't made any transactions yet";

/** The read failed: say so, never "no transactions". */
export const HISTORY_LOAD_FAILED = "We couldn't load your transactions just now. Please try again.";
