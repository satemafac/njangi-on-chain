// goals.tsx — The circle's smart-goals page: milestone timeline for
// every member, the admin's milestone creator (Premium-gated), proof
// submission for verification-gated milestones, and the permissionless
// "update progress" + "celebrate" actions on top of
// njangi_milestones.move. Viewing existing milestones is always free —
// members never lose visibility because the admin's plan lapsed.

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/router';
import NextLink from 'next/link';
import { toast } from 'react-hot-toast';
import { RefreshCw, Sparkles } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useMilestones } from '@/hooks/useMilestones';
import { useZkLoginSigner } from '@/hooks/useZkLoginSigner';
import type { TransactionBuilder } from '@/lib/zklogin-client-signer';
import MilestoneTimeline, {
  type MilestoneTimelineBusyAction,
} from '@/components/milestones/MilestoneTimeline';
import MilestoneCreator from '@/components/milestones/MilestoneCreator';
import GoalCelebration from '@/components/milestones/GoalCelebration';
import GoalPotProgress from '@/components/goals/GoalPotProgress';
import { Button, Notice, Screen, Section, Skeleton, StageHeader, buttonClass } from '@/components/njangi';
import BillingUpsellModal from '@/components/BillingUpsellModal';
import { isGoalPoolsEnabled, START_GOAL_HREF } from '@/config/feature-flags';
import {
  clearPendingMilestonePlan,
  explainMilestoneError,
  loadPendingMilestonePlan,
  type MilestoneDraft,
} from '@/components/milestones/milestone-plan';
import {
  findUncountedEscrows,
  isCircleMember,
  readCircleGoalContext,
  type CircleGoalContext,
  type UncountedEscrow,
} from '@/lib/milestone-discovery';
import {
  buildCompleteMilestoneTx,
  buildRecordCycleProgressTx,
  buildSubmitMilestoneProofTx,
  buildVerifyMilestoneTx,
} from '@/services/milestone-service';
import { resolveCircleSettlementCoin } from '@/lib/circle-settlement';
import { getCurrentNetwork, getNetworkConfig } from '@/services/network-config';
import { getPooledSuiClient } from '@/services/sui-rpc-failover';
import { priceService } from '@/services/price-service';
import type { NetworkType } from '@/services/whatsapp-registry-service';

