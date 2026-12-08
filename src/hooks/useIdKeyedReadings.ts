// useIdKeyedReadings — one reading per listed id, read after paint, and only
// for ids that need one (NJA-4877).
//
// The rules are in src/lib/id-keyed-reads.ts: a new list reads only its
// unread ids and those whose reading failed; a reading leaves with its id.
// Reads run in an effect, every due id at once. A list that changes while
// reads are out does not cancel them: an answer is kept if its id is still
// listed. `resetKey` names whose readings these are (a member, a network):
// when it changes they are dropped before the next render shows them.
// `refreshKey` reads every listed id again, the old readings showing until
// the new ones land. An id whose read fails (a failed reading, or a read
// that throws) is read once more ID_READ_RETRY_AFTER_MS later (runIdReads),
// since after a load the list may never change again; past that, with the
// next list.

import { useEffect, useMemo, useRef, useState } from 'react';
import { createIdKeyedReads, runIdReads, type IdKeyedReads } from '@/lib/id-keyed-reads';

export function useIdKeyedReadings<T>(
  ids: readonly string[],
  read: (id: string) => Promise<T>,
  options: {
    /** A reading that failed, to be read again with the next list. */
    isFailed: (reading: T) => boolean;
    /** Whose readings these are; changing it drops them all. */
    resetKey: string;
    /** Changing it reads every listed id again. */
    refreshKey?: unknown;
  },
): Readonly<Record<string, T>> {
  const { isFailed, resetKey, refreshKey } = options;
  const idsKey = Array.from(new Set(ids)).sort().join(',');
  const tracker = useRef<IdKeyedReads<T> | null>(null);
  if (tracker.current === null) tracker.current = createIdKeyedReads<T>(isFailed);
  const [snapshot, setSnapshot] = useState<{ resetKey: string; byId: Readonly<Record<string, T>> }>({
    resetKey,
    byId: {},
  });

  // The latest read and isFailed, so a caller's inline closures need no memo.
  const readRef = useRef(read);
  const isFailedRef = useRef(isFailed);
  useEffect(() => {
    readRef.current = read;
    isFailedRef.current = isFailed;
  });

  // Pending one-shot retries; cleared on unmount and on reset.
  const retryTimers = useRef(new Set<ReturnType<typeof setTimeout>>());

  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    const timers = retryTimers.current;
    return () => {
      mounted.current = false;
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
    };
  }, []);

  const seen = useRef<{ resetKey: string; refreshKey: unknown } | null>(null);

  useEffect(() => {
    const tracked = tracker.current;
    if (!tracked) return;
    const timers = retryTimers.current;
    const previous = seen.current;
    const reset = previous !== null && previous.resetKey !== resetKey;
    if (reset) {
      tracked.reset();
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
    }
    const refresh = previous !== null && !reset && !Object.is(previous.refreshKey, refreshKey);
    seen.current = { resetKey, refreshKey };

    const listed = idsKey ? idsKey.split(',') : [];
    const { reads, dropped } = tracked.update(listed, { refresh });
    if (dropped || reset) {
      setSnapshot({ resetKey, byId: tracked.readings() });
    }
    if (reads.length === 0) return;
    void runIdReads(tracked, reads, {
      read: (id) => readRef.current(id),
      isFailed: (reading) => isFailedRef.current(reading),
      onKept: () => {
        if (mounted.current) setSnapshot({ resetKey, byId: tracked.readings() });
      },
      isCurrent: () => mounted.current && seen.current?.resetKey === resetKey,
      later: (retry, ms) => {
        const timer = setTimeout(() => {
          timers.delete(timer);
          retry();
        }, ms);
        timers.add(timer);
      },
    });
  }, [idsKey, resetKey, refreshKey]);

  return useMemo(() => {
    if (snapshot.resetKey !== resetKey) return {};
    const out: Record<string, T> = {};
    for (const id of idsKey ? idsKey.split(',') : []) {
      const reading = snapshot.byId[id];
      if (reading !== undefined) out[id] = reading;
    }
    return out;
  }, [idsKey, resetKey, snapshot]);
}
