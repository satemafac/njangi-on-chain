// useListedCircleStops — the stop state of the dashboard's listed circles
// that have not started (listed-circle-stops.ts), read after the list is on
// screen and laid on the records themselves (`stopped`).
//
// Only circles listed as not active with current_cycle 0 are read, each once
// per visit and network; a failed read is read once more after a short wait.
// Until its read is back a circle carries 'pending' ("Checking…" in the
// list), then true, false, or null for a failed read ("Status unknown").
//
// The value goes on the record, not beside it, so every list spot reads it
// through the record it already shows (listedCircleStatus). It is laid
// before paint, so a circle never shows "Not started yet" while its read is
// out, and again whenever a load replaces the records: withStopReadings
// returns the same array once every record carries its value, so nothing
// loops. It is never written to the saved list: that write copies only the
// lifecycle fields (withFreshLifecycles). The id-keyed reads (join requests,
// deposits, rounds, lifecycle) key on ids and lifecycle values, so a new
// `stopped` on a record starts none of them.

import { useEffect, useLayoutEffect, useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import type { NetworkType } from '@/services/whatsapp-registry-service';
import type { ListedCircleStop } from '@/lib/circle-list-status';
import { readCircleRecoveryStopped } from '@/lib/circle-recovery-state';
import { getReadingSuiClient } from '@/lib/reading-sui-client';
import {
  circlesToReadForStop,
  readStopsWithOneRetry,
  stopFieldFor,
  withStopReadings,
  type StopRead,
} from '@/lib/listed-circle-stops';

// Before paint in the browser; the server never paints, and warns about
// useLayoutEffect.
const useBeforePaintEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

type ListedRecord = { id: string; isActive: boolean; currentCycle?: number | null; stopped?: ListedCircleStop };

export function useListedCircleStops<T extends ListedRecord>(
  circles: readonly T[],
  setCircles: Dispatch<SetStateAction<T[]>>,
  network: NetworkType,
): void {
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
      // A circle whose config predates recovery cannot be stopped: "Not
      // started yet", not "Status unknown" (configPredatesRecovery).
      (circleId) => readCircleRecoveryStopped(circleId, network, client, { configWithoutRecovery: 'not-stopped' }),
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

  const fields = useMemo(() => {
    const byId = reads.network === network ? reads.byId : {};
    const out: Record<string, ListedCircleStop> = {};
    for (const id of idsKey ? idsKey.split(',') : []) {
      out[id] = stopFieldFor(Object.prototype.hasOwnProperty.call(byId, id) ? byId[id] : undefined);
    }
    return out;
  }, [idsKey, network, reads]);

  useBeforePaintEffect(() => {
    setCircles((current) => withStopReadings(current, fields));
  }, [circles, fields, setCircles]);
}
