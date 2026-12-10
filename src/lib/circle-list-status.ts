// circle-list-status — one status for a circle in the dashboard's lists.
//
// The dashboard's circle card, phone row, phone sheet and "Jump to circle"
// list all say whether a circle is running. They read the same circle record,
// and that record can come from the saved circle list (localStorage, kept for
// up to ten minutes, longer after a failed load), so a circle the admin just
// activated could read "Inactive" everywhere on the list while the round
// prompts, which read the chain, already asked members to pay.
//
// So the list's lifecycle fields are read again from the circle objects after
// the list is on screen (readCircleLifecycles: one batched object read), and
// laid over the record (applyLifecycleReadings). A circle whose object could
// not be read is "Status unknown": the saved value is not shown as if it
// were current, and the failed read never turns into "Inactive".
// listedCircleStatus is the one label every list spot shows.

import type { SuiClient } from '@mysten/sui/client';

export interface CircleLifecycleReading {
  isActive: boolean;
  /** null: the field was not on the object as read; the list's value stays. */
  isPausedAfterCycle: boolean | null;
  /** null: the field was not on the object as read; the list's value stays. */
  currentCycle: number | null;
}

export interface CircleLifecycleRecord {
  id: string;
  isActive: boolean;
  isPausedAfterCycle?: boolean;
  currentCycle?: number;
}

/**
 * Where the fresh read of a listed circle stands: not back yet, read (the
 * record now carries it), or failed.
 */
export type LiveLifecycleState = 'loading' | 'read' | 'unknown';

export type ListedCircleStatusTone = 'active' | 'inactive' | 'unknown';

export interface ListedCircleStatus {
  label:
    | 'Active'
    | 'Paused between laps'
    | 'Not started yet'
    | 'Stopped'
    | 'Checking…'
    | 'Ended'
    | 'Inactive'
    | 'Status unknown';
  tone: ListedCircleStatusTone;
}

/**
 * The stop state of a listed circle that has not started, as the dashboard
 * read it (listed-circle-stops.ts) and laid on the record: true stopped,
 * false not stopped, null the read failed, 'pending' the read is not back.
 * A circle can be stopped before Start (the organizer's stop, the away
 * period), and then it is not "Not started yet". Absent: the caller does not
 * read stops.
 */
export type ListedCircleStop = boolean | null | 'pending';

/**
 * The status every list spot shows for a circle: its record, unless the
 * fresh read of it failed. While that read is still out the record's own
 * status shows (the list as last read), and is corrected when the read lands.
 *
 * "Inactive" said nothing about why. Start moves current_cycle from 0 to 1,
 * the end of a lap sets paused_after_cycle while the circle stays active,
 * and only a stop (a vote, the away period, or the organizer's close) turns
 * an active circle off again (njangi_circles.move). So a record that carries
 * those fields reads "Not started yet", "Paused between laps" or "Ended".
 * The list does not read the stop state of a circle that has started, so
 * "Ended" covers a stop and a close alike (the circle page and Manage say
 * which); a record without current_cycle still reads "Inactive".
 *
 * A circle that has not started carries its stop state when the caller
 * reads it (`stopped`): "Stopped" when it was stopped before Start,
 * "Checking…" while that read is out, "Status unknown" when it failed, and
 * "Not started yet" when it reads not stopped; never "Not started yet" on a
 * guess. A record without `stopped` reads "Not started yet", as before.
 */
export function listedCircleStatus(
  circle: {
    isActive: boolean;
    isPausedAfterCycle?: boolean | null;
    currentCycle?: number | null;
    stopped?: ListedCircleStop;
  },
  live?: LiveLifecycleState,
): ListedCircleStatus {
  if (live === 'unknown') return { label: 'Status unknown', tone: 'unknown' };
  if (circle.isActive) {
    return circle.isPausedAfterCycle === true
      ? { label: 'Paused between laps', tone: 'active' }
      : { label: 'Active', tone: 'active' };
  }
  if (circle.currentCycle === 0) {
    if (circle.stopped === true) return { label: 'Stopped', tone: 'inactive' };
    if (circle.stopped === 'pending') return { label: 'Checking…', tone: 'unknown' };
    if (circle.stopped === null) return { label: 'Status unknown', tone: 'unknown' };
    return { label: 'Not started yet', tone: 'inactive' };
  }
  if (typeof circle.currentCycle === 'number' && circle.currentCycle > 0) return { label: 'Ended', tone: 'inactive' };
  return { label: 'Inactive', tone: 'inactive' };
}

