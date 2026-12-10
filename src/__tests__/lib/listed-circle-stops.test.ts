/**
 * listed-circle-stops.ts: which listed circles are read for their stop
 * state, and how a read lands. A read that fails is unknown, never "not
 * stopped", and is read once more after a short wait. Ids are synthetic.
 */
import {
  circlesToReadForStop,
  listedStopReading,
  readListedCircleStops,
  readStopsWithOneRetry,
} from '@/lib/listed-circle-stops';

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

describe('listedStopReading', () => {
  it('maps a read to what the list shows; not read yet is loading', () => {
    expect(listedStopReading(undefined)).toBe('loading');
    expect(listedStopReading(null)).toBe('unknown');
    expect(listedStopReading(true)).toBe('stopped');
    expect(listedStopReading(false)).toBe('not-stopped');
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
