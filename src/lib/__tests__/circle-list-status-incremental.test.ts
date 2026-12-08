import {
  applyLifecycleReadings,
  lifecycleIdsToRead,
  listedLifecycleStates,
  withFreshLifecycles,
  type CircleLifecycleReading,
  type CircleLifecycleRecord,
} from '../circle-list-status';

const record = (id: string, isActive: boolean, isPausedAfterCycle = false, currentCycle = 1): CircleLifecycleRecord => ({
  id,
  isActive,
  isPausedAfterCycle,
  currentCycle,
});
const reading = (isActive: boolean, isPausedAfterCycle: boolean | null = false, currentCycle: number | null = 1): CircleLifecycleReading => ({
  isActive,
  isPausedAfterCycle,
  currentCycle,
});

describe('lifecycleIdsToRead', () => {
  it('reads only the circles not read yet, as the list grows', () => {
    const last = new Map<string, CircleLifecycleReading | null>();
    let reads = 0;
    const list: CircleLifecycleRecord[] = [];
    for (let n = 1; n <= 31; n += 1) {
      list.push(record(`c${n}`, true));
      const due = lifecycleIdsToRead(list, last);
      reads += due.length;
      for (const id of due) last.set(id, reading(true));
    }
    expect(reads).toBe(31);
  });

  it('reads a circle again when its read failed', () => {
    const last = new Map<string, CircleLifecycleReading | null>([['a', null], ['b', reading(true)]]);
    expect(lifecycleIdsToRead([record('a', true), record('b', true)], last)).toEqual(['a']);
  });

  it('reads a circle again when the list shows another lifecycle than it last read', () => {
    const last = new Map<string, CircleLifecycleReading | null>([
      ['older-copy', reading(true)],
      ['paused', reading(true, false)],
      ['next-lap', reading(true, false, 3)],
      ['same', reading(true, false, 3)],
    ]);
    const listed = [
      record('older-copy', false),
      record('paused', true, true),
      record('next-lap', true, false, 2),
      record('same', true, false, 3),
    ];
    expect(lifecycleIdsToRead(listed, last)).toEqual(['older-copy', 'paused', 'next-lap']);
  });

  it('does not compare a field the read did not find', () => {
    const last = new Map<string, CircleLifecycleReading | null>([['a', reading(true, null, null)]]);
    expect(lifecycleIdsToRead([record('a', true, true, 7)], last)).toEqual([]);
  });

  it('finds nothing to read after its own readings are laid over the list', () => {
    const readings = { a: reading(false, false, 0), b: reading(true, true, 2) };
    const listed = applyLifecycleReadings([record('a', true), record('b', true)], readings);
    expect(lifecycleIdsToRead(listed, new Map(Object.entries(readings)))).toEqual([]);
  });
});

describe('withFreshLifecycles', () => {
  type Saved = CircleLifecycleRecord & { name: string };
  const saved: Saved[] = [
    { ...record('a', false), name: 'first' },
    { ...record('b', true), name: 'second' },
  ];

  it('lays the fresh lifecycle over the saved circles, keeping the rest of each record', () => {
    const next = withFreshLifecycles(saved, [record('a', true, false, 1)]);
    expect(next).not.toBe(saved);
    expect(next[0]).toEqual({ ...record('a', true, false, 1), name: 'first' });
    expect(next[1]).toBe(saved[1]);
  });

  it('adds no circle that was not saved', () => {
    expect(withFreshLifecycles(saved, [record('new', true)])).toBe(saved);
  });

  it('returns the same array when the saved lifecycle is already the fresh one', () => {
    expect(withFreshLifecycles(saved, [record('a', false), record('b', true)])).toBe(saved);
  });
});

describe('listedLifecycleStates', () => {
  it("is 'read' while the list shows what was read, 'loading' before any outcome", () => {
    const last = new Map<string, CircleLifecycleReading | null>([['a', reading(true)]]);
    expect(listedLifecycleStates([record('a', true), record('b', false)], { a: 'read' }, last)).toEqual({
      a: 'read',
      b: 'loading',
    });
  });

  it("goes back to 'loading' when an older copy replaces a read circle", () => {
    const last = new Map<string, CircleLifecycleReading | null>([['a', reading(false, false, 3)]]);
    expect(listedLifecycleStates([record('a', true, false, 2)], { a: 'read' }, last)).toEqual({ a: 'loading' });
    expect(listedLifecycleStates([record('a', false, false, 3)], { a: 'read' }, last)).toEqual({ a: 'read' });
  });

  it('ignores reading fields that were not on the object', () => {
    const last = new Map<string, CircleLifecycleReading | null>([['a', reading(true, null, null)]]);
    expect(listedLifecycleStates([record('a', true, true, 9)], { a: 'read' }, last)).toEqual({ a: 'read' });
  });

  it("keeps a failed read 'unknown'", () => {
    const last = new Map<string, CircleLifecycleReading | null>([['a', null]]);
    expect(listedLifecycleStates([record('a', true)], { a: 'unknown' }, last)).toEqual({ a: 'unknown' });
  });

  it('lists each circle once', () => {
    const last = new Map<string, CircleLifecycleReading | null>([['a', reading(true)]]);
    expect(listedLifecycleStates([record('a', true), record('a', false)], { a: 'read' }, last)).toEqual({ a: 'read' });
  });
});
