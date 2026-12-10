// listed-circle-stops.ts — whether a listed circle that has not started was
// stopped before Start.
//
// The dashboard's lists say "Not started yet" for a circle with is_active
// off and current_cycle 0. A circle can also be stopped before Start (the
// organizer's stop, the away period): is_active stays off and current_cycle
// stays 0, so those two fields alone cannot tell the two apart. The stop
// lives in the circle's CircleConfig (recovery_state, circle-recovery-state.ts),
// so only those circles are read for it, with object reads (the config's
// dynamic field and object), never an event scan.
//
// A read that failed is unknown, never "not stopped"
// (circle-recovery-state.ts readCircleRecoveryStopped returns null for it).
// It is read once more after a short wait, like the lifecycle read.
//
// The reading is laid on the circle's record (`stopped`, withStopReadings),
// so every list spot reads it from the record it already shows.

import { LIFECYCLE_RETRY_AFTER_MS, type ListedCircleStop } from '@/lib/circle-list-status';

/** The stop state as read: true stopped, false not stopped, null failed. */
export type StopRead = boolean | null;

/** The listed circles whose status depends on the stop state: not active, current_cycle 0. */
export function circlesToReadForStop(
  circles: readonly { id: string; isActive: boolean; currentCycle?: number | null }[],
): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const circle of circles) {
    if (seen.has(circle.id)) continue;
    seen.add(circle.id);
    if (!circle.isActive && circle.currentCycle === 0) ids.push(circle.id);
  }
  return ids;
}

/** A circle's stop read as its record carries it; undefined (not read yet) is 'pending'. */
export function stopFieldFor(read: StopRead | undefined): ListedCircleStop {
  return read === undefined ? 'pending' : read;
}

/**
 * The circles with `stopped` laid on the ones in `stops`. Returns the same
 * array when every record already carries its value, so a caller's state
 * update is a no-op and nothing loops. Circles not in `stops` are untouched.
 */
export function withStopReadings<T extends { id: string; stopped?: ListedCircleStop }>(
  circles: T[],
  stops: Readonly<Record<string, ListedCircleStop>>,
): T[] {
  let changed = false;
  const next = circles.map((circle) => {
    if (!Object.prototype.hasOwnProperty.call(stops, circle.id)) return circle;
    const stopped = stops[circle.id];
    if (circle.stopped === stopped) return circle;
    changed = true;
    return { ...circle, stopped };
  });
  return changed ? next : circles;
}

/**
 * Read each circle's stop state. Never throws: a read that throws counts as
 * failed (null), like one that returns null.
 */
export async function readListedCircleStops(
  ids: readonly string[],
  readStop: (circleId: string) => Promise<StopRead>,
): Promise<Record<string, StopRead>> {
  const unique = Array.from(new Set(ids));
  const settled = await Promise.allSettled(unique.map((id) => readStop(id)));
  const out: Record<string, StopRead> = {};
  settled.forEach((result, index) => {
    const value = result.status === 'fulfilled' ? result.value : null;
    out[unique[index]] = typeof value === 'boolean' ? value : null;
  });
  return out;
}

/**
 * readListedCircleStops, then ONE retry of the circles whose read failed,
 * after retryAfterMs. onReadings gets the first read's ids and readings, then
 * the retried ones. The returned stop() cancels anything not yet delivered.
 */
export function readStopsWithOneRetry(
  ids: readonly string[],
  readStop: (circleId: string) => Promise<StopRead>,
  onReadings: (ids: string[], readings: Record<string, StopRead>) => void,
  retryAfterMs: number = LIFECYCLE_RETRY_AFTER_MS,
): () => void {
  const unique = Array.from(new Set(ids));
  let stopped = false;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;

  void readListedCircleStops(unique, readStop).then((readings) => {
    if (stopped) return;
    onReadings(unique, readings);
    const failed = unique.filter((id) => readings[id] === null);
    if (failed.length === 0) return;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      void readListedCircleStops(failed, readStop).then((retried) => {
        if (!stopped) onReadings(failed, retried);
      });
    }, retryAfterMs);
  });

  return () => {
    stopped = true;
    if (retryTimer !== null) clearTimeout(retryTimer);
  };
}
