// useCurrentRounds — each listed circle's current round, read after paint.
//
// The "Next payout" line (next-payout.ts) needs the round's state, which is
// not on the circle object. The read runs in an effect, so it never holds up
// the first paint, and every circle's round is read at once (Promise.all),
// not one after another. Until a circle's read lands, its entry is
// 'loading'; a read that fails is `unknown` (readCurrentRound never throws).
//
// List only circles whose round matters: active and not paused between laps.
// For anything else nextPayoutView answers from the lifecycle alone.

import { useEffect, useMemo, useState } from 'react';
import type { NetworkType } from '@/services/whatsapp-registry-service';
import { getReadingSuiClient } from '@/lib/reading-sui-client';
import { readCurrentRound, type CurrentRoundReading } from '@/lib/next-payout';

export function useCurrentRounds(
  circleIds: readonly string[],
  network: NetworkType,
  /** Change it to read again (a page passes the circle state it re-read). */
  refreshKey?: unknown,
): Record<string, CurrentRoundReading | 'loading'> {
  const idsKey = Array.from(new Set(circleIds)).sort().join(',');
  const [readings, setReadings] = useState<{ network: NetworkType; byId: Record<string, CurrentRoundReading> }>({
    network,
    byId: {},
  });

  useEffect(() => {
    const ids = idsKey ? idsKey.split(',') : [];
    if (ids.length === 0) return;
    let cancelled = false;
    const client = getReadingSuiClient(network);
    void Promise.all(
      ids.map(async (id) => [id, await readCurrentRound(network, id, client)] as const),
    ).then((entries) => {
      if (cancelled) return;
      setReadings((current) => ({
        network,
        // A reading belongs to one network: another network's are dropped.
        byId: { ...(current.network === network ? current.byId : {}), ...Object.fromEntries(entries) },
      }));
    });
    return () => {
      cancelled = true;
    };
  }, [idsKey, network, refreshKey]);

  return useMemo(() => {
    const out: Record<string, CurrentRoundReading | 'loading'> = {};
    for (const id of idsKey ? idsKey.split(',') : []) {
      out[id] = (readings.network === network ? readings.byId[id] : undefined) ?? 'loading';
    }
    return out;
  }, [idsKey, network, readings]);
}
