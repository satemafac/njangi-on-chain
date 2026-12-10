/**
 * useListedCircleStops on the dashboard's list: a circle that has not
 * started carries 'pending' until its stop read is back, then the reading;
 * running circles are not read; and once every record carries its value the
 * list update is a no-op, so merging into the list never loops.
 *
 * A small stand-in for React's hooks (state slots, effects re-run when their
 * deps change, cleanups), as in the other hook tests: Jest runs in node with
 * no renderer. Ids are synthetic.
 */
import type { ListedCircleStop } from '@/lib/circle-list-status';

type Effect = () => void | (() => void);
const mockSlots: unknown[] = [];
let mockCursor = 0;
const mockPending: Array<() => void> = [];

function mockDepsChanged(index: number, deps: unknown[] | undefined): boolean {
  const previous = mockSlots[index] as { deps?: unknown[] } | undefined;
  if (!previous || !deps || !previous.deps) return true;
  return deps.length !== previous.deps.length || deps.some((dep, i) => !Object.is(dep, previous.deps![i]));
}

function mockEffect(effect: Effect, deps?: unknown[]) {
  const index = mockCursor++;
  if (!mockDepsChanged(index, deps)) return;
  const previous = mockSlots[index] as { cleanup?: () => void } | undefined;
  mockSlots[index] = { deps };
  mockPending.push(() => {
    previous?.cleanup?.();
    const cleanup = effect();
    (mockSlots[index] as { cleanup?: () => void }).cleanup = typeof cleanup === 'function' ? cleanup : undefined;
  });
}

jest.mock('react', () => ({
  useState: (init: unknown) => {
    const index = mockCursor++;
    if (!(index in mockSlots)) mockSlots[index] = typeof init === 'function' ? (init as () => unknown)() : init;
    const set = (update: unknown) => {
      mockSlots[index] =
        typeof update === 'function' ? (update as (previous: unknown) => unknown)(mockSlots[index]) : update;
    };
    return [mockSlots[index], set];
  },
  useMemo: (fn: () => unknown, deps: unknown[]) => {
    const index = mockCursor++;
    const previous = mockSlots[index] as { deps: unknown[]; value: unknown } | undefined;
    if (previous && !mockDepsChanged(index, deps)) return previous.value;
    const value = fn();
    mockSlots[index] = { deps, value };
    return value;
  },
  useEffect: mockEffect,
  useLayoutEffect: mockEffect,
}));

const mockReadStop = jest.fn();
jest.mock('@/lib/circle-recovery-state', () => ({
  readCircleRecoveryStopped: (...args: unknown[]) => mockReadStop(...args),
}));
jest.mock('@/lib/reading-sui-client', () => ({ getReadingSuiClient: jest.fn(() => ({})) }));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { useListedCircleStops } = require('@/hooks/useListedCircleStops') as typeof import('@/hooks/useListedCircleStops');

type Row = { id: string; isActive: boolean; currentCycle?: number; stopped?: ListedCircleStop };

const NOT_STARTED = '0x' + 'a'.repeat(64);
const RUNNING = '0x' + 'b'.repeat(64);

let list: Row[] = [];
let listUpdates = 0;
const setCircles = (update: Row[] | ((current: Row[]) => Row[])) => {
  const next = typeof update === 'function' ? update(list) : update;
  if (next !== list) listUpdates += 1;
  list = next;
};

/** One render, then its effects, as React would run them. */
function useRenderedStops() {
  mockCursor = 0;
  useListedCircleStops(list, setCircles, 'testnet');
  mockPending.splice(0).forEach((run) => run());
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  mockSlots.length = 0;
  mockPending.length = 0;
  mockReadStop.mockReset();
  listUpdates = 0;
  list = [
    { id: NOT_STARTED, isActive: false, currentCycle: 0 },
    { id: RUNNING, isActive: true, currentCycle: 2 },
  ];
});

describe('useListedCircleStops', () => {
  it('marks a circle that has not started pending, then lays its reading on the record', async () => {
    let answer: (value: boolean | null) => void = () => undefined;
    mockReadStop.mockImplementation(() => new Promise((resolve) => (answer = resolve)));

    useRenderedStops();
    expect(list[0].stopped).toBe('pending');
    expect(list[1].stopped).toBeUndefined();
    expect(mockReadStop).toHaveBeenCalledTimes(1);
    expect(mockReadStop.mock.calls[0][0]).toBe(NOT_STARTED);

    answer(true);
    await flush();
    useRenderedStops();
    useRenderedStops();
    expect(list[0].stopped).toBe(true);
    expect(mockReadStop).toHaveBeenCalledTimes(1);
  });

  it('settles: once the records carry their values, renders change nothing and read nothing', async () => {
    mockReadStop.mockResolvedValue(false);
    useRenderedStops();
    await flush();
    useRenderedStops();
    useRenderedStops();
    const settledUpdates = listUpdates;
    const settled = list;
    useRenderedStops();
    useRenderedStops();
    useRenderedStops();
    useRenderedStops();
    useRenderedStops();
    expect(list).toBe(settled);
    expect(listUpdates).toBe(settledUpdates);
    expect(list[0].stopped).toBe(false);
    expect(mockReadStop).toHaveBeenCalledTimes(1);
  });

  it('lays the reading again when a load replaces the records', async () => {
    mockReadStop.mockResolvedValue(null);
    useRenderedStops();
    await flush();
    useRenderedStops();
    expect(list[0].stopped).toBeNull();

    // A load puts fresh records in, without the field.
    list = [{ id: NOT_STARTED, isActive: false, currentCycle: 0 }, list[1]];
    useRenderedStops();
    useRenderedStops();
    expect(list[0].stopped).toBeNull();
  });
});
