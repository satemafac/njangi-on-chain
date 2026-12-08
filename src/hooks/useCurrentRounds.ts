// useCurrentRounds — each listed circle's current round, read after paint.
//
// The "Next payout" line (next-payout.ts) needs the round's state, which is
// not on the circle object. The read runs in an effect, so it never holds up
// the first paint, and every circle's round is read at once, not one after
// another. Until a circle's read lands, its entry is 'loading'; a read that
// fails is `unknown` (readCurrentRound never throws).
//
// Only circles that need a reading are read (useIdKeyedReadings, NJA-4877):
// a list that grows reads its new circles, not every circle again, and a
// circle whose read failed is read again with the next list. A circle that
// leaves the list (paused, finished) and comes back is read afresh. The
// readings belong to one network. `refreshKey` reads every circle again.
// Each read waits out a rate limit, or a read no source answered, before it
// counts as failed (circle-reading-limiter.ts).
//
// List only circles whose round matters: active and not paused between laps.
// For anything else nextPayoutView answers from the lifecycle alone.

import { useMemo } from 'react';
import type { NetworkType } from '@/services/whatsapp-registry-service';
import { getReadingSuiClient } from '@/lib/reading-sui-client';
import { readCurrentRound, type CurrentRoundReading } from '@/lib/next-payout';
import { useIdKeyedReadings } from '@/hooks/useIdKeyedReadings';
import { circleReadings } from '@/lib/circle-reading-limiter';

const roundReadFailed = (reading: CurrentRoundReading) => reading.status === 'unknown';

export function useCurrentRounds(
  circleIds: readonly string[],
  network: NetworkType,
  /** Change it to read again (a page passes the circle state it re-read). */
  refreshKey?: unknown,
): Record<string, CurrentRoundReading | 'loading'> {
  const idsKey = Array.from(new Set(circleIds)).sort().join(',');
  const readings = useIdKeyedReadings<CurrentRoundReading>(
    circleIds,
    (id) => readCurrentRound(network, id, getReadingSuiClient(network), circleReadings.run),
    { isFailed: roundReadFailed, resetKey: network, refreshKey },
  );

  return useMemo(() => {
    const out: Record<string, CurrentRoundReading | 'loading'> = {};
    for (const id of idsKey ? idsKey.split(',') : []) {
      out[id] = readings[id] ?? 'loading';
    }
    return out;
  }, [idsKey, readings]);
}
