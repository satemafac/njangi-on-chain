// useListedCircleStops — the stop state of the dashboard's listed circles
// that have not started (listed-circle-stops.ts), read after the list is on
// screen, in an effect.
//
// Only circles listed as not active with current_cycle 0 are read, each once
// per visit and network; a failed read is read once more after a short wait.
// It returns, for each of those circles, where its read stands
// ('loading', 'stopped', 'not-stopped' or 'unknown'), for listedCircleStatus.
// Other circles are not in the result: their status does not depend on it.

import { useEffect, useMemo, useState } from 'react';
import type { NetworkType } from '@/services/whatsapp-registry-service';
import type { ListedStopReading } from '@/lib/circle-list-status';
import { readCircleRecoveryStopped } from '@/lib/circle-recovery-state';
import { getReadingSuiClient } from '@/lib/reading-sui-client';
import { circlesToReadForStop, listedStopReading, readStopsWithOneRetry, type StopRead } from '@/lib/listed-circle-stops';

export function useListedCircleStops(
  circles: readonly { id: string; isActive: boolean; currentCycle?: number | null }[],
  network: NetworkType,
): Record<string, ListedStopReading> {
  const idsKey = circlesToReadForStop(circles).sort().join(',');
  const [reads, setReads] = useState<{ network: NetworkType; byId: Record<string, StopRead> }>({
    network,
    byId: {},
  });

  useEffect(() => {
    const wanted = idsKey ? idsKey.split(',') : [];
    const known = reads.network === network ? reads.byId : {};
    const ids = wanted.filter((id) => !Object.prototype.hasOwnProperty.call(known, id));
    if (ids.length === 0) return;
    const client = getReadingSuiClient(network);
    return readStopsWithOneRetry(
      ids,
      (circleId) => readCircleRecoveryStopped(circleId, network, client),
      (readIds, readings) => {
        setReads((current) => {
          const byId = { ...(current.network === network ? current.byId : {}) };
          for (const id of readIds) byId[id] = readings[id] ?? null;
          return { network, byId };
        });
      },
    );
    // reads is left out on purpose: a landed read must not cancel its retry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsKey, network]);

  return useMemo(() => {
    const byId = reads.network === network ? reads.byId : {};
    const out: Record<string, ListedStopReading> = {};
    for (const id of idsKey ? idsKey.split(',') : []) {
      out[id] = listedStopReading(Object.prototype.hasOwnProperty.call(byId, id) ? byId[id] : undefined);
    }
    return out;
  }, [idsKey, network, reads]);
}
