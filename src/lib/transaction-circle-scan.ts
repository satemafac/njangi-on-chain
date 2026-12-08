// transaction-circle-scan.ts — the dashboard's scan of the user's own recent
// transactions for circles, and how much of it was read (NJA-4876).
//
// The scan reads the newest transactions page by page and stops after
// TRANSACTION_SCAN_MAX_PAGES pages. An account with more transactions than
// that is not read to the end, and a circle seen only in older activity is
// not found by this source. It used to stop with a console warning only, so
// the list looked complete. The scan now reports whether it stopped at its
// cap and how many transactions it checked, and the dashboard says so.

/** Pages read before the scan stops. Sui GraphQL pages hold up to 50. */
export const TRANSACTION_SCAN_MAX_PAGES = 10;

export interface TransactionScanPage<T> {
  data?: T[] | null;
  hasNextPage?: boolean | null;
  nextCursor?: string | null;
}

export interface TransactionScanCoverage {
  /** True when more transactions were left unread at the page cap. */
  stoppedAtCap: boolean;
  /** How many transactions were read. */
  transactionsChecked: number;
}

export interface TransactionScanResult<T> extends TransactionScanCoverage {
  transactions: T[];
}

/** The circles found by the scan, with how much of the history it read. */
export interface TransactionCircleScan<TEvent> extends TransactionScanCoverage {
  events: TEvent[];
}

/**
 * Reads up to `maxPages` pages, newest first, following each page's cursor.
 * A page that says there is more but gives no new cursor cannot be followed:
 * that is a failed read, so it throws instead of passing a partial scan off
 * as complete. A page that fails to read throws as well.
 */
export async function scanRecentTransactions<T>(
  readPage: (cursor: string | undefined, pageNumber: number) => Promise<TransactionScanPage<T> | null | undefined>,
  maxPages: number = TRANSACTION_SCAN_MAX_PAGES,
): Promise<TransactionScanResult<T>> {
  if (!Number.isInteger(maxPages) || maxPages <= 0) {
    throw new Error(`transaction scan page cap ${String(maxPages)} is not a positive integer`);
  }
  const transactions: T[] = [];
  let cursor: string | undefined;
  for (let pageNumber = 1; pageNumber <= maxPages; pageNumber += 1) {
    const page = await readPage(cursor, pageNumber);
    const data = page?.data;
    if (!Array.isArray(data)) {
      throw new Error(`transaction scan page ${pageNumber} has no transaction list`);
    }
    transactions.push(...data);
    if (!page?.hasNextPage) {
      return { transactions, stoppedAtCap: false, transactionsChecked: transactions.length };
    }
    const next = page.nextCursor;
    if (typeof next !== 'string' || next === '' || next === cursor) {
      throw new Error(`transaction scan page ${pageNumber} has more transactions but no new cursor`);
    }
    cursor = next;
  }
  return { transactions, stoppedAtCap: true, transactionsChecked: transactions.length };
}

/**
 * What the circle list says when the scan stopped at its cap, or null when
 * the scan read everything (or did not run).
 */
export function transactionScanNotice(coverage: TransactionScanCoverage | null | undefined): string | null {
  if (!coverage?.stoppedAtCap) return null;
  const checked = coverage.transactionsChecked.toLocaleString('en-US');
  return `We looked for circles in your ${checked} most recent transactions. A circle you haven't used since then might be missing from this list.`;
}

/**
 * The coverage of a saved scan, or null when `saved` is not one. A reload
 * inside the circle list's cache lifetime shows the saved list without
 * scanning, so it takes the notice from the saved scan (NJA-4877).
 */
export function savedScanCoverage(saved: unknown): TransactionScanCoverage | null {
  if (!saved || typeof saved !== 'object') return null;
  const { stoppedAtCap, transactionsChecked } = saved as Record<string, unknown>;
  if (typeof stoppedAtCap !== 'boolean') return null;
  if (typeof transactionsChecked !== 'number' || !Number.isInteger(transactionsChecked) || transactionsChecked < 0) {
    return null;
  }
  return { stoppedAtCap, transactionsChecked };
}
