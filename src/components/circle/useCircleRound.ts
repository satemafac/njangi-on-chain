// useCircleRound — the circle's current round, read for display only.
//
// The same three reads the round panel makes (CycleEscrowPanel.refresh): the
// circle's current escrow, that escrow's state, and who has paid into it;
// plus the chain clock, which alone may say a collect window has closed.
// Nothing here signs or decides who may pay: the page hands these facts to
// resolveEscrowStage and resolveRoundMemberStatus, as the panel does.
//
// A read that fails is `unknown`, never "no round" and never a round.

import { useCallback, useEffect, useState } from 'react';
import { getReadingSuiClient } from '@/lib/reading-sui-client';
import { readChainClockMs } from '@/lib/chain-clock';
import {
  findCurrentCycleEscrow,
  listContributors,
  readCycleEscrowState,
  type CycleEscrowLiveState,
  type CycleEscrowSummary,
} from '@/lib/cycle-escrow-discovery';
import { lookupMemberNames } from '@/lib/member-name-lookup';
import type { NetworkType } from '@/services/whatsapp-registry-service';

export type CircleRoundRead =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'unknown' }
  | { status: 'none' }
  | {
      status: 'round';
      summary: CycleEscrowSummary;
      state: CycleEscrowLiveState;
      contributors: string[];
      /** Null when the chain clock was not read: it then closes no window. */
      chainNowMs: number | null;
    };

export function useCircleRound(
  circleId: string | null,
  network: NetworkType,
  /** Change it to read again (the page passes the circle it re-read). */
  refreshKey?: unknown,
): { round: CircleRoundRead; names: Record<string, string>; reload: () => void } {
  const [round, setRound] = useState<CircleRoundRead>({ status: 'idle' });
  const [names, setNames] = useState<Record<string, string>>({});
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!circleId) {
      setRound({ status: 'idle' });
      return;
    }
    let cancelled = false;
    setRound((previous) => (previous.status === 'round' ? previous : { status: 'loading' }));
    (async () => {
      try {
        const client = getReadingSuiClient(network);
        const summary = await findCurrentCycleEscrow(network, circleId, { client });
        if (!summary) {
          if (!cancelled) setRound({ status: 'none' });
          return;
        }
        const state = await readCycleEscrowState(summary.escrowId, network, client);
        if (!state) {
          if (!cancelled) setRound({ status: 'unknown' });
          return;
        }
        const contributors = await listContributors(summary.escrowId, network, client);
        let chainNowMs: number | null = null;
        if (state.finalized && !state.claimed && !state.refunded) {
          try {
            chainNowMs = await readChainClockMs(client);
          } catch {
            chainNowMs = null;
          }
        }
        if (cancelled) return;
        setRound({ status: 'round', summary, state, contributors, chainNowMs });
        // Names are a courtesy: a failed lookup leaves short accounts.
        const found = await lookupMemberNames(circleId, state.members);
        if (!cancelled) setNames(found);
      } catch (error) {
        console.warn('[useCircleRound] could not read the current round', error);
        if (!cancelled) setRound({ status: 'unknown' });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [circleId, network, refreshKey, attempt]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  return { round, names, reload };
}
