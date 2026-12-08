/**
 * NJA-4876: the transaction history and the transaction scan say what they
 * could not read, instead of passing a partial answer off as complete.
 *
 * The page is too large to mount here, so these guards read its source, as
 * circle-read-failures.test.ts does. The words and the scan itself are
 * unit-tested in src/lib/__tests__ (transaction-history-notices,
 * transaction-circle-scan).
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const SOURCE = readFileSync(join(process.cwd(), 'src/pages/dashboard.tsx'), 'utf8');

describe('dashboard transaction history', () => {
  it('never asks for received transactions, which the reads cannot serve', () => {
    // `{ ToAddress }` throws in sui-graphql-transactions.ts every time; the
    // history used to ask for it and drop the failure without a word.
    expect(SOURCE).not.toMatch(/ToAddress/);
    expect(SOURCE).toMatch(/queryHistoryWithFallback\(\s*historyTransactionFilter\(userAddress\),/);
  });

  it('says a failed read failed, in plain words', () => {
    expect(SOURCE).toMatch(/if \(sentResponse\.failed\) \{[\s\S]{0,120}setHistoryError\(HISTORY_LOAD_FAILED\);/);
    expect(SOURCE).not.toMatch(/Failed to load transaction history/);
  });

  it('says what the list leaves out, with the list and when it is empty', () => {
    expect(SOURCE.match(/\{HISTORY_RECEIVED_NOT_SHOWN\}/g)?.length).toBe(2);
    expect(SOURCE).toMatch(/\{HISTORY_EMPTY_TITLE\}/);
    expect(SOURCE).not.toMatch(/No transactions found/);
  });
});

describe('dashboard transaction scan for circles', () => {
  it('reads through scanRecentTransactions and keeps whether it stopped at its cap', () => {
    expect(SOURCE).toMatch(/const scan = await scanRecentTransactions<any>\(/);
    expect(SOURCE).toMatch(/stoppedAtCap: scan\.stoppedAtCap,\s*transactionsChecked: scan\.transactionsChecked,/);
    expect(SOURCE).not.toMatch(/const maxPages = 10;/);
  });

  it('caches the scan under a new key, so an older bare event list is never read as a scan', () => {
    expect(SOURCE).toMatch(/getCacheKey\(userAddress, 'transactionCircleScan'\)/);
    expect(SOURCE).not.toMatch(/'transactionCircleEvents'/);
  });

  it('shows the notice under the circle list once loaded, never instead of an error', () => {
    expect(SOURCE).toMatch(/const circleScanNoticeText = transactionScanNotice\(circleScanCoverage\);/);
    expect(SOURCE).toMatch(/\{circleScanNoticeText && !loading && !circlesUnknown && \(/);
  });

  it('forgets the coverage when the network changes', () => {
    expect(SOURCE).toMatch(/setCircles\(\[\]\);\s*setCircleScanCoverage\(null\);/);
  });
});
