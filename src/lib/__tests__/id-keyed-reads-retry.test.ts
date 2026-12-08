import {
  createIdKeyedReads,
  ID_READ_RETRY_AFTER_MS,
  runIdReads,
  type IdReadRun,
  type IdReadTicket,
} from '../id-keyed-reads';

type Reading = { ok: boolean; value?: string };
const failed = (reading: Reading) => !reading.ok;
const ids = (reads: IdReadTicket[]) => reads.map((read) => read.id);

describe('createIdKeyedReads retry()', () => {
  it('reads again only listed ids whose reading failed or never came', () => {
    const tracker = createIdKeyedReads<Reading>(failed);
    const [a, b, c] = tracker.update(['a', 'b', 'c']).reads;
    tracker.land(a, { ok: false });
    tracker.land(b, { ok: true, value: 'B' });
    tracker.abandon(c);
    expect(ids(tracker.retry(['a', 'b', 'c']))).toEqual(['a', 'c']);
  });

  it('leaves an id that is being read already, or no longer listed', () => {
    const tracker = createIdKeyedReads<Reading>(failed);
    const [a, b] = tracker.update(['a', 'b']).reads;
    tracker.land(a, { ok: false });
    tracker.land(b, { ok: false });
    expect(ids(tracker.update(['a']).reads)).toEqual(['a']);
    expect(tracker.retry(['a', 'b'])).toEqual([]);
  });

  it('keeps only the retry answer once a retry started', () => {
    const tracker = createIdKeyedReads<Reading>(failed);
    const [first] = tracker.update(['a']).reads;
    tracker.land(first, { ok: false });
    const [again] = tracker.retry(['a']);
    expect(tracker.land(first, { ok: true, value: 'late' })).toBe(false);
    expect(tracker.land(again, { ok: true, value: 'A' })).toBe(true);
    expect(tracker.readings()).toEqual({ a: { ok: true, value: 'A' } });
  });
});

describe('runIdReads', () => {
  const setup = (answers: Record<string, Array<Reading | Error>>) => {
    const tracker = createIdKeyedReads<Reading>(failed);
    const calls: string[] = [];
    const pending: Array<{ retry: () => void; ms: number }> = [];
    let current = true;
    let shown = 0;
    const run: IdReadRun<Reading> = {
      read: async (id) => {
        calls.push(id);
        const next = answers[id].shift();
        if (!next) throw new Error(`no answer left for ${id}`);
        if (next instanceof Error) throw next;
        return next;
      },
      isFailed: failed,
      onKept: () => {
        shown += 1;
      },
      isCurrent: () => current,
      later: (retry, ms) => {
        pending.push({ retry, ms });
      },
    };
    return {
      tracker,
      run,
      calls,
      pending,
      shown: () => shown,
      leave: () => {
        current = false;
      },
    };
  };
  const flush = () => new Promise((resolve) => setImmediate(resolve));

  it('reads a failed id once more, later, and shows the new answer', async () => {
    const t = setup({ a: [{ ok: false }, { ok: true, value: 'A' }], b: [{ ok: true, value: 'B' }] });
    await runIdReads(t.tracker, t.tracker.update(['a', 'b']).reads, t.run);
    expect(t.tracker.readings()).toEqual({ a: { ok: false }, b: { ok: true, value: 'B' } });
    expect(t.pending).toHaveLength(1);
    expect(t.pending[0].ms).toBe(ID_READ_RETRY_AFTER_MS);

    t.pending[0].retry();
    await flush();
    expect(t.calls).toEqual(['a', 'b', 'a']);
    expect(t.tracker.readings().a).toEqual({ ok: true, value: 'A' });
    expect(t.shown()).toBe(2);
  });

  it('retries a read that threw, too', async () => {
    const t = setup({ a: [new Error('did not answer'), { ok: true, value: 'A' }] });
    await runIdReads(t.tracker, t.tracker.update(['a']).reads, t.run);
    expect(t.tracker.readings()).toEqual({});
    expect(t.pending).toHaveLength(1);
    t.pending[0].retry();
    await flush();
    expect(t.tracker.readings()).toEqual({ a: { ok: true, value: 'A' } });
  });

  it('retries once only: a failed retry waits for the next list', async () => {
    const t = setup({ a: [{ ok: false }, { ok: false }] });
    await runIdReads(t.tracker, t.tracker.update(['a']).reads, t.run);
    t.pending[0].retry();
    await flush();
    expect(t.calls).toEqual(['a', 'a']);
    expect(t.pending).toHaveLength(1);
    expect(t.tracker.readings()).toEqual({ a: { ok: false } });
  });

  it('schedules nothing when every read succeeds', async () => {
    const t = setup({ a: [{ ok: true }], b: [{ ok: true }] });
    await runIdReads(t.tracker, t.tracker.update(['a', 'b']).reads, t.run);
    expect(t.pending).toHaveLength(0);
  });

  it('drops the retry once the answers are no longer wanted', async () => {
    const t = setup({ a: [{ ok: false }, { ok: true }] });
    await runIdReads(t.tracker, t.tracker.update(['a']).reads, t.run);
    t.leave();
    t.pending[0].retry();
    await flush();
    expect(t.calls).toEqual(['a']);
  });

  it('schedules no retry when the caller has gone before the answers land', async () => {
    const t = setup({ a: [{ ok: false }] });
    const reads = t.tracker.update(['a']).reads;
    t.leave();
    await runIdReads(t.tracker, reads, t.run);
    expect(t.pending).toHaveLength(0);
  });

  it('skips the retry when the next list already read the id again', async () => {
    const t = setup({ a: [{ ok: false }, { ok: true, value: 'A' }] });
    await runIdReads(t.tracker, t.tracker.update(['a']).reads, t.run);
    const next = t.tracker.update(['a', 'b']).reads;
    expect(ids(next)).toEqual(['a', 'b']);
    t.pending[0].retry();
    await flush();
    expect(t.calls).toEqual(['a']);
  });
});
