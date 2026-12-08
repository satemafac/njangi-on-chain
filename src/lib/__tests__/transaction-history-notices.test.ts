import {
  HISTORY_DESCRIPTION,
  HISTORY_EMPTY_TITLE,
  HISTORY_LOAD_FAILED,
  HISTORY_RECEIVED_NOT_SHOWN,
  historyTransactionFilter,
} from '../transaction-history-notices';

const SYNTHETIC_ADDRESS = `0x${'ab'.repeat(32)}`;

describe('transaction history notices', () => {
  it('asks only for the transactions the address made, the one filter the reads serve', () => {
    expect(historyTransactionFilter(SYNTHETIC_ADDRESS)).toEqual({ FromAddress: SYNTHETIC_ADDRESS });
    expect(Object.keys(historyTransactionFilter(SYNTHETIC_ADDRESS))).toEqual(['FromAddress']);
  });

  it('says plainly that money other people sent is not in the list', () => {
    expect(HISTORY_RECEIVED_NOT_SHOWN).toMatch(/only the transactions you made/);
    expect(HISTORY_RECEIVED_NOT_SHOWN).toMatch(/other people sent you isn't shown/);
    expect(HISTORY_DESCRIPTION).toMatch(/you made/);
  });

  it('never calls an empty list "no transactions found"', () => {
    expect(HISTORY_EMPTY_TITLE).toBe("You haven't made any transactions yet");
    expect(HISTORY_EMPTY_TITLE).not.toMatch(/no transactions found/i);
  });

  it('says a failed read is a failed read, without network jargon', () => {
    expect(HISTORY_LOAD_FAILED).toMatch(/couldn't load/);
    for (const text of [HISTORY_LOAD_FAILED, HISTORY_RECEIVED_NOT_SHOWN, HISTORY_EMPTY_TITLE, HISTORY_DESCRIPTION]) {
      expect(text).not.toMatch(/testnet|mainnet|rpc|graphql|endpoint|filter|query/i);
    }
  });
});
