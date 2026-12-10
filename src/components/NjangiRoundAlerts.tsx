import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Coins, Hourglass, UserPlus } from 'lucide-react';
import { useTranslation } from '@/hooks/useTranslation';
import {
  findCurrentCycleEscrow,
  potBaseUnits,
  readCircleIsActive,
  readCircleRotationPointer,
  readCycleEscrowState,
  listContributors,
} from '@/lib/cycle-escrow-discovery';
import { getNetworkConfig } from '@/services/network-config';
import { getPooledSuiClient } from '@/services/sui-rpc-failover';
import type { NetworkType } from '@/services/whatsapp-registry-service';
import { readChainClockMs } from '@/lib/chain-clock';
import { claimWindowClosed } from '@/lib/cycle-escrow-collect';
import { formatEscrowAmount, resolveEscrowCoin } from '@/lib/escrow-coin';
import { adminNextRoundAlert } from '@/lib/round-alerts';
import {
  joinRequestPromptText,
  type CircleJoinRequestPrompt,
} from '@/lib/pending-join-requests';
import type { CircleMemberDepositPrompt } from '@/lib/member-deposit-prompt';
import { COLLECT_ANCHOR, circleIdSetKey } from '@/lib/circle-primary-action';
import { roundAlertsHeadingKey } from '@/lib/round-alerts-heading';
import { roundScanCircles, roundScanKey, type RoundScanCircle } from '@/lib/round-scan-key';
import { ROUND_SCAN_CONCURRENCY, mergeRoundFindings } from '@/lib/round-scan-progress';

export interface CircleForAlerts {
  id: string;
  name: string;
  admin: string;
}

interface NjangiRoundAlertsProps {
  circles: CircleForAlerts[];
  userAddress: string | null;
  network: NetworkType;
  /**
   * The organizer's "N people asked to join: review" prompts, one per circle
   * whose pending join-request queue was read and holds requests. A queue
   * that could not be read has no entry here: it is never shown as zero.
   */
  joinRequestPrompts?: CircleJoinRequestPrompt[];
  /**
   * The member's "Pay your <amount> security deposit" prompts, one per
   * circle whose deposit was read as unpaid and whose pinned deposit amount
   * and coin were read. A deposit state or an amount that could not be read
   * has no entry here: it is never shown as unpaid or as zero.
   */
  depositPrompts?: CircleMemberDepositPrompt[];
  /**
   * The circles where it is this member's turn to collect: the pot is full,
   * they are its recipient, and the payout can still be collected. Called
   * after each scan, and only when that set changes, so the page can turn
   * the circle's "Contribute" button into "Collect". A circle whose scan
   * failed is never in it.
   */
  onYourTurnChange?: (circleIds: string[]) => void;
  /**
   * Bumped by the page each time it reads the circle list again (a refresh,
   * a retry). The scan runs again then, even when the circles are the same
   * ones, so a pot that filled since the last scan shows up. It must change
   * once per read, never per render.
   */
  refreshToken?: number;
}

// A scan's findings carry no circle name: names are display-only and are
// looked up when the strip draws, so a name change never restarts a scan.
interface MemberAlert {
  kind: 'share-due' | 'your-turn';
  circleId: string;
  amount: string;
}

interface AdminOpenRoundAlert {
  kind: 'admin-open-round';
  circleId: string;
  /** The round to open, circle-wide (round-number.ts); null if unnumbered. */
  roundNo: number | null;
}

type ActionableAlert = MemberAlert | AdminOpenRoundAlert;

/**
 * Dashboard card that scans every circle the user belongs to and surfaces
 * njangi-friendly action prompts ("You have a share to pay", "It's your
 * turn to collect"). Entirely read-only — clicking a card deep links to
 * the circle's contribute page where the CycleEscrowPanel handles the
 * actual signing flow.
 */
