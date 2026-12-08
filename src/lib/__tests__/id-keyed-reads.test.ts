import { createIdKeyedReads, type IdReadTicket } from '../id-keyed-reads';

type Reading = { ok: boolean; value?: string };
const failed = (reading: Reading) => !reading.ok;
const ids = (reads: IdReadTicket[]) => reads.map((read) => read.id);

describe('createIdKeyedReads', () => {
  it('reads each id of a growing list once, not every id again at each step', () => {
    const tracker = createIdKeyedReads<Reading>(failed);
    const listed: string[] = [];
    let reads = 0;
    for (let n = 1; n <= 31; n += 1) {
      listed.push(`c${n}`);
      const { reads: due } = tracker.update(listed);
      reads += due.length;
      for (const read of due) tracker.land(read, { ok: true });
    }
    expect(reads).toBe(31);
    expect(Object.keys(tracker.readings())).toHaveLength(31);
  });

  it('does not read an id again while its read is out', () => {
    const tracker = createIdKeyedReads<Reading>(failed);
    const first = tracker.update(['a']).reads;
    expect(ids(first)).toEqual(['a']);
    expect(ids(tracker.update(['a', 'b']).reads)).toEqual(['b']);
    expect(tracker.land(first[0], { ok: true, value: 'A' })).toBe(true);
    expect(tracker.readings()).toEqual({ a: { ok: true, value: 'A' } });
  });

  it('reads a failed reading again with the next list, and keeps a good one', () => {
    const tracker = createIdKeyedReads<Reading>(failed);
    const [a, b] = tracker.update(['a', 'b']).reads;
    tracker.land(a, { ok: true });
    tracker.land(b, { ok: false });
    expect(ids(tracker.update(['a', 'b', 'c']).reads)).toEqual(['b', 'c']);
  });

  it('forgets a reading when its id leaves the list, so it is read afresh if it comes back', () => {
    const tracker = createIdKeyedReads<Reading>(failed);
    const [a] = tracker.update(['a']).reads;
    tracker.land(a, { ok: true, value: 'old' });
    expect(tracker.update([]).dropped).toBe(true);
    expect(tracker.readings()).toEqual({});
    expect(ids(tracker.update(['a']).reads)).toEqual(['a']);
  });

  it('keeps no answer for an id that left the list while its read was out', () => {
    const tracker = createIdKeyedReads<Reading>(failed);
    const [a] = tracker.update(['a']).reads;
    tracker.update(['b']);
    expect(tracker.land(a, { ok: true })).toBe(false);
    expect(tracker.readings()).toEqual({});
  });

  it('reads every listed id again on refresh, showing the old readings until the new land', () => {
    const tracker = createIdKeyedReads<Reading>(failed);
    const [a, b] = tracker.update(['a', 'b']).reads;
    tracker.land(a, { ok: true, value: 'a1' });
    tracker.land(b, { ok: true, value: 'b1' });
    const again = tracker.update(['a', 'b'], { refresh: true }).reads;
    expect(ids(again)).toEqual(['a', 'b']);
    expect(tracker.readings().a).toEqual({ ok: true, value: 'a1' });
    tracker.land(again[0], { ok: true, value: 'a2' });
    expect(tracker.readings().a).toEqual({ ok: true, value: 'a2' });
  });

  it('keeps only the latest read of an id when a refresh started a newer one', () => {
    const tracker = createIdKeyedReads<Reading>(failed);
    const [older] = tracker.update(['a']).reads;
    const [newer] = tracker.update(['a'], { refresh: true }).reads;
    expect(tracker.land(newer, { ok: true, value: 'new' })).toBe(true);
    expect(tracker.land(older, { ok: true, value: 'old' })).toBe(false);
    expect(tracker.readings().a).toEqual({ ok: true, value: 'new' });
  });

  it('after reset, keeps nothing that was read or out for someone else', () => {
    const tracker = createIdKeyedReads<Reading>(failed);
    const [a, b] = tracker.update(['a', 'b']).reads;
    tracker.land(a, { ok: true, value: 'theirs' });
    tracker.reset();
    expect(tracker.readings()).toEqual({});
    expect(tracker.land(b, { ok: true, value: 'theirs' })).toBe(false);
    expect(ids(tracker.update(['a', 'b']).reads)).toEqual(['a', 'b']);
  });

  it('reads an id again with the next list when its read gave no answer', () => {
    const tracker = createIdKeyedReads<Reading>(failed);
    const [a] = tracker.update(['a']).reads;
    tracker.abandon(a);
    expect(ids(tracker.update(['a']).reads)).toEqual(['a']);
  });
});