export default function CircleGoalsPage() {
  const router = useRouter();
  const { id } = router.query;
  const circleId = typeof id === 'string' ? id : null;
  const { isAuthenticated, isLoading: authLoading, userAddress } = useAuth();
  const { isReady: signerReady, signAndExecute } = useZkLoginSigner();
  const network = getCurrentNetwork() as NetworkType;

  const [goalContext, setGoalContext] = useState<CircleGoalContext | null>(null);
  const [contextLoading, setContextLoading] = useState(true);
  const [memberProbe, setMemberProbe] = useState<boolean | null>(null);
  const [pendingEscrows, setPendingEscrows] = useState<UncountedEscrow[]>([]);
  const [busyAction, setBusyAction] = useState<MilestoneTimelineBusyAction>(null);
  const [upsellOpen, setUpsellOpen] = useState(false);
  const [suiPrice, setSuiPrice] = useState<number | null>(null);
  const [pendingSketch, setPendingSketch] = useState<MilestoneDraft[] | null>(null);

  const rpcClient = useMemo(
    () => getPooledSuiClient({ network, rpcUrl: getNetworkConfig(network).rpcUrl }),
    [network],
  );

  const {
    loading: milestonesLoading,
    initialLoaded: milestonesInitialLoaded,
    error: milestonesError,
    summary,
    state,
    progress,
    overallPercent,
    goalAchieved,
    smartGoalsEntitled,
    refresh,
  } = useMilestones({ circleId, network });

  // Require sign-in (same pattern as the circle detail page).
  useEffect(() => {
    if (authLoading) return;
    if (!isAuthenticated && circleId) {
      const returnUrl = encodeURIComponent(`/circle/${circleId}/goals`);
      router.replace(`/?returnUrl=${returnUrl}`);
    }
  }, [authLoading, isAuthenticated, router, circleId]);

  // Circle goal context (smart-goal config + rotation state + admin).
  useEffect(() => {
    if (!circleId) return;
    let cancelled = false;
    setContextLoading(true);
    readCircleGoalContext(circleId, network)
      .then((ctx) => {
        if (!cancelled) setGoalContext(ctx);
      })
      .finally(() => {
        if (!cancelled) setContextLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [circleId, network]);

  const isAdmin = Boolean(
    userAddress &&
      goalContext?.admin &&
      goalContext.admin.toLowerCase() === userAddress.toLowerCase(),
  );

  // Best-effort membership probe (gates the proof form; the contract
  // enforces membership on chain regardless).
  useEffect(() => {
    if (!goalContext?.membersTableId || !userAddress) return;
    let cancelled = false;
    isCircleMember(goalContext.membersTableId, userAddress, network, rpcClient).then(
      (result) => {
        if (!cancelled) setMemberProbe(result);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [goalContext?.membersTableId, userAddress, network, rpcClient]);

  // Opportunistic progress check: are there settled (claimed) rounds the
  // tracker hasn't counted yet? record_cycle_progress is permissionless,
  // so anyone on this page may click "Update progress". This enumerates
  // EVERY escrow the circle ever opened (paginated), not just the most
  // recent one — once the next cycle opens, an older claimed-but-
  // uncredited escrow would otherwise become undiscoverable and the
  // cumulative total would under-count forever.
  const checkPendingEscrow = useCallback(async () => {
    if (!circleId || !state?.creditedTableId) {
      setPendingEscrows([]);
      return;
    }
    try {
      const uncounted = await findUncountedEscrows(
        rpcClient,
        network,
        circleId,
        state.creditedTableId,
      );
      setPendingEscrows(uncounted);
    } catch (err) {
      // Keep whatever we last knew. Clearing to [] asserts "no uncounted
      // rounds" and hides the Update-progress action for genuinely
      // uncredited, money-bearing escrows.
      console.warn('[goals] pending escrow check failed; keeping last known list', err);
    }
  }, [circleId, state?.creditedTableId, network, rpcClient]);

  useEffect(() => {
    void checkPendingEscrow();
  }, [checkPendingEscrow]);

  // Creation-time sketch (saved by create-circle) pre-fills the creator
  // while the circle has no tracker yet.
  useEffect(() => {
    if (!isAdmin || !userAddress || summary) return;
    const saved = loadPendingMilestonePlan(userAddress);
    if (saved && saved.entries.length > 0) {
      setPendingSketch(saved.entries);
      const needsPrice = saved.entries.some(
        (entry) => entry.kind === 'monetary' && typeof entry.targetUsd === 'number',
      );
      if (needsPrice) {
        priceService
          .getSUIPrice()
          .then((price) => setSuiPrice(price ?? null))
          .catch(() => setSuiPrice(null));
      }
    }
  }, [isAdmin, userAddress, summary]);

  // Settlement coin: pin to the existing tracker's `T` when there is one
  // (record/complete calls must match it); otherwise derive it from the
  // circle's auto-swap mode for tracker creation.
  const settlement = useMemo(() => {
    if (state?.assetType) {
      const isSui = state.assetType.toLowerCase().endsWith('::sui::sui');
      return {
        coinType: state.assetType,
        coinSymbol: isSui ? 'SUI' : 'USDC',
        coinDecimals: isSui ? 9 : 6,
      };
    }
    return resolveCircleSettlementCoin(goalContext?.autoSwapEnabled ?? false);
  }, [state?.assetType, goalContext?.autoSwapEnabled]);

  const usdToDisplay = useCallback(
    (usd: number): number | null => {
      if (settlement.coinSymbol === 'USDC') return usd;
      if (suiPrice && suiPrice > 0) return usd / suiPrice;
      return null;
    },
    [settlement.coinSymbol, suiPrice],
  );

  const runAction = useCallback(
    async (
      action: NonNullable<MilestoneTimelineBusyAction>,
      build: TransactionBuilder,
      gasBudget: number,
      successMessage: string,
    ) => {
      if (!signerReady) {
        toast.error('Please sign in again so your session can sign transactions.');
        return;
      }
      setBusyAction(action);
      try {
        const result = await signAndExecute({ build, gasBudget });
        try {
          await rpcClient.waitForTransaction({
            digest: result.digest,
            options: { showEffects: false },
            timeout: 15_000,
          });
        } catch {
          /* indexing lag — the refresh below retries */
        }
        toast.success(successMessage);
        await refresh();
        await checkPendingEscrow();
      } catch (err) {
        toast.error(explainMilestoneError(err));
      } finally {
        setBusyAction(null);
      }
    },
    [signerReady, signAndExecute, rpcClient, refresh, checkPendingEscrow],
  );

  // Credit the OLDEST uncounted round first; runAction re-runs
  // checkPendingEscrow afterwards, so any remaining rounds surface one by
  // one until the tracker has counted them all.
  const nextPendingEscrow = pendingEscrows[0] ?? null;

  const onRecordProgress = useCallback(() => {
    if (!summary || !nextPendingEscrow) return;
    void runAction(
      { kind: 'record' },
      buildRecordCycleProgressTx({
        network,
        coinType: settlement.coinType,
        milestonesId: summary.milestonesId,
        escrowId: nextPendingEscrow.escrowId,
      }),
      60_000_000,
      nextPendingEscrow.roundNo !== null
        ? `Round ${nextPendingEscrow.roundNo} counted toward the goal.`
        : 'The round was counted toward the goal.',
    );
  }, [summary, nextPendingEscrow, runAction, network, settlement.coinType]);

  const onCompleteMilestone = useCallback(
    (index: number) => {
      if (!summary) return;
      const isFinal = state ? index === state.milestones.length - 1 : false;
      void runAction(
        { kind: 'complete', index },
        buildCompleteMilestoneTx({
          network,
          coinType: settlement.coinType,
          milestonesId: summary.milestonesId,
          milestoneIndex: index,
        }),
        60_000_000,
        isFinal
          ? 'Final milestone complete — the circle achieved its goal!'
          : 'Milestone complete — celebrate together!',
      );
    },
    [summary, state, runAction, network, settlement.coinType],
  );

  const onVerifyMilestone = useCallback(
    (index: number) => {
      if (!summary || !circleId) return;
      void runAction(
        { kind: 'verify', index },
        buildVerifyMilestoneTx({
          network,
          coinType: settlement.coinType,
          milestonesId: summary.milestonesId,
          circleId,
          milestoneIndex: index,
        }),
        60_000_000,
        'Milestone confirmed — anyone can now mark it complete.',
      );
    },
    [summary, circleId, runAction, network, settlement.coinType],
  );

  const onSubmitProof = useCallback(
    (index: number, proofText: string) => {
      if (!summary || !circleId || !proofText) return;
      void runAction(
        { kind: 'proof', index },
        buildSubmitMilestoneProofTx({
          network,
          coinType: settlement.coinType,
          milestonesId: summary.milestonesId,
          circleId,
          milestoneIndex: index,
          proof: proofText,
        }),
        60_000_000,
        'Proof submitted for the organizer to review.',
      );
    },
    [summary, circleId, runAction, network, settlement.coinType],
  );

  const onPublished = useCallback(() => {
    if (userAddress) clearPendingMilestonePlan(userAddress);
    setPendingSketch(null);
    void refresh();
  }, [userAddress, refresh]);

  if (authLoading || !circleId) {
    return (
      <Screen stage={<StageHeader title="Smart goals" />}>
        <p className="sr-only" role="status">Loading…</p>
        <div className="space-y-4">
          <Skeleton className="h-7 w-48" />
          <Skeleton className="h-5 w-full" />
          <Skeleton className="h-5 w-2/3" />
        </div>
      </Screen>
    );
  }

  // summary === null is indeterminate until the first exhaustive scan
  // settles or after a foreground load errored — only an exhaustive scan
  // may conclude "no tracker" (see milestone-discovery.ts). Gate the
  // creator CTA on a settled answer. Deliberately NOT `!milestonesLoading`:
  // once discovery has settled, an in-flight refresh must not unmount the
  // creator (and wipe the admin's typed draft). Background polls never
  // set `milestonesError`, so the settled answer survives flaky polls too.
  const discoverySettled = milestonesInitialLoaded && !milestonesError;
  const noTrackerYet = discoverySettled && summary === null;
  const hasGoal = goalContext?.hasGoal ?? null;
  const finalMilestone = state?.milestones[state.milestones.length - 1] ?? null;
  const refreshAll = () => {
    void refresh();
    void checkPendingEscrow();
  };
  const showRing = Boolean(state && state.milestones.length > 0 && !goalAchieved);

  return (
    <>
      <Screen
        stage={
          <>
            <StageHeader
              back={{ href: `/circle/${circleId}`, label: 'Back to circle' }}
              title={goalContext?.name ? `${goalContext.name} — Smart Goals` : 'Smart Goals'}
            >
              Milestones the whole circle reaches together. Progress is read
              straight from settled rounds on chain — nothing here moves
              funds.
            </StageHeader>
            {showRing && state ? (
              <div className="mt-6 flex justify-center">
                <GoalPotProgress
                  tone="night"
                  percent={overallPercent}
                  size={200}
                  goalKind={goalContext?.goalKind === 'date' ? 'date' : 'amount'}
                  primaryLabel={`Saved: ${(Number(BigInt(state.cumulativeContributed)) / 10 ** settlement.coinDecimals).toLocaleString(undefined, { maximumFractionDigits: 2 })} ${settlement.coinSymbol}`}
                  secondaryLabel={`${overallPercent}% of the way to the goal`}
                />
              </div>
            ) : null}
            <div className="mt-5">
              <Button
                tone="quiet"
                onNight
                size="sm"
                onClick={refreshAll}
                disabled={milestonesLoading}
                icon={<RefreshCw aria-hidden className={`h-4 w-4 ${milestonesLoading ? 'motion-safe:animate-spin' : ''}`} />}
              >
                Refresh
              </Button>
            </div>
          </>
        }
      >
        {/* Celebration on the achieved goal */}
        {state && goalAchieved ? (
          <div className="mb-8">
            <GoalCelebration
              circleName={goalContext?.name}
              milestoneCount={state.milestones.length}
              totalContributed={state.cumulativeContributed}
              coinSymbol={settlement.coinSymbol}
              coinDecimals={settlement.coinDecimals}
              achievedAtMs={finalMilestone?.completedAtMs}
            />
          </div>
        ) : null}

        {/* Loading / error states. The loading block only appears until
            the FIRST discovery settles — later refreshes (manual or the
            30s poll) keep the real content mounted so the organizer's
            in-progress milestone draft is never unmounted and wiped. */}
        {contextLoading || !milestonesInitialLoaded ? (
          <div className="space-y-4">
            <p className="text-base text-soot-2" role="status">Loading the circle&rsquo;s goal…</p>
            <Skeleton className="h-5 w-full" />
            <Skeleton className="h-5 w-5/6" />
            <Skeleton className="h-5 w-2/3" />
          </div>
        ) : milestonesError && !state ? (
          <Notice
            tone="attention"
            role="alert"
            action={
              <Button tone="quiet" size="sm" onClick={refreshAll} disabled={milestonesLoading}>
                Refresh
              </Button>
            }
          >
            <p>
              We couldn&rsquo;t load the goal tracker right now. Please try a
              refresh.
            </p>
          </Notice>
        ) : hasGoal === false ? (
          /* Empty state: not a smart-goal circle */
          <Section title={<>This circle doesn&rsquo;t have a smart goal</>}>
            <p className="max-w-prose text-base leading-relaxed text-soot-2">
              Smart goals give a circle shared milestones to celebrate —
              savings totals reached together or dates the circle keeps
              going until. Progress comes from settled rounds on chain, so
              it can&rsquo;t be faked, and reaching the final milestone is a
              moment for the whole circle.
            </p>
            <p className="mt-3 max-w-prose text-base leading-relaxed text-soot-2">
              A smart goal is chosen when a circle is created and this one
              runs as a classic rotation.
              {isAdmin
                ? isGoalPoolsEnabled()
                  ? ' As the organizer you can start a shared goal any time, or review this circle’s settings.'
                  : ' As the organizer you can review this circle’s settings.'
                : ''}
            </p>
            {isAdmin ? (
              <div className="mt-5 flex flex-col gap-3 sm:flex-row">
                <NextLink href={`/circle/${circleId}/manage`} className={buttonClass({ tone: 'quiet' })}>
                  Circle settings
                </NextLink>
                {/* The create page only offers the goal door while
                    NEXT_PUBLIC_GOAL_POOLS_ENABLED is on; without it this
                    link would land on a form with no such choice. */}
                {isGoalPoolsEnabled() ? (
                  <NextLink
                    href={START_GOAL_HREF}
                    className={buttonClass({ tone: 'ink' })}
                  >
                    Start a shared goal
                  </NextLink>
                ) : null}
              </div>
            ) : (
              <div className="mt-5">
                <NextLink href={`/circle/${circleId}`} className={buttonClass({ tone: 'quiet' })}>
                  Back to circle
                </NextLink>
              </div>
            )}
          </Section>
        ) : (
          <>
            {/* Timeline (always free to view) */}
            {state && state.milestones.length > 0 ? (
              <Section title={<>The road we&rsquo;re walking together</>}>
                <MilestoneTimeline
                  state={state}
                  progress={progress}
                  coinSymbol={settlement.coinSymbol}
                  coinDecimals={settlement.coinDecimals}
                  isAdmin={isAdmin}
                  isMember={isAdmin ? true : memberProbe}
                  signerReady={signerReady}
                  busyAction={busyAction}
                  canRecordProgress={Boolean(nextPendingEscrow)}
                  uncountedRoundNo={nextPendingEscrow?.roundNo ?? null}
                  uncountedTotal={pendingEscrows.length}
                  onRecordProgress={onRecordProgress}
                  onCompleteMilestone={onCompleteMilestone}
                  onVerifyMilestone={onVerifyMilestone}
                  onSubmitProof={onSubmitProof}
                />
              </Section>
            ) : null}

            {/* Admin creator: shown when there is provably no tracker
                yet (exhaustive scan settled) or the tracker is still
                open for additions. Hidden while discovery is
                indeterminate so a flaky RPC can never invite a
                duplicate tracker. */}
            {isAdmin &&
            !goalContext?.rotationStarted &&
            !state?.locked &&
            (noTrackerYet || state) ? (
              <Section
                title={
                  state && state.milestones.length > 0
                    ? 'Add more milestones'
                    : 'Define your circle’s milestones'
                }
              >
                {smartGoalsEntitled === false ? (
                  <p className="mb-4 inline-flex items-center gap-2 rounded-full bg-amber-50 px-3 py-1.5 text-[15px] font-semibold text-amber-900">
                    <Sparkles aria-hidden className="h-4 w-4" />
                    Defining smart goals is a Premium feature
                  </p>
                ) : null}
                <MilestoneCreator
                  circleId={circleId}
                  network={network}
                  coinType={settlement.coinType}
                  coinSymbol={settlement.coinSymbol}
                  coinDecimals={settlement.coinDecimals}
                  summary={summary}
                  state={state}
                  rotationStarted={goalContext?.rotationStarted ?? false}
                  entitled={smartGoalsEntitled}
                  onGateBlocked={() => setUpsellOpen(true)}
                  onPublished={onPublished}
                  initialSketch={pendingSketch}
                  usdToDisplay={usdToDisplay}
                />
              </Section>
            ) : null}

            {/* Admin note when the definition window has closed */}
            {isAdmin && noTrackerYet && goalContext?.rotationStarted ? (
              <Section title="The milestone window has closed">
                <p className="max-w-prose text-base leading-relaxed text-soot-2">
                  Milestones are defined before a circle&rsquo;s first payout
                  settles, and this circle&rsquo;s rotation is already under
                  way. The smart goal set at creation still stands — and
                  your next circle can define its milestones right after
                  it&rsquo;s created.
                </p>
              </Section>
            ) : null}

            {/* Member-facing waiting state: no tracker yet, or a
                tracker that exists but holds zero milestones — either
                way there is nothing to show a member but the promise. */}
            {!isAdmin &&
            (noTrackerYet || (state !== null && state.milestones.length === 0)) ? (
              <Section title="Milestones are coming">
                <p className="max-w-prose text-base leading-relaxed text-soot-2">
                  This is a smart-goal circle, but the organizer hasn&rsquo;t
                  published its milestones yet. Once they do, you&rsquo;ll see
                  the full road map here — and every settled round will
                  move the circle closer to the goal.
                </p>
              </Section>
            ) : null}
          </>
        )}
      </Screen>

      <BillingUpsellModal
        open={upsellOpen}
        onClose={() => setUpsellOpen(false)}
        feature="smartGoals"
      />
    </>
  );
}