export function NjangiRoundAlerts({ circles, userAddress, network, joinRequestPrompts = [], depositPrompts = [], onYourTurnChange, refreshToken = 0 }: NjangiRoundAlertsProps) {
  const { t } = useTranslation();
  const [alerts, setAlerts] = useState<ActionableAlert[]>([]);
  const [loading, setLoading] = useState(false);
  // Circles whose scan failed. Their alerts are UNKNOWN, not absent — a
  // swallowed scan used to silently drop "you have a share to pay" and
  // "it's your turn to collect", so the member saw nothing due.
  const [unreadable, setUnreadable] = useState(0);

  // Tell the page whose turn it is only when that changes: the page keeps
  // it in state, and a report on every scan would re-render it each time.
  const onYourTurnChangeRef = useRef(onYourTurnChange);
  onYourTurnChangeRef.current = onYourTurnChange;
  const reportedYourTurn = useRef<string | null>(null);
  const reportYourTurn = useCallback((circleIds: string[]) => {
    const key = circleIdSetKey(circleIds);
    if (reportedYourTurn.current === key) return;
    reportedYourTurn.current = key;
    onYourTurnChangeRef.current?.(key ? key.split(',') : []);
  }, []);

  // The scan hangs on what it reads (each circle's id and admin) and on the
  // page's refreshToken, not on the `circles` array: the dashboard builds a
  // new one on every render, and each new array restarted the scan and threw
  // away the one in flight (round-scan-key.ts). A refresh of the same
  // circles still scans again, through refreshToken.
  const scanKey = roundScanKey(circles);
  const scanCircles = useMemo(() => roundScanCircles(scanKey), [scanKey]);

  useEffect(() => {
    if (!userAddress || scanCircles.length === 0) {
      setAlerts([]);
      reportYourTurn([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    (async () => {
      const client = getPooledSuiClient({
        network,
        rpcUrl: getNetworkConfig(network).rpcUrl,
      });
      type CircleCheck = { alerts: ActionableAlert[]; unchecked: boolean };
      const NOTHING: CircleCheck = { alerts: [], unchecked: false };
      // A failed read: the circle's steps are unknown, not "nothing due".
      const UNCHECKED: CircleCheck = { alerts: [], unchecked: true };
      const found = (alert: ActionableAlert): CircleCheck => ({ alerts: [alert], unchecked: false });

      const checkCircle = async (circle: RoundScanCircle): Promise<CircleCheck> => {
        try {
          // A circle that is not active cannot have a live round, so nothing
          // is due there — skip the escrow discovery entirely. Its event tier
          // is served by one rate-limited RPC, and an old never-activated
          // circle was tripping it on every load, which surfaced as "we
          // couldn't check 1 of your circles". Only an explicit `false`
          // skips; an unreadable flag (null) falls through so a failed read
          // is still reported as unknown rather than as "nothing due".
          const active = await readCircleIsActive(circle.id, network, client);
          if (active === false) return NOTHING;
          const escrow = await findCurrentCycleEscrow(network, circle.id);
          if (!escrow) return NOTHING;
          const state = await readCycleEscrowState(escrow.escrowId, network, client);
          if (!state) return NOTHING;
          // A collected round owes nothing. Its admin's step comes now, and
          // only if the collect moved the rotation on (round-alerts.ts).
          if (state.claimed) {
            if (circle.admin.toLowerCase() === userAddress.toLowerCase()) {
              const next = adminNextRoundAlert({
                escrow: state,
                pointer: await readCircleRotationPointer(circle.id, network, client),
              });
              if (next.kind === 'unreadable') return UNCHECKED;
              if (next.kind === 'open-next-round') {
                return found({
                  kind: 'admin-open-round',
                  circleId: circle.id,
                  roundNo: next.roundNo,
                });
              }
            }
            return NOTHING;
          }
          // Refunded: nothing is due until the admin opens the round again,
          // and paying into this escrow aborts. Both refund paths end here:
          // an expired claim, and a stalled round a member cancelled
          // (cancel_unfinalized_escrow* sets the same flag). A stalled round
          // nobody has cancelled yet is still open, so its share-due alert
          // below stands: paying in still works until someone cancels.
          if (state.refunded) return NOTHING;

          // Past its claim window a round is no longer ready to collect: its
          // pot can only go back to the contributors, which the round panel
          // offers. Whether the window closed is a chain-clock question, and
          // an unreadable clock leaves the circle unchecked, not "ready".
          const windowClosed = claimWindowClosed(
            state,
            state.finalized ? await readChainClockMs(client) : null,
          );
          if (windowClosed === true) return NOTHING;
          if (windowClosed === null) return UNCHECKED;

          // In the round's own coin, from its escrow snapshot. A default of
          // "SUI, 9 decimals" showed a 0.30 USDC share as "0.0003 SUI".
          // A coin that could not be read leaves the circle unchecked.
          const coin = resolveEscrowCoin(state, escrow, network);
          if (!coin || coin.kind === 'unknown') return UNCHECKED;
          const unsupported = t('coin.unsupported');
          const friendly = formatEscrowAmount(state.contributionAmount, coin, unsupported);
          const isRecipient =
            state.recipient.toLowerCase() === userAddress.toLowerCase();
          const fullyFunded =
            state.contributorsSoFar >= state.requiredContributors &&
            state.requiredContributors > 0;

          if (fullyFunded && isRecipient) {
            return found({
              kind: 'your-turn',
              circleId: circle.id,
              // The pot, not one share: it is what this member will collect.
              amount: formatEscrowAmount(potBaseUnits(state), coin, unsupported),
            });
          }

          // A full pot has every share it needs; until its recipient
          // collects, nobody else has a step (the admin's comes after).
          if (fullyFunded) return NOTHING;

          // Has the user already paid for this round?
          const contributors = await listContributors(escrow.escrowId, network);
          const alreadyPaid = contributors.some(
            (c) => c.toLowerCase() === userAddress.toLowerCase(),
          );
          if (!alreadyPaid && !isRecipient) {
            return found({
              kind: 'share-due',
              circleId: circle.id,
              amount: friendly,
            });
          }
          return NOTHING;
        } catch (err) {
          console.warn('[NjangiRoundAlerts] circle scan failed', circle.id, err);
          return UNCHECKED;
        }
      };

      // A few circles at a time, each shown as it answers (round-scan-progress.ts).
      const circleIds = scanCircles.map((circle) => circle.id);
      const checked = new Map<string, ActionableAlert[]>();
      let failed = 0;
      const running = new Set<Promise<void>>();
      for (const circle of scanCircles) {
        // A newer scan has replaced this one: stop reading instead of
        // finishing a scan whose result would be thrown away.
        if (cancelled) return;
        const check: Promise<void> = checkCircle(circle).then((outcome) => {
          running.delete(check);
          if (cancelled) return;
          if (outcome.unchecked) failed += 1;
          checked.set(circle.id, outcome.alerts);
          setAlerts((previous) => mergeRoundFindings(circleIds, previous, checked));
        });
        running.add(check);
        if (running.size >= ROUND_SCAN_CONCURRENCY) await Promise.race(running);
      }
      await Promise.all(running);
      if (!cancelled) {
        const collected = circleIds.flatMap((circleId) => checked.get(circleId) ?? []);
        setAlerts(collected);
        setUnreadable(failed);
        setLoading(false);
        reportYourTurn(collected.filter((a) => a.kind === 'your-turn').map((a) => a.circleId));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [scanCircles, refreshToken, userAddress, network, t, reportYourTurn]);

  // Names as the page shows them now. A finding for a circle the page no
  // longer lists is dropped until the next scan settles.
  const circleNames = new Map(circles.map((c) => [c.id, c.name]));
  const circleNameOf = (circleId: string) => circleNames.get(circleId) ?? '';
  const shown = alerts.filter((a) => circleNames.has(a.circleId));
  const grouped = {
    yourTurn: shown.filter((a): a is MemberAlert => a.kind === 'your-turn'),
    shareDue: shown.filter((a): a is MemberAlert => a.kind === 'share-due'),
    adminOpen: shown.filter((a): a is AdminOpenRoundAlert => a.kind === 'admin-open-round'),
  };

  if (!userAddress || circles.length === 0) return null;
  // Only claim "nothing due" when every circle was actually readable.
  // An organizer with people asking to join, or a member with a deposit to
  // pay, still has a step to take.
  if (
    !loading &&
    shown.length === 0 &&
    unreadable === 0 &&
    joinRequestPrompts.length === 0 &&
    depositPrompts.length === 0
  ) {
    return null;
  }

  return (
    <section className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4 sm:p-5">
      <h2 className="text-sm font-semibold uppercase tracking-[0.18em] text-emerald-800">
        {t(
          roundAlertsHeadingKey({
            roundAlerts: shown.length,
            unreadableRounds: unreadable,
            depositPrompts: depositPrompts.length,
            joinRequestPrompts: joinRequestPrompts.length,
          }),
        )}
      </h2>
      <div className="mt-3 grid gap-3">
        {unreadable > 0 ? (
          // Say we could not check, rather than leaving the member to read
          // an empty panel as "nothing is due".
          <p className="rounded-xl border border-amber-200 bg-white p-3 text-sm text-amber-900">
            {t('alerts.unreadable', { count: unreadable })}
          </p>
        ) : null}

        {grouped.yourTurn.map((a) => (
          <Link
            key={`turn-${a.circleId}`}
            href={`/circle/${a.circleId}/contribute#${COLLECT_ANCHOR}`}
            className="flex items-center justify-between gap-3 rounded-xl border border-emerald-300 bg-white p-3 shadow-sm transition hover:border-emerald-400"
          >
            <div className="flex items-start gap-3">
              <Coins className="mt-0.5 h-5 w-5 text-emerald-700" />
              <div>
                <p className="text-sm font-semibold text-emerald-900">
                  {t('alerts.yourTurn.title')}
                </p>
                <p className="mt-1 text-sm text-slate-700">
                  {t('alerts.yourTurn.body', { circle: circleNameOf(a.circleId), amount: a.amount })}
                </p>
              </div>
            </div>
            <ArrowRight className="h-4 w-4 text-emerald-700" />
          </Link>
        ))}

        {grouped.shareDue.map((a) => (
          <Link
            key={`due-${a.circleId}`}
            href={`/circle/${a.circleId}/contribute`}
            className="flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-white p-3 shadow-sm transition hover:border-amber-300"
          >
            <div className="flex items-start gap-3">
              <Hourglass className="mt-0.5 h-5 w-5 text-amber-600" />
              <div>
                <p className="text-sm font-semibold text-amber-900">
                  {t('alerts.yourShareDue.title')}
                </p>
                <p className="mt-1 text-sm text-slate-700">
                  {t('alerts.yourShareDue.body', { circle: circleNameOf(a.circleId), amount: a.amount })}
                </p>
              </div>
            </div>
            <ArrowRight className="h-4 w-4 text-amber-700" />
          </Link>
        ))}

        {depositPrompts.map((p) => (
          <Link
            key={`deposit-${p.circleId}`}
            href={p.href}
            className="flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-white p-3 shadow-sm transition hover:border-amber-300"
          >
            <div className="flex items-start gap-3">
              <Hourglass className="mt-0.5 h-5 w-5 text-amber-600" />
              <div>
                <p className="text-sm font-semibold text-amber-900">{p.label}</p>
                <p className="mt-1 text-sm text-slate-700">{p.circleName}</p>
              </div>
            </div>
            <ArrowRight className="h-4 w-4 text-amber-700" />
          </Link>
        ))}

        {grouped.adminOpen.map((a) => (
          <Link
            key={`admin-${a.circleId}`}
            href={`/circle/${a.circleId}/manage`}
            className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3 shadow-sm transition hover:border-slate-300"
          >
            <div className="flex items-start gap-3">
              <Coins className="mt-0.5 h-5 w-5 text-slate-700" />
              <div>
                <p className="text-sm font-semibold text-slate-900">
                  {t('alerts.adminOpenRound.title')}
                </p>
                <p className="mt-1 text-sm text-slate-700">
                  {a.roundNo !== null
                    ? t('alerts.adminOpenRound.body', { circle: circleNameOf(a.circleId), round: a.roundNo })
                    : t('alerts.adminOpenRound.bodyNextRound', { circle: circleNameOf(a.circleId) })}
                </p>
              </div>
            </div>
            <ArrowRight className="h-4 w-4 text-slate-700" />
          </Link>
        ))}

        {joinRequestPrompts.map((p) => (
          <Link
            key={`join-${p.circleId}`}
            href={p.href}
            className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3 shadow-sm transition hover:border-slate-300"
          >
            <div className="flex items-start gap-3">
              <UserPlus className="mt-0.5 h-5 w-5 text-slate-700" />
              <div>
                <p className="text-sm font-semibold text-slate-900">
                  {joinRequestPromptText(p.count)}
                </p>
                <p className="mt-1 text-sm text-slate-700">{p.circleName}</p>
              </div>
            </div>
            <ArrowRight className="h-4 w-4 text-slate-700" />
          </Link>
        ))}
      </div>
    </section>
  );
}

export default NjangiRoundAlerts;
