/**
 * NJA-4877: the transaction history stopped at one page (50 entries) and
 * read as complete. These pin how a page's `hasNextPage` / `nextCursor`
 * become "older ones exist", and how an older page joins the list.
 */
import {
  NO_OLDER_HISTORY,
  appendOlderHistory,
  olderHistoryAfter,
} from '../transaction-history-paging';
import { historyOlderNotice, HISTORY_OLDER_LOAD_FAILED, HISTORY_SHOW_OLDER } from '../transaction-history-notices';

const entry = (digest: string) => ({ digest });

describe('older transaction history', () => {
  it('says older ones exist only when the page says so', () => {
    expect(olderHistoryAfter({ hasNextPage: false, nextCursor: 'c1' })).toEqual(NO_OLDER_HISTORY);
    expect(olderHistoryAfter({ hasNextPage: null, nextCursor: 'c1' })).toEqual(NO_OLDER_HISTORY);
    expect(olderHistoryAfter({})).toEqual(NO_OLDER_HISTORY);
    expect(olderHistoryAfter({ hasNextPage: true, nextCursor: 'c1' })).toEqual({ kind: 'more', cursor: 'c1' });
  });

  it('still says older ones exist when the page gave no cursor to read them', () => {
    expect(olderHistoryAfter({ hasNextPage: true, nextCursor: null })).toEqual({ kind: 'more', cursor: null });
    expect(olderHistoryAfter({ hasNextPage: true, nextCursor: '' })).toEqual({ kind: 'more', cursor: null });
    expect(olderHistoryAfter({ hasNextPage: true })).toEqual({ kind: 'more', cursor: null });
  });

  it('adds an older page under the list, each transaction once', () => {
    const shown = [entry('d3'), entry('d2')];
    expect(appendOlderHistory(shown, [entry('d2'), entry('d1'), entry('d1'), entry('d0')])).toEqual([
      entry('d3'),
      entry('d2'),
      entry('d1'),
      entry('d0'),
    ]);
    expect(appendOlderHistory(shown, [])).toEqual(shown);
    expect(appendOlderHistory([], [entry('d1')])).toEqual([entry('d1')]);
  });

  it('leaves the shown list as it was', () => {
    const shown = [entry('d2')];
    appendOlderHistory(shown, [entry('d1')]);
    expect(shown).toEqual([entry('d2')]);
  });
});

describe('older transaction history words', () => {
  it('never lets a partial list pass for the whole history', () => {
    expect(historyOlderNotice(50, true)).toBe('Showing your 50 most recent transactions. You have older ones too.');
    expect(historyOlderNotice(50, false)).toBe(
      "Showing your 50 most recent transactions. Older ones aren't listed here.",
    );
    expect(historyOlderNotice(1, true)).toBe('Showing your most recent transaction. You have older ones too.');
    expect(HISTORY_SHOW_OLDER).toBe('Show older transactions');
  });

  it('says a failed older page failed, without network jargon', () => {
    expect(HISTORY_OLDER_LOAD_FAILED).toMatch(/couldn't load your older transactions/);
    for (const text of [
      HISTORY_OLDER_LOAD_FAILED,
      HISTORY_SHOW_OLDER,
      historyOlderNotice(50, true),
      historyOlderNotice(50, false),
    ]) {
      expect(text).not.toMatch(/testnet|mainnet|rpc|graphql|endpoint|cursor|page|query/i);
    }
  });
});
