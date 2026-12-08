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
    reset() {
      byId = {};
      outstanding.clear();
    },
  };
}
