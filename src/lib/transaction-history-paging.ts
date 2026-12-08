// transaction-history-paging.ts — whether the dashboard's transaction
// history has older entries than it shows, and how to add them (NJA-4877).
//
// The history reads one page of the transactions an address made, newest
// first, and a page holds at most 50 (sui-graphql-transactions.ts,
// TRANSACTION_PAGE_LIMIT). The page says whether older ones exist
// (`hasNextPage`) and where to read on (`nextCursor`); the dashboard used to
// drop both, so a busy account's list stopped at 50 entries and read as
// complete. These helpers keep what the page said.

/** What the history knows about entries older than the ones it shows. */
export type OlderHistory =
  | { kind: 'none' }
  /** Older entries exist; `cursor` reads the next page of them, when the page gave one. */
  | { kind: 'more'; cursor: string | null };

export const NO_OLDER_HISTORY: OlderHistory = { kind: 'none' };

export interface HistoryPageInfo {
  hasNextPage?: boolean | null;
  nextCursor?: string | null;
}

/** What one page of transactions says about the ones older than it. */
export function olderHistoryAfter(page: HistoryPageInfo): OlderHistory {
  if (page.hasNextPage !== true) return NO_OLDER_HISTORY;
  const cursor = typeof page.nextCursor === 'string' && page.nextCursor !== '' ? page.nextCursor : null;
  return { kind: 'more', cursor };
}

/** The list with an older page added under it: each transaction once, in the order shown. */
export function appendOlderHistory<T extends { digest: string }>(shown: readonly T[], older: readonly T[]): T[] {
  const seen = new Set(shown.map((entry) => entry.digest));
  const added = older.filter((entry) => {
    if (seen.has(entry.digest)) return false;
    seen.add(entry.digest);
    return true;
  });
  return [...shown, ...added];
}
