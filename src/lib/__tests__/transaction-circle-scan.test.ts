import {
  TRANSACTION_SCAN_MAX_PAGES,
  savedScanCoverage,
  scanRecentTransactions,
  transactionScanNotice,
  type TransactionScanPage,
} from '../transaction-circle-scan';

/** Pages of `size` numbered transactions, `total` in all, newest first. */
function pagedHistory(total: number, size: number) {
  const calls: Array<string | undefined> = [];
  const readPage = async (cursor: string | undefined): Promise<TransactionScanPage<number>> => {
    calls.push(cursor);
    const start = cursor === undefined ? 0 : Number(cursor.replace('c', ''));
    const data = Array.from({ length: Math.max(0, Math.min(size, total - start)) }, (_, i) => start + i);
    const end = start + data.length;
    return { data, hasNextPage: end < total, nextCursor: end < total ? `c${end}` : null };
  };
  return { readPage, calls };
}

describe('scanRecentTransactions', () => {
  it('reads to the end of a short history and says it did not stop at the cap', async () => {
    const { readPage, calls } = pagedHistory(120, 50);
    const result = await scanRecentTransactions(readPage);
    expect(result.stoppedAtCap).toBe(false);
    expect(result.transactionsChecked).toBe(120);
    expect(result.transactions).toHaveLength(120);
    expect(calls).toEqual([undefined, 'c50', 'c100']);
  });

  it('stops after the page cap and says so, with how many it checked', async () => {
    const { readPage, calls } = pagedHistory(2_000, 50);
    const result = await scanRecentTransactions(readPage);
    expect(calls).toHaveLength(TRANSACTION_SCAN_MAX_PAGES);
    expect(result.stoppedAtCap).toBe(true);
    expect(result.transactionsChecked).toBe(TRANSACTION_SCAN_MAX_PAGES * 50);
  });

  it('reads a history that ends on the last allowed page in full', async () => {
    const { readPage } = pagedHistory(500, 50);
    const result = await scanRecentTransactions(readPage);
    expect(result.stoppedAtCap).toBe(false);
    expect(result.transactionsChecked).toBe(500);
  });

  it('treats an empty history as read in full', async () => {
    const result = await scanRecentTransactions(async () => ({ data: [], hasNextPage: false, nextCursor: null }));
    expect(result).toEqual({ transactions: [], stoppedAtCap: false, transactionsChecked: 0 });
  });

  it('throws when a page has no transaction list, never reading it as empty', async () => {
    await expect(scanRecentTransactions(async () => ({ hasNextPage: false }))).rejects.toThrow(/no transaction list/);
    await expect(scanRecentTransactions(async () => null)).rejects.toThrow(/no transaction list/);
  });

  it('throws when a page says there is more but gives no new cursor', async () => {
    await expect(
      scanRecentTransactions(async () => ({ data: [1], hasNextPage: true, nextCursor: null })),
    ).rejects.toThrow(/no new cursor/);
    let page = 0;
    await expect(
      scanRecentTransactions(async () => {
        page += 1;
        return { data: [page], hasNextPage: true, nextCursor: 'same' };
      }),
    ).rejects.toThrow(/no new cursor/);
  });

  it('passes a failed page read on', async () => {
    await expect(
      scanRecentTransactions(async (_cursor, pageNumber) => {
        if (pageNumber === 2) throw new Error('page 2 unreadable');
        return { data: [1], hasNextPage: true, nextCursor: 'c1' };
      }),
    ).rejects.toThrow('page 2 unreadable');
  });

  it('refuses a cap that is not a positive whole number', async () => {
    const readPage = async () => ({ data: [], hasNextPage: false });
    await expect(scanRecentTransactions(readPage, 0)).rejects.toThrow(/positive integer/);
    await expect(scanRecentTransactions(readPage, 1.5)).rejects.toThrow(/positive integer/);
  });
});

describe('transactionScanNotice', () => {
  it('says nothing when the scan read everything or did not run', () => {
    expect(transactionScanNotice({ stoppedAtCap: false, transactionsChecked: 120 })).toBeNull();
    expect(transactionScanNotice(null)).toBeNull();
    expect(transactionScanNotice(undefined)).toBeNull();
  });

  it('says how far back it looked when it stopped at the cap', () => {
    expect(transactionScanNotice({ stoppedAtCap: true, transactionsChecked: 500 })).toBe(
      "We looked for circles in your 500 most recent transactions. A circle you haven't used since then might be missing from this list.",
    );
    expect(transactionScanNotice({ stoppedAtCap: true, transactionsChecked: 1500 })).toContain('your 1,500 most recent');
  });
});

describe('savedScanCoverage', () => {
  it('takes the coverage from a saved scan, leaving its events behind', () => {
    expect(savedScanCoverage({ events: [{ type: 'x' }], stoppedAtCap: true, transactionsChecked: 500 })).toEqual({
      stoppedAtCap: true,
      transactionsChecked: 500,
    });
    expect(savedScanCoverage({ events: [], stoppedAtCap: false, transactionsChecked: 0 })).toEqual({
      stoppedAtCap: false,
      transactionsChecked: 0,
    });
  });

  it('is null for anything that is not a saved scan', () => {
    expect(savedScanCoverage(null)).toBeNull();
    expect(savedScanCoverage(undefined)).toBeNull();
    expect(savedScanCoverage('scan')).toBeNull();
    // An older cache entry was a bare event list.
    expect(savedScanCoverage([{ type: 'x' }])).toBeNull();
    expect(savedScanCoverage({ stoppedAtCap: 'yes', transactionsChecked: 500 })).toBeNull();
    expect(savedScanCoverage({ stoppedAtCap: true })).toBeNull();
    expect(savedScanCoverage({ stoppedAtCap: true, transactionsChecked: -1 })).toBeNull();
    expect(savedScanCoverage({ stoppedAtCap: true, transactionsChecked: 1.5 })).toBeNull();
    expect(savedScanCoverage({ stoppedAtCap: true, transactionsChecked: Number.NaN })).toBeNull();
  });
});
