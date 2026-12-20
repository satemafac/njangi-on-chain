/**
 * The idle sign-out's timer (src/hooks/useIdleTimer.ts) and the activity it
 * cannot see by itself (src/lib/idle-activity.ts).
 *
 * The timer counts input events on our own window. Taps and typing inside
 * another site's frame never reach that window, so a member in the middle of
 * Coinbase's checkout looked idle and could be signed out part-way through a
 * purchase. The checkout panel now reports each step the frame announces.
 *
 * Pinned here:
 * - Fifteen quiet minutes still end the session.
 * - A reported activity starts the fifteen minutes again, exactly as a
 *   mouse move does, and no longer once the timer is torn down.
 * - Reporting does nothing where there is no window (server render).
 *
 * The repo has no React renderer for tests, so React's hooks are replaced by
 * a small synchronous stand-in that runs the effect once. Node's EventTarget
 * plays the window.
 */
import { IDLE_ACTIVITY_EVENT, reportActivity } from '@/lib/idle-activity';

const mockCleanups: Array<() => void> = [];

jest.mock('react', () => ({
  useRef: (initial: unknown) => ({ current: initial }),
  useEffect: (effect: () => void | (() => void)) => {
    const cleanup = effect();
    if (typeof cleanup === 'function') mockCleanups.push(cleanup);
  },
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { DEFAULT_IDLE_EVENTS, useIdleTimer } = require('@/hooks/useIdleTimer') as typeof import('@/hooks/useIdleTimer');

const MINUTE = 60 * 1000;
const savedWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');

function setWindow(value: EventTarget | undefined) {
  Object.defineProperty(globalThis, 'window', { value, configurable: true, writable: true });
}

beforeEach(() => {
  jest.useFakeTimers();
  setWindow(new EventTarget());
});

afterEach(() => {
  while (mockCleanups.length > 0) mockCleanups.pop()!();
  jest.useRealTimers();
  if (savedWindow) Object.defineProperty(globalThis, 'window', savedWindow);
  else delete (globalThis as { window?: unknown }).window;
});

describe('useIdleTimer', () => {
  it('calls onIdle after fifteen quiet minutes, and not before', () => {
    const onIdle = jest.fn();
    useIdleTimer({ onIdle });

    jest.advanceTimersByTime(15 * MINUTE - 1);
    expect(onIdle).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  it('starts the fifteen minutes again on input in our own window', () => {
    const onIdle = jest.fn();
    useIdleTimer({ onIdle });

    jest.advanceTimersByTime(14 * MINUTE);
    window.dispatchEvent(new Event('mousemove'));
    jest.advanceTimersByTime(14 * MINUTE);
    expect(onIdle).not.toHaveBeenCalled();
    jest.advanceTimersByTime(MINUTE);
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  it("starts them again on a reported activity: a step inside another site's frame", () => {
    const onIdle = jest.fn();
    useIdleTimer({ onIdle });

    // Three steps of a checkout, each well inside the limit, 36 minutes in all.
    for (let step = 0; step < 3; step += 1) {
      jest.advanceTimersByTime(12 * MINUTE);
      reportActivity();
    }
    expect(onIdle).not.toHaveBeenCalled();

    // The member then walks away: fifteen minutes after the last step.
    jest.advanceTimersByTime(15 * MINUTE - 1);
    expect(onIdle).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  it('listens for the reported activity next to the six browser events', () => {
    expect(DEFAULT_IDLE_EVENTS).toEqual([
      'mousedown',
      'mousemove',
      'keypress',
      'scroll',
      'touchstart',
      'click',
      IDLE_ACTIVITY_EVENT,
    ]);
  });

  it('stops counting and stops listening once it is torn down', () => {
    const onIdle = jest.fn();
    useIdleTimer({ onIdle });

    mockCleanups.pop()!();
    reportActivity();
    jest.advanceTimersByTime(60 * MINUTE);
    expect(onIdle).not.toHaveBeenCalled();
  });
});

describe('reportActivity', () => {
  it('sends the one event the timer listens for', () => {
    const heard = jest.fn();
    window.addEventListener(IDLE_ACTIVITY_EVENT, heard);
    reportActivity();
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('does nothing where there is no window', () => {
    setWindow(undefined);
    expect(() => reportActivity()).not.toThrow();
  });
});