function booleanField(value: unknown): boolean | null {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true') return true;
    if (normalized === 'false') return false;
  }
  return null;
}

function integerField(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return Math.trunc(parsed);
  }
  return null;
}

/**
 * The lifecycle fields of a circle object's content fields, or null when
 * is_active is not there to read (an unknown status is not a status).
 */
export function lifecycleFromFields(fields: unknown): CircleLifecycleReading | null {
  if (!fields || typeof fields !== 'object') return null;
  const record = fields as Record<string, unknown>;
  const isActive = booleanField(record.is_active);
  if (isActive === null) return null;
  return {
    isActive,
    isPausedAfterCycle: booleanField(record.paused_after_cycle),
    currentCycle: integerField(record.current_cycle),
  };
}

type ObjectReader = Pick<SuiClient, 'getObject'>;

/**
 * Read each circle's lifecycle fields from its object. The reads are issued
 * in one tick, so the reading client sends them as one batched object read
 * (sui-read coalesces them into multiGetObjects), and each circle still gets
 * its own outcome. Never throws: a circle whose read fails, whose object is
 * gone, or whose object has no readable is_active, maps to null.
 */
export async function readCircleLifecycles(
  circleIds: readonly string[],
  client: ObjectReader,
): Promise<Record<string, CircleLifecycleReading | null>> {
  const ids = Array.from(new Set(circleIds));
  const settled = await Promise.allSettled(
    ids.map((id) => client.getObject({ id, options: { showContent: true } })),
  );
  const out: Record<string, CircleLifecycleReading | null> = {};
  settled.forEach((result, index) => {
    if (result.status !== 'fulfilled') {
      out[ids[index]] = null;
      return;
    }
    const content = result.value?.data?.content as { dataType?: string; fields?: unknown } | null | undefined;
    out[ids[index]] = content && content.dataType === 'moveObject' ? lifecycleFromFields(content.fields) : null;
  });
  return out;
}

/** How long a failed read waits before its one retry. */
export const LIFECYCLE_RETRY_AFTER_MS = 2_500;

/**
 * readCircleLifecycles, then ONE retry of the circles whose read failed.
 * A batch can fail whole (a rate limit, a dropped connection), and nothing
 * else would read those circles again until the list changed, so every badge
 * would stay "Status unknown" for the visit. onReadings is called with the
 * first read's ids and readings, then, if any failed, once more after
 * retryAfterMs with just those ids. A read that fails again stays failed:
 * there is no second retry. The returned stop() cancels anything not yet
 * delivered, the retry included.
 */
export function readLifecyclesWithOneRetry(
  circleIds: readonly string[],
  client: ObjectReader,
  onReadings: (ids: string[], readings: Record<string, CircleLifecycleReading | null>) => void,
  retryAfterMs: number = LIFECYCLE_RETRY_AFTER_MS,
): () => void {
  const ids = Array.from(new Set(circleIds));
  let stopped = false;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;

  void readCircleLifecycles(ids, client).then((readings) => {
    if (stopped) return;
    onReadings(ids, readings);
    const failed = ids.filter((id) => !readings[id]);
    if (failed.length === 0) return;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      void readCircleLifecycles(failed, client).then((retried) => {
        if (!stopped) onReadings(failed, retried);
      });
    }, retryAfterMs);
  });

  return () => {
    stopped = true;
    if (retryTimer !== null) clearTimeout(retryTimer);
  };
}

/**
 * The circles with their lifecycle fields as read. Returns the same array
 * when nothing changed, so a caller's state update is a no-op. A circle with
 * no reading (null or missing) keeps its record as it is.
 */
