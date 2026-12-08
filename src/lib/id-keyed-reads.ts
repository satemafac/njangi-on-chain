// id-keyed-reads.ts — which of a list's ids to read, as the list changes
// (NJA-4877).
//
// The dashboard reads several things per listed circle after the cards paint
// (pending join requests, the member's deposit, the current round). Each
// read every listed circle again whenever the list changed, and the list
// changes once per circle while it loads (each card is shown as it is read),
// so an organizer with 31 circles had each of them read up to 31 times.
//
// The tracker keeps each listed id's reading and answers, for a new list,
// only the ids to read now:
//   - an id with no reading, or a failed one, that is not already being read;
//   - every listed id when the caller asks for a refresh (the old readings
//     stay until the new ones land).
// A reading is dropped when its id leaves the list, so an id that comes back
// is read again rather than shown from before it left. A read that lands for
// an id no longer listed, or after a newer read of it started (a refresh, a
// reset), is not kept. reset() forgets everything: the readings belonged to
// another member or network.
//
// After a load the list may not change again, so a failed read would wait
// for a reload. retry() gives the caller the reads to start for ids whose
// read just failed, if they are still listed, still failed and not already
// being read again.

/** How long after a failed read its id is read once more. */
export const ID_READ_RETRY_AFTER_MS = 2_500;

export interface IdReadTicket {
  id: string;
  /** Which read of the id this is; only the latest one's answer is kept. */
  ticket: number;
}

export interface IdKeyedReads<T> {
  /** The readings of listed ids that have landed. */
  readings(): Readonly<Record<string, T>>;
  /**
   * The list is now `listedIds`. Forgets the readings of ids no longer
   * listed and returns the reads to start: listed ids with no reading or a
   * failed one and no read out, or, with `refresh`, every listed id.
   * `dropped` says whether a reading was forgotten.
   */
  update(listedIds: readonly string[], options?: { refresh?: boolean }): { reads: IdReadTicket[]; dropped: boolean };
  /** A read landed. True when its answer was kept. */
  land(read: IdReadTicket, reading: T): boolean;
  /** A read failed without an answer: the id is read again at the next update. */
  abandon(read: IdReadTicket): void;
  /**
   * The reads to start again for `ids`: those still listed, with no reading
   * or a failed one, and no read out.
   */
  retry(ids: readonly string[]): IdReadTicket[];
  /** Forget every reading and every read out. */
  reset(): void;
}

export function createIdKeyedReads<T>(isFailed: (reading: T) => boolean): IdKeyedReads<T> {
  let byId: Record<string, T> = {};
  let listed = new Set<string>();
  const outstanding = new Map<string, number>();
  let nextTicket = 1;

  const start = (id: string): IdReadTicket => {
    const read = { id, ticket: nextTicket };
    nextTicket += 1;
    outstanding.set(id, read.ticket);
    return read;
  };
  const isLatest = (read: IdReadTicket) => outstanding.get(read.id) === read.ticket;

  return {
    readings: () => byId,
    update(listedIds, options) {
      listed = new Set(listedIds);
      let dropped = false;
      const kept: Record<string, T> = {};
      for (const [id, reading] of Object.entries(byId)) {
        if (listed.has(id)) kept[id] = reading;
        else dropped = true;
      }
      if (dropped) byId = kept;
      for (const id of Array.from(outstanding.keys())) {
        if (!listed.has(id)) outstanding.delete(id);
      }
      const reads: IdReadTicket[] = [];
      for (const id of listed) {
        const reading = byId[id];
        const due = options?.refresh || reading === undefined || isFailed(reading);
        if (!due) continue;
        if (!options?.refresh && outstanding.has(id)) continue;
        reads.push(start(id));
      }
      return { reads, dropped };
    },
    land(read, reading) {
      if (!isLatest(read)) return false;
      outstanding.delete(read.id);
      if (!listed.has(read.id)) return false;
      byId = { ...byId, [read.id]: reading };
      return true;
    },
    abandon(read) {
      if (isLatest(read)) outstanding.delete(read.id);
    },
    retry(ids) {
      const reads: IdReadTicket[] = [];
      for (const id of new Set(ids)) {
        if (!listed.has(id) || outstanding.has(id)) continue;
        const reading = byId[id];
        if (reading !== undefined && !isFailed(reading)) continue;
        reads.push(start(id));
      }
      return reads;
    },
    reset() {
      byId = {};
      outstanding.clear();
    },
  };
}

/** What a run of reads needs from its caller (the hook). */
export interface IdReadRun<T> {
  read: (id: string) => Promise<T>;
  isFailed: (reading: T) => boolean;
  /** Some answers were kept: show tracked.readings(). */
  onKept: () => void;
  /** Whether answers are still wanted (mounted, same member and network). */
  isCurrent: () => boolean;
  /** Runs `retry` after `ms` (a timer the caller can clear). */
  later: (retry: () => void, ms: number) => void;
}

/**
 * Starts `tickets`' reads and lands their answers. A read that fails (a
 * failed reading, or a read that throws) gets one more read
 * ID_READ_RETRY_AFTER_MS later, if its id is still listed, still failed and
 * not being read already; a retry that fails waits for the next list.
 */
export async function runIdReads<T>(
  tracked: IdKeyedReads<T>,
  tickets: readonly IdReadTicket[],
  run: IdReadRun<T>,
  isRetry = false,
): Promise<void> {
  const landed = await Promise.all(
    tickets.map(async (ticket) => {
      try {
        return { ticket, reading: await run.read(ticket.id), ok: true as const };
      } catch {
        return { ticket, ok: false as const };
      }
    }),
  );
  let kept = false;
  const failed: string[] = [];
  for (const outcome of landed) {
    if (outcome.ok) {
      const keptHere = tracked.land(outcome.ticket, outcome.reading);
      kept = keptHere || kept;
      if (keptHere && run.isFailed(outcome.reading)) failed.push(outcome.ticket.id);
    } else {
      tracked.abandon(outcome.ticket);
      failed.push(outcome.ticket.id);
    }
  }
  if (kept) run.onKept();
  if (isRetry || failed.length === 0 || !run.isCurrent()) return;
  run.later(() => {
    if (!run.isCurrent()) return;
    const again = tracked.retry(failed);
    if (again.length > 0) void runIdReads(tracked, again, run, true);
  }, ID_READ_RETRY_AFTER_MS);
}
