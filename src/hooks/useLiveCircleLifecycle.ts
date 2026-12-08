// useLiveCircleLifecycle — the dashboard list's lifecycle fields, read again
// from the chain after the list is on screen.
//
// The list may come from the saved copy (see circle-list-status.ts), so a
// circle's Active/Inactive can be minutes old. This reads the listed circles'
// objects in one batched read, in an effect (never before the first paint),
// and lays is_active / paused_after_cycle / current_cycle over the list.
// Nothing changes when the reading matches. Circles whose read failed are
// read once more a few seconds later (readLifecyclesWithOneRetry).
//
// It returns where each listed circle's read stands ('loading', 'read' or
// 'unknown'), so a circle whose read failed shows "Status unknown" instead of
// the saved value.
//
// It reads only the circles that need it (lifecycleIdsToRead, NJA-4877): one
// not read yet, one whose read failed, and one listed with a lifecycle other
// than its last reading, so a list replaced by an older saved copy is still
// corrected. A list that grows while it loads reads its new circles, not
// every circle again; after its own update it finds nothing to read. A
// circle that leaves the list is forgotten and read afresh if it comes back.
//
// 'read' means the list shows what was read. When a load puts an older copy
// of a read circle back in the list, that circle is 'loading' again until
// its re-read lands, so nothing (the saved list above all) takes the older
// values for fresh ones.

import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { NetworkType } from '@/services/whatsapp-registry-service';
import { getReadingSuiClient } from '@/lib/reading-sui-client';
import {
  applyLifecycleReadings,
  lifecycleIdsToRead,
  listedLifecycleStates,
  readLifecyclesWithOneRetry,
  type CircleLifecycleReading,
  type CircleLifecycleRecord,
  type LiveLifecycleState,
} from '@/lib/circle-list-status';

type ReadOutcome = Exclude<LiveLifecycleState, 'loading'>;

export function useLiveCircleLifecycle<T extends CircleLifecycleRecord>(
  circles: readonly T[],
  setCircles: Dispatch<SetStateAction<T[]>>,
  network: NetworkType,
): Record<string, LiveLifecycleState> {
  const idsKey = Array.from(new Set(circles.map((circle) => circle.id))).sort().join(',');
  const listedKey = circles
    .map((circle) => `${circle.id}:${circle.isActive}:${circle.isPausedAfterCycle}:${circle.currentCycle}`)
    .sort()
    .join(',');
  const [outcomes, setOutcomes] = useState<{ network: NetworkType; byId: Record<string, ReadOutcome> }>({
    network,
    byId: {},
  });

  // The list as rendered, for the effect below (it runs on its keys).
  const listed = useRef(circles);
  useEffect(() => {
    listed.current = circles;
  });
  // Each listed circle's last reading on this network; null when it failed.
  const lastReadings = useRef<{ network: NetworkType; byId: Map<string, CircleLifecycleReading | null> }>({
    network,
    byId: new Map(),
  });

  useEffect(() => {
    if (lastReadings.current.network !== network) {
      lastReadings.current = { network, byId: new Map() };
    }
    const known = lastReadings.current.byId;
    const listedIds = new Set(idsKey ? idsKey.split(',') : []);
    let forgot = false;
    for (const id of Array.from(known.keys())) {
      if (!listedIds.has(id)) {
        known.delete(id);
        forgot = true;
      }
    }
    if (forgot) {
      setOutcomes((current) => {
        if (current.network !== network) return current;
        const byId: Record<string, ReadOutcome> = {};
        for (const [id, outcome] of Object.entries(current.byId)) {
          if (listedIds.has(id)) byId[id] = outcome;
        }
        return { network, byId };
      });
    }
    const ids = lifecycleIdsToRead(
      listed.current.filter((circle) => listedIds.has(circle.id)),
      known,
    );
    if (ids.length === 0) return;
    // Cancels the read and its retry on unmount and whenever the list
    // changes; a circle whose answer did not land is read with the next list.
    return readLifecyclesWithOneRetry(ids, getReadingSuiClient(network), (readIds, readings) => {
      for (const id of readIds) known.set(id, readings[id] ?? null);
      setCircles((current) => applyLifecycleReadings(current, readings));
      // Always a new object, even when no outcome changed: a re-read that
      // confirms what the list already shows changes neither the list nor
      // the outcomes, yet the returned states depend on the readings above
      // (a circle 'loading' while due goes back to 'read').
      if (readIds.length === 0) return;
      setOutcomes((current) => {
        const byId: Record<string, ReadOutcome> = { ...(current.network === network ? current.byId : {}) };
        for (const id of readIds) byId[id] = readings[id] ? 'read' : 'unknown';
        return { network, byId };
      });
    });
    // listedKey: read again when the list's lifecycle values change.
  }, [idsKey, listedKey, network, setCircles]);

  return useMemo(() => {
    const sameNetwork = outcomes.network === network && lastReadings.current.network === network;
    return listedLifecycleStates(
      circles,
      sameNetwork ? outcomes.byId : {},
      sameNetwork ? lastReadings.current.byId : new Map<string, CircleLifecycleReading | null>(),
    );
  }, [circles, network, outcomes]);
}
