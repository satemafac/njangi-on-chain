/**
 * NJA-4877: the dashboard's transaction history names shares and payouts in
 * plain words and says when older transactions exist instead of stopping at
 * one page as if it were complete.
 *
 * The page is too large to mount here, so these guards read its source, as
 * history-and-scan-notices.test.ts does. The words, labels and paging are
 * unit-tested in src/lib/__tests__ (transaction-history-labels,
 * transaction-history-paging).
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const SOURCE = readFileSync(join(process.cwd(), 'src/pages/dashboard.tsx'), 'utf8');

describe('dashboard transaction history labels', () => {
  it('takes every label from transaction-history-labels.ts', () => {
    expect(SOURCE).toMatch(/const getTransactionHistoryLabel = \([\s\S]{0,120}transactionHistoryLabel\(\{/);
    expect(SOURCE).not.toMatch(/'Contract Interaction'/);
    expect(SOURCE).not.toMatch(/return 'Contribution';/);
  });
});

describe('dashboard older transaction history', () => {
  it('reads one page at a time and keeps whether older ones exist', () => {
    expect(SOURCE).toMatch(/const HISTORY_FETCH_LIMIT = TRANSACTION_PAGE_LIMIT;/);
    expect(SOURCE).toMatch(/cursor,\s*limit: HISTORY_FETCH_LIMIT,\s*order: 'descending'/);
    expect(SOURCE).toMatch(/hasNextPage: response\?\.hasNextPage === true,/);
    expect(SOURCE).toMatch(/setTransactionHistory\(processedTransactions\);[\s\S]{0,200}setOlderHistory\(olderHistoryAfter\(sentResponse\)\);/);
  });

  it('forgets the older state whenever it reads the first page again', () => {
    expect(SOURCE).toMatch(
      /historyLoad\.current \+= 1;[\s\S]{0,200}setOlderHistory\(NO_OLDER_HISTORY\);\s*setOlderHistoryError\(null\);\s*setIsLoadingOlderHistory\(false\);/,
    );
  });

  it('adds an older page only to the list it was read for', () => {
    expect(SOURCE).toMatch(/const load = historyLoad\.current;/);
    expect(SOURCE).toMatch(/olderHistory\.cursor,\s*\);\s*if \(load !== historyLoad\.current\) return;/);
    expect(SOURCE).toMatch(/setTransactionHistory\(\(shown\) => appendOlderHistory\(shown, olderTransactions\)\);/);
  });

  it('says a failed older page failed and keeps the list', () => {
    expect(SOURCE).toMatch(/if \(olderResponse\.failed\) \{\s*setOlderHistoryError\(HISTORY_OLDER_LOAD_FAILED\);\s*return;\s*\}/);
  });

  it('shows the notice under the list whenever older ones exist, with the button when it can read them', () => {
    expect(SOURCE).toMatch(/\{olderHistory\.kind === 'more' \? \(/);
    expect(SOURCE).toMatch(/historyOlderNotice\(transactionHistory\.length, olderHistory\.cursor !== null\)/);
    expect(SOURCE).toMatch(/\{isLoadingOlderHistory \? HISTORY_LOADING_OLDER : HISTORY_SHOW_OLDER\}/);
  });
});

describe('dashboard first page of transaction history', () => {
  const start = SOURCE.indexOf('const fetchTransactionHistory = useCallback(');
  const body = SOURCE.slice(start, SOURCE.indexOf('const loadOlderTransactions = useCallback(', start));

  it('numbers each first-page load', () => {
    expect(start).toBeGreaterThan(-1);
    expect(body).toMatch(/historyLoad\.current \+= 1;\s*const load = historyLoad\.current;/);
  });

  it('drops a first page that an overlapping newer load replaced, before it writes anything', () => {
    expect(body).toMatch(/null,\s*\);\s*if \(load !== historyLoad\.current\) return \[\];\s*if \(sentResponse\.failed\) \{/);
    expect(body).toMatch(
      /catch \(error\) \{\s*console\.error\('Error fetching transaction history:', error\);\s*if \(load !== historyLoad\.current\) return \[\];\s*setTransactionHistory\(\[\]\);/,
    );
  });

  it('leaves the loading state to the latest load', () => {
    expect(body).toMatch(/finally \{\s*if \(load === historyLoad\.current\) setIsLoadingHistory\(false\);\s*\}/);
    expect(body.match(/setIsLoadingHistory\(false\)/g)).toHaveLength(1);
  });
});
