import React, { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { AlertTriangle, ArrowRight, CheckCircle2, Coins, Hourglass, UserPlus, Vote, type LucideIcon } from 'lucide-react';
import { ButtonLink } from '@/components/njangi';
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
import type { StopVotePrompt } from '@/lib/dashboard-stop-vote';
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
   * "A vote to stop <circle> is open" and "The vote to stop <circle> passed",
   * one per circle whose vote the page read (dashboard-stop-vote.ts). A vote
   * that could not be read has no entry here and is never shown as "no vote":
   * the page lists that circle in unreadablePromptCircleIds. They rank under
   * money due and above the organizer's steps, so the stage never says "You
   * are up to date in every circle" while one is open.
   */
  stopVotePrompts?: StopVotePrompt[];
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
  /**
   * The circles with a round step for this member, by kind, as the scan last
   * read them, so the page can put the same step on that circle's row. Called
   * like onYourTurnChange: after a scan, and only when the set changes.
   */
  onRoundStepsChange?: (steps: RoundStep[]) => void;
  /**
   * What the page already knows about what happens next, shown under
   * "Nothing is due today". Only ever shown when every circle was read.
   */
  nothingDueNote?: ReactNode;
  /**
   * True while the page's own reads behind depositPrompts are still out:
   * until they are back, "Nothing is due today" would be a guess.
   */
  promptsPending?: boolean;
  /**
   * Circles whose security deposit the page could not read. They count with
   * the circles whose round could not be read: unknown, never "nothing due".
   */
  unreadablePromptCircleIds?: string[];
}

export interface RoundStep {
  circleId: string;
  kind: 'share-due' | 'your-turn' | 'admin-open-round';
}

/** One line of the stage: what is due, where it is done, what the button says. */
interface StageStep {
  key: string;
  href: string;
  title: string;
  body: string;
  action: string;
  Icon: LucideIcon;
}

/** Steps listed under the first one before "Show more". */
const REST_SHOWN = 3;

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
 * The dashboard stage's "what do I do next": scans every circle the user
 * belongs to and says the most urgent step as one sentence with one gold
 * button ("You have a share to pay", "It's your turn to collect"), the
 * other steps as a short list under it, or "Nothing is due today" when every
 * circle was read and none has a step. Entirely read-only: each step links
 * to the circle's contribute or manage page, where the signing flow lives.
 * It is drawn on the black stage.
 */
