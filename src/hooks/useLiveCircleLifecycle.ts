// useLiveCircleLifecycle — the dashboard list's lifecycle fields, read again
// from the chain after the list is on screen.
//
// The list may come from the saved copy (see circle-list-status.ts), so a
// circle's Active/Inactive can be minutes old. This reads every listed
// circle's object in one batched read, in an effect (never before the first
// paint), and lays is_active / paused_after_cycle / current_cycle over the
// list. Nothing changes when the reading matches. Circles whose read failed
// are read once more a few seconds later (readLifecyclesWithOneRetry).
//
// It returns where each listed circle's read stands ('loading', 'read' or
// 'unknown'), so a circle whose read failed shows "Status unknown" instead of
// the saved value. It reads again whenever the listed ids or their lifecycle
// values change, so a list replaced by an older saved copy is corrected too;
// after its own update it reads once more and finds nothing to change.

import { useEffect, useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import type { NetworkType } from '@/services/whatsapp-registry-service';
import { getReadingSuiClient } from '@/lib/reading-sui-client';
import {
  applyLifecycleReadings,
  readLifecyclesWithOneRetry,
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

  useEffect(() => {
    const ids = idsKey ? idsKey.split(',') : [];
    if (ids.length === 0) return;
    // Cancels the read and its retry on unmount and whenever the list changes.
    return readLifecyclesWithOneRetry(ids, getReadingSuiClient(network), (readIds, readings) => {
      setCircles((current) => applyLifecycleReadings(current, readings));
      setOutcomes((current) => {
        const base = current.network === network ? current.byId : {};
        let changed = current.network !== network;
        const byId = { ...base };
        for (const id of readIds) {
          const outcome: ReadOutcome = readings[id] ? 'read' : 'unknown';
          if (byId[id] !== outcome) changed = true;
          byId[id] = outcome;
        }
        return changed ? { network, byId } : current;
      });
    });
    // listedKey: read again when the list's lifecycle values change.
  }, [idsKey, listedKey, network, setCircles]);

  return useMemo(() => {
    const out: Record<string, LiveLifecycleState> = {};
    for (const id of idsKey ? idsKey.split(',') : []) {
      out[id] = (outcomes.network === network ? outcomes.byId[id] : undefined) ?? 'loading';
    }
    return out;
  }, [idsKey, network, outcomes]);
}
