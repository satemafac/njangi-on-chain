/**
 * listed-circle-stops.ts: which listed circles are read for their stop
 * state, and how a read lands. A read that fails is unknown, never "not
 * stopped", and is read once more after a short wait. Ids are synthetic.
 */
import {
  circlesToReadForStop,
  readListedCircleStops,
  readStopsWithOneRetry,
  stopFieldFor,
  withStopReadings,
} from '@/lib/listed-circle-stops';
import type { ListedCircleStop } from '@/lib/circle-list-status';

const A = '0x' + 'a'.repeat(64);
const B = '0x' + 'b'.repeat(64);
const C = '0x' + 'c'.repeat(64);

describe('circlesToReadForStop', () => {
  it('reads only circles that are not active with current_cycle 0, each once', () => {
    expect(
      circlesToReadForStop([
        { id: A, isActive: false, currentCycle: 0 },
        { id: B, isActive: true, currentCycle: 0 },
        { id: C, isActive: false, currentCycle: 2 },
        { id: A, isActive: false, currentCycle: 0 },
        { id: B, isActive: false },
      ]),
    ).toEqual([A]);
  });
});

describe('stopFieldFor', () => {
  it('maps a read to what the record carries; not read yet is pending', () => {
    expect(stopFieldFor(undefined)).toBe('pending');
    expect(stopFieldFor(null)).toBeNull();
    expect(stopFieldFor(true)).toBe(true);
    expect(stopFieldFor(false)).toBe(false);
  });
});

describe('withStopReadings', () => {
  const list: Array<{ id: string; isActive: boolean; currentCycle: number; stopped?: ListedCircleStop }> = [
    { id: A, isActive: false, currentCycle: 0 },
    { id: B, isActive: true, currentCycle: 2 },
  ];

  it('lays each reading on its record and leaves other circles as they are', () => {
    const next = withStopReadings(list, { [A]: 'pending' });
    expect(next).not.toBe(list);
    expect(next[0]).toEqual({ id: A, isActive: false, currentCycle: 0, stopped: 'pending' });
    expect(next[1]).toBe(list[1]);
    const read = withStopReadings(next, { [A]: true });
    expect(read[0].stopped).toBe(true);
  });

  it('returns the same array once every record carries its value, so a state update stops there', () => {
    const once = withStopReadings(list, { [A]: null });
    expect(withStopReadings(once, { [A]: null })).toBe(once);
    expect(withStopReadings(list, {})).toBe(list);
  });
});

describe('readListedCircleStops', () => {
  it('a read that throws or returns no boolean is failed (null), never false', async () => {
    const readStop = jest.fn(async (id: string) => {
      if (id === A) return true;
      if (id === B) throw new Error('rate limited');
      return null;
    });
    await expect(readListedCircleStops([A, B, C, A], readStop)).resolves.toEqual({ [A]: true, [B]: null, [C]: null });
    expect(readStop).toHaveBeenCalledTimes(3);
  });
});

describe('readStopsWithOneRetry', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('reads failed circles once more, and no more', async () => {
    const answers: Record<string, Array<boolean | null>> = { [A]: [false], [B]: [null, true], [C]: [null, null] };
    const readStop = jest.fn(async (id: string) => answers[id].shift() ?? null);
    const onReadings = jest.fn();

    readStopsWithOneRetry([A, B, C], readStop, onReadings, 1_000);
    await jest.runAllTimersAsync();

    expect(onReadings).toHaveBeenNthCalledWith(1, [A, B, C], { [A]: false, [B]: null, [C]: null });
    expect(onReadings).toHaveBeenNthCalledWith(2, [B, C], { [B]: true, [C]: null });
    expect(onReadings).toHaveBeenCalledTimes(2);
    expect(readStop).toHaveBeenCalledTimes(5);
  });

  it('delivers nothing once stopped', async () => {
    const onReadings = jest.fn();
    const stop = readStopsWithOneRetry([A], async () => null, onReadings, 1_000);
    stop();
    await jest.runAllTimersAsync();
    expect(onReadings).not.toHaveBeenCalled();
  });
});