export function NjangiRoundAlerts({ circles, userAddress, network, joinRequestPrompts = [], depositPrompts = [], stopVotePrompts = [], onRoundStepsChange, nothingDueNote, promptsPending = false, unreadablePromptCircleIds = [], onYourTurnChange, refreshToken = 0 }: NjangiRoundAlertsProps) {
  const { t } = useTranslation();
  const [alerts, setAlerts] = useState<ActionableAlert[]>([]);
  const [loading, setLoading] = useState(false);
  // Circles whose scan failed. Their alerts are UNKNOWN, not absent — a
  // swallowed scan used to silently drop "you have a share to pay" and
  // "it's your turn to collect", so the member saw nothing due.
  const [unreadable, setUnreadable] = useState(0);
  // Which circles those were, so one that the page could not read either
  // is counted once.
  const [unreadableIds, setUnreadableIds] = useState<string[]>([]);
  // False until a scan of these circles has finished: before that, an empty
  // list of findings says nothing about what is due.
  const [scanned, setScanned] = useState(false);
  const [showAllSteps, setShowAllSteps] = useState(false);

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

  // The same for every round step, so a circle's row can carry its button.
  const onRoundStepsChangeRef = useRef(onRoundStepsChange);
  onRoundStepsChangeRef.current = onRoundStepsChange;
  const reportedSteps = useRef<string | null>(null);
  const reportRoundSteps = useCallback((found: ActionableAlert[]) => {
    const steps: RoundStep[] = found
      .map((a) => ({ circleId: a.circleId, kind: a.kind }))
      .sort((a, b) => (a.circleId < b.circleId ? -1 : a.circleId > b.circleId ? 1 : 0));
    const key = steps.map((step) => `${step.circleId}:${step.kind}`).join(',');
    if (reportedSteps.current === key) return;
    reportedSteps.current = key;
    onRoundStepsChangeRef.current?.(steps);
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
      const uncheckedIds = new Set<string>();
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
          if (outcome.unchecked) uncheckedIds.add(circle.id);
        });
        running.add(check);
        if (running.size >= ROUND_SCAN_CONCURRENCY) await Promise.race(running);
      }
      await Promise.all(running);
      if (!cancelled) {
        const collected = circleIds.flatMap((circleId) => checked.get(circleId) ?? []);
        setAlerts(collected);
        setUnreadableIds(Array.from(uncheckedIds));
        setUnreadable(failed);
        setLoading(false);
        setScanned(true);
        reportYourTurn(collected.filter((a) => a.kind === 'your-turn').map((a) => a.circleId));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [scanCircles, refreshToken, userAddress, network, t, reportYourTurn]);

  // Round steps go to the page once a scan has settled (never the partial
  // findings of one still running), and as none when there is nothing to scan.
  const nothingToScan = !userAddress || scanCircles.length === 0;
  useEffect(() => {
    if (nothingToScan) reportRoundSteps([]);
    else if (!loading && scanned) reportRoundSteps(alerts);
  }, [nothingToScan, loading, scanned, alerts, reportRoundSteps]);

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
  // Every step that is due, most urgent first: money waiting for this
  // member, then money this member owes, then the organizer's steps. The
  // first one takes the stage; the rest are listed under it.
  const steps: StageStep[] = [
    ...grouped.yourTurn.map((a) => ({
      key: `turn-${a.circleId}`,
      href: `/circle/${a.circleId}/contribute#${COLLECT_ANCHOR}`,
      title: t('alerts.yourTurn.title'),
      body: t('alerts.yourTurn.body', { circle: circleNameOf(a.circleId), amount: a.amount }),
      action: 'Collect payout',
      Icon: Coins,
    })),
    ...grouped.shareDue.map((a) => ({
      key: `due-${a.circleId}`,
      href: `/circle/${a.circleId}/contribute`,
      title: t('alerts.yourShareDue.title'),
      body: t('alerts.yourShareDue.body', { circle: circleNameOf(a.circleId), amount: a.amount }),
      action: 'Pay my share',
      Icon: Hourglass,
    })),
    ...depositPrompts.map((p) => ({
      key: `deposit-${p.circleId}`,
      href: p.href,
      title: p.label,
      body: `In ${p.circleName}`,
      action: 'Pay security deposit',
      Icon: Hourglass,
    })),
    ...stopVotePrompts.map((p) => ({
      key: `stop-vote-${p.circleId}`,
      href: p.href,
      title: p.title,
      body: p.body,
      action: p.action,
      Icon: Vote,
    })),
    ...grouped.adminOpen.map((a) => ({
      key: `admin-${a.circleId}`,
      href: `/circle/${a.circleId}/manage`,
      title: t('alerts.adminOpenRound.title'),
      body:
        a.roundNo !== null
          ? t('alerts.adminOpenRound.body', { circle: circleNameOf(a.circleId), round: a.roundNo })
          : t('alerts.adminOpenRound.bodyNextRound', { circle: circleNameOf(a.circleId) }),
      action: 'Open the round',
      Icon: Coins,
    })),
    ...joinRequestPrompts.map((p) => ({
      key: `join-${p.circleId}`,
      href: p.href,
      title: joinRequestPromptText(p.count),
      body: `In ${p.circleName}`,
      action: 'Review requests',
      Icon: UserPlus,
    })),
  ];
  const [first, ...rest] = steps;
  const shownRest = showAllSteps ? rest : rest.slice(0, REST_SHOWN);
  // "Nothing is due" is a claim about every circle: only when the scan
  // finished and read them all.
  const checking = loading || !scanned || promptsPending;
  // Circles that could not be checked: the scan's, and the page's own.
  const scanUnreadable = unreadableIds.filter((id) => circleNames.has(id));
  const uncheckedCount = Math.max(
    unreadable,
    new Set([...scanUnreadable, ...unreadablePromptCircleIds.filter((id) => circleNames.has(id))]).size,
  );
  const nothingDue = steps.length === 0 && !checking && uncheckedCount === 0;

  return (
    <section aria-labelledby="round-alerts-heading" className="min-h-[9.5rem]">
      <h2 id="round-alerts-heading" className="sr-only">
        {t(
          roundAlertsHeadingKey({
            roundAlerts: shown.length,
            unreadableRounds: uncheckedCount,
            depositPrompts: depositPrompts.length,
            // A stop vote is a next step that is not about a round.
            joinRequestPrompts: joinRequestPrompts.length + stopVotePrompts.length,
          }),
        )}
      </h2>

      {first ? (
        <div>
          <p className="text-[1.375rem] font-semibold leading-snug text-mist [overflow-wrap:anywhere]">{first.title}</p>
          <p className="mt-1.5 max-w-prose text-[17px] leading-relaxed text-mist-2 [overflow-wrap:anywhere]">{first.body}</p>
          <div className="mt-5">
            <ButtonLink href={first.href} tone="gold" onNight className="w-full sm:w-auto sm:min-w-[14rem]">
              {first.action}
              <ArrowRight aria-hidden className="h-5 w-5 rtl:rotate-180" />
            </ButtonLink>
          </div>
        </div>
      ) : nothingDue ? (
        <div>
          <p className="flex items-center gap-2.5 text-[1.375rem] font-semibold leading-snug text-mist">
            <CheckCircle2 aria-hidden className="h-6 w-6 shrink-0 text-leaf-400" />
            Nothing is due today
          </p>
          <p className="mt-1.5 max-w-prose text-[17px] leading-relaxed text-mist-2">
            {nothingDueNote ?? 'You are up to date in every circle.'}
          </p>
        </div>
      ) : checking ? (
        <div role="status">
          <p className="text-[1.375rem] font-semibold leading-snug text-mist">Checking what is due…</p>
          <span aria-hidden className="mt-3 block h-5 w-4/5 max-w-md animate-pulse rounded-lg bg-white/10" />
          <span aria-hidden className="mt-2 block h-5 w-3/5 max-w-sm animate-pulse rounded-lg bg-white/10" />
        </div>
      ) : null}

      {uncheckedCount > 0 ? (
        // Say we could not check, rather than leaving the member to read
        // an empty stage as "nothing is due".
        <p
          className={`flex gap-2.5 text-base leading-relaxed text-mist ${first ? 'mt-5' : ''}`}
        >
          <AlertTriangle aria-hidden className="mt-1 h-[18px] w-[18px] shrink-0 text-gold" />
          <span>{t('alerts.unreadable', { count: uncheckedCount })}</span>
        </p>
      ) : null}

      {rest.length > 0 ? (
        <div className="mt-6 border-t border-white/10 pt-1">
          <ul className="divide-y divide-white/10">
            {shownRest.map((step) => (
              <li key={step.key}>
                <Link
                  href={step.href}
                  className="-mx-2 flex min-h-[56px] items-center gap-3 rounded-xl px-2 py-2.5 hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
                >
                  <step.Icon aria-hidden className="h-5 w-5 shrink-0 text-gold" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-base font-semibold leading-snug text-mist [overflow-wrap:anywhere]">{step.title}</span>
                    <span className="block text-[15px] leading-snug text-mist-2 [overflow-wrap:anywhere]">{step.body}</span>
                  </span>
                  <ArrowRight aria-hidden className="h-[18px] w-[18px] shrink-0 text-mist-2 rtl:rotate-180" />
                </Link>
              </li>
            ))}
          </ul>
          {rest.length > REST_SHOWN ? (
            <button
              type="button"
              onClick={() => setShowAllSteps((current) => !current)}
              aria-expanded={showAllSteps}
              className="mt-1 inline-flex min-h-[44px] items-center rounded-full text-[15px] font-semibold text-gold underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
            >
              {showAllSteps ? 'Show fewer' : `Show ${rest.length - REST_SHOWN} more`}
            </button>
          ) : null}
        </div>
      ) : null}

      {checking && steps.length > 0 ? (
        <p role="status" className="mt-4 text-[15px] text-mist-2">Still checking your other circles…</p>
      ) : null}
    </section>
  );
}

export default NjangiRoundAlerts;