export function applyLifecycleReadings<T extends CircleLifecycleRecord>(
  circles: T[],
  readings: Readonly<Record<string, CircleLifecycleReading | null | undefined>>,
): T[] {
  let changed = false;
  const next = circles.map((circle) => {
    const reading = readings[circle.id];
    if (!reading) return circle;
    const isPausedAfterCycle = reading.isPausedAfterCycle ?? circle.isPausedAfterCycle;
    const currentCycle = reading.currentCycle ?? circle.currentCycle;
    if (
      circle.isActive === reading.isActive &&
      circle.isPausedAfterCycle === isPausedAfterCycle &&
      circle.currentCycle === currentCycle
    ) {
      return circle;
    }
    changed = true;
    return { ...circle, isActive: reading.isActive, isPausedAfterCycle, currentCycle };
  });
  return changed ? next : circles;
}

/**
 * Which listed circles the fresh read must read (NJA-4877): one not read yet,
 * one whose read failed (null), and one listed with a lifecycle other than
 * its last reading, because the list was replaced by an older saved copy or
 * by a newer load the chain should confirm. A circle listed as last read
 * needs no read, so a list that grows reads only its new circles. A reading
 * field that was not on the object (null) is not compared.
 */
export function lifecycleIdsToRead(
  listed: readonly CircleLifecycleRecord[],
  lastReadings: ReadonlyMap<string, CircleLifecycleReading | null>,
): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const circle of listed) {
    if (seen.has(circle.id)) continue;
    seen.add(circle.id);
    const reading = lastReadings.get(circle.id);
    if (
      !reading ||
      reading.isActive !== circle.isActive ||
      (reading.isPausedAfterCycle !== null && reading.isPausedAfterCycle !== circle.isPausedAfterCycle) ||
      (reading.currentCycle !== null && reading.currentCycle !== circle.currentCycle)
    ) {
      ids.push(circle.id);
    }
  }
  return ids;
}

/**
 * Where each listed circle's fresh read stands (NJA-4877). A circle is 'read'
 * only while the list shows what was read: one put back with other values
 * (an older copy from a load) is 'loading' until its re-read lands, so
 * nothing, the saved list above all, takes those values for fresh ones. A
 * failed read stays 'unknown'; a circle with no outcome yet is 'loading'.
 */
export function listedLifecycleStates(
  listed: readonly CircleLifecycleRecord[],
  outcomes: Readonly<Record<string, Exclude<LiveLifecycleState, 'loading'>>>,
  lastReadings: ReadonlyMap<string, CircleLifecycleReading | null>,
): Record<string, LiveLifecycleState> {
  const due = new Set(lifecycleIdsToRead(listed, lastReadings));
  const out: Record<string, LiveLifecycleState> = {};
  for (const circle of listed) {
    if (Object.prototype.hasOwnProperty.call(out, circle.id)) continue;
    const outcome = Object.prototype.hasOwnProperty.call(outcomes, circle.id) ? outcomes[circle.id] : 'loading';
    out[circle.id] = outcome === 'read' && due.has(circle.id) ? 'loading' : outcome;
  }
  return out;
}

/**
 * The saved circles with the lifecycle of each fresh circle laid over them
 * (NJA-4877): the dashboard writes what it read into the saved list, so a
 * reload inside the list's lifetime paints the status as last read, not as
 * saved. Only circles already saved change, and only their lifecycle fields.
 * Returns the same array when nothing changed.
 */
export function withFreshLifecycles<T extends CircleLifecycleRecord>(
  saved: T[],
  fresh: readonly CircleLifecycleRecord[],
): T[] {
  const readings: Record<string, CircleLifecycleReading> = {};
  for (const circle of fresh) {
    readings[circle.id] = {
      isActive: circle.isActive,
      isPausedAfterCycle: circle.isPausedAfterCycle ?? null,
      currentCycle: circle.currentCycle ?? null,
    };
  }
  return applyLifecycleReadings(saved, readings);
}
