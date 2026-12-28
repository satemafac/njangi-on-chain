import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'react-hot-toast';
import { Transaction } from '@mysten/sui/transactions';
import { SuiClient } from '@mysten/sui/client';
import ConfirmationModal from '@/components/ConfirmationModal';
import { LoginButton } from '@/components/LoginButton';
import GoalPotProgress from '@/components/goals/GoalPotProgress';
import { copyToClipboard, manualCopyMessage } from '@/lib/copy-to-clipboard';
import { Button, Facts, Notice, Screen, Section, Skeleton, StageHeader, Status } from '@/components/njangi';
import { clearPostLoginDestination, rememberPostLoginDestination } from '@/lib/post-login-redirect';
import { useZkLoginSigner } from '@/hooks/useZkLoginSigner';
import { goalSponsorRequest } from '@/lib/goal-sponsorship';
import type { SponsorRequest } from '@/lib/sponsored-first-signer';
import { assertTransactionSucceeded } from '@/lib/tx-effects-status';
import { getPooledSuiClient } from '@/services/sui-rpc-failover';
import { getNetworkConfig } from '@/services/network-config';
import type { NetworkType } from '@/services/whatsapp-registry-service';
import {
  readGoalPoolState,
  readContributorAmount,
  type GoalPoolState,
} from '@/lib/goal-pool-discovery';
import { contributeToGoalRefusal, goalErrorMessage } from '@/lib/goal-limits';
import { tryReadLaunchLimits } from '@/lib/launch-limits';
import { getAssetRegistryId } from '@/lib/v11-circle-tx';
import {
  buildContributeToPoolTx,
  buildReleaseTx,
  buildCancelTx,
  buildCancelAfterDeadlineTx,
  buildClaimRefundTx,
} from '@/services/goal-pool-service';
import {
  findFreshestAttestation,
  requireComplianceConfigId,
} from '@/lib/compliance-gate';
import VerificationRequiredModal from '@/components/VerificationRequiredModal';
import {
  parseCoinAmount,
  resolveSupportedCoin,
  UNSUPPORTED_COIN_LABEL,
  type SupportedCoin,
} from '@/lib/supported-coins';

interface Props {
  poolId: string;
  network: NetworkType;
  userAddress: string | null;
}

// The pool's coin by exact type: SUI or the network's USDC. Every other coin
// used to read as "USDC, 6 decimals", so a chip-in was scaled by a guess.
// An unsupported coin shows no amounts and takes no new chip-ins; release,
// cancel and refund still work, since they move what is already there.
function fmt(base: string | bigint, decimals: number): string {
  const n = Number(BigInt(base)) / 10 ** decimals;
  return n.toLocaleString(undefined, { maximumFractionDigits: decimals >= 9 ? 4 : 2 });
}

function amountIn(coin: SupportedCoin | null, base: string | bigint): string {
  return coin ? `${fmt(base, coin.decimals)} ${coin.symbol}` : UNSUPPORTED_COIN_LABEL;
}

function short(addr: string): string {
  return addr.length > 12 ? `${addr.slice(0, 6)}…${addr.slice(-4)}` : addr;
}

export default function GoalPoolPanel({ poolId, network, userAddress }: Props) {
  const { isReady, signAndExecute } = useZkLoginSigner();
  const [state, setState] = useState<GoalPoolState | null>(null);
  const [loading, setLoading] = useState(true);
  // null = could not read (distinct from a verified '0').
  const [myContribution, setMyContribution] = useState<string | null>('0');
  const [amountInput, setAmountInput] = useState('');
  const [busy, setBusy] = useState(false);
  // Gated pool + no attestation on the caller's wallet: explain the
  // verification requirement instead of a dead-end error toast.
  const [showVerificationRequired, setShowVerificationRequired] = useState(false);
  const [confirmingCancel, setConfirmingCancel] = useState(false);

  const rpc = useMemo(
    () => getPooledSuiClient({ network, rpcUrl: getNetworkConfig(network).rpcUrl }),
    [network],
  );

  const refresh = useCallback(async () => {
    const s = await readGoalPoolState(poolId, network);
    setState(s);
    if (s?.contributionsTableId && userAddress) {
      setMyContribution(await readContributorAmount(s.contributionsTableId, userAddress, network));
    }
    setLoading(false);
  }, [poolId, network, userAddress]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const runWithSigner = useCallback(
    async (
      build: (txb: Transaction, client: SuiClient) => void | Promise<void>,
      gasBudget: number,
      successMsg: string,
      // Asked to pay the network fee first; any decline uses the member's own gas.
      sponsor?: SponsorRequest,
    ) => {
      if (!isReady) {
        toast.error('Sign in again to continue.');
        return;
      }
      setBusy(true);
      const tid = toast.loading('Submitting…');
      try {
        const result = await signAndExecute({ build, gasBudget }, { sponsor });
        // Landed is not succeeded: a refused transaction still has a digest.
        assertTransactionSucceeded(result);
        try {
          await rpc.waitForTransaction({ digest: result.digest, timeout: 15000 });
        } catch {
          /* indexing lag — refresh below still picks it up */
        }
        toast.success(successMsg, { id: tid });
        await refresh();
        setTimeout(() => {
          void refresh();
        }, 2500);
      } catch (e) {
        toast.error(goalErrorMessage(e, 'That did not go through. Please try again.'), { id: tid });
      } finally {
        setBusy(false);
      }
    },
    [isReady, signAndExecute, rpc, refresh],
  );

  const view = useMemo(() => {
    if (!state) return null;
    const coin = resolveSupportedCoin(state.coinType, network);
    const now = Date.now();
    const total = BigInt(state.totalRaised);
    const target = BigInt(state.targetAmount);
    const targetMs = Number(state.targetDateMs);
    const createdMs = Number(state.createdAtMs);
    const deadlineMs = Number(state.deadlineMs);
    const hasAmount = target > BigInt(0);
    const hasReleaseDate = targetMs > 0;
    // Pure-date pots fill by elapsed time; anything with an amount fills by amount.
    const isDate = !hasAmount && hasReleaseDate;

    // Mirror the on-chain unified condition: met when amount reached OR date arrives.
    const goalMet = (hasAmount && total >= target) || (hasReleaseDate && now >= targetMs);
    const percent = hasAmount
      ? Math.min(100, Number((total * BigInt(10000)) / target) / 100)
      : hasReleaseDate && targetMs > createdMs
        ? Math.min(100, Math.max(0, ((now - createdMs) / (targetMs - createdMs)) * 100))
        : 0;

    const isAdmin = !!userAddress && userAddress.toLowerCase() === state.admin.toLowerCase();
    const deadlinePassed = deadlineMs > 0 && now > deadlineMs;
    const myAmount = BigInt(myContribution ?? '0');

    return {
      coin,
      isDate,
      hasAmount,
      hasReleaseDate,
      goalMet,
      percent,
      isAdmin,
      deadlinePassed,
      myAmount,
      total,
      target,
      targetMs,
      deadlineMs,
      // The contract takes nothing once the goal is met or its date has passed.
      canContribute: !state.released && !state.cancelled && !goalMet && !deadlinePassed && coin !== null,
      canRelease: !state.released && !state.cancelled && goalMet && balanceGtZero(state.balance),
      canCancelAdmin: isAdmin && !state.released && !state.cancelled && !goalMet,
      canCancelDeadline: !state.released && !state.cancelled && deadlinePassed && !goalMet,
      // Unknown contribution (read failed) keeps the refund path visible:
      // the on-chain call is the authority and will reject a non-
      // contributor anyway. Hiding it on a failed read would strand a real
      // contributor's money behind a UI that lied about their balance.
      canRefund: state.cancelled && (myContribution === null || myAmount > BigInt(0)),
      contributionUnknown: myContribution === null,
    };
  }, [state, userAddress, myContribution, network]);

  const onContribute = useCallback(async () => {
    if (!state || !userAddress) return;
    const coin = resolveSupportedCoin(state.coinType, network);
    if (!coin) {
      toast.error("This pot holds a coin the app doesn't support, so chipping in is off.");
      return;
    }
    // Exact base units: Math.round(value * 10 ** decimals) went through
    // floating point.
    const base = parseCoinAmount(amountInput, coin.decimals);
    if (base === null || base <= BigInt(0)) {
      toast.error(
        base === null && amountInput.trim() !== ''
          ? `Enter an amount with at most ${coin.decimals} decimal places.`
          : 'Enter an amount to chip in.',
      );
      return;
    }
    const registryId = getAssetRegistryId(network);
    const reading = registryId
      ? await tryReadLaunchLimits({ registryId, account: userAddress, coinType: coin.coinType, network })
      : null;
    const refusal = contributeToGoalRefusal(reading, { amount: base, totalRaised: BigInt(state.totalRaised) });
    if (refusal) {
      toast.error(refusal);
      return;
    }
    // Gated pools route through contribute_with_attestation — resolve the
    // caller's freshest ComplianceAttestation first (same flow as the
    // rotational escrow panel) and explain instead of erroring when they
    // don't have one yet.
    let attestationObjectId: string | undefined;
    let complianceConfigId: string | undefined;
    if (state.requiresAttestation) {
      const attestation = await findFreshestAttestation(userAddress, network).catch(
        () => null,
      );
      if (!attestation) {
        setShowVerificationRequired(true);
        return;
      }
      attestationObjectId = attestation.objectId;
      // contribute_with_attestation validates against the EXACT config
      // pinned on the pool and takes that object as an argument. Prefer
      // the pinned id read off the pool itself; fall back to the lineage
      // singleton (same resolver the open flow used to pin it).
      if (state.compliancyConfigId) {
        complianceConfigId = state.compliancyConfigId;
      } else {
        const config = await requireComplianceConfigId(network, {
          missingMessage:
            'Verification is required for this goal but is not configured yet. Please contact support.',
        });
        if ('error' in config) {
          toast.error(config.error);
          return;
        }
        complianceConfigId = config.id;
      }
    }
    void runWithSigner(
      buildContributeToPoolTx({
        network,
        coinType: state.coinType,
        poolId,
        amount: base,
        ownerAddress: userAddress,
        attestationObjectId,
        complianceConfigId,
      }),
      120_000_000,
      'Added to the pot! 🎉',
    ).then(() => setAmountInput(''));
  }, [state, userAddress, amountInput, network, poolId, runWithSigner]);

  const onRelease = useCallback(() => {
    if (!state) return;
    void runWithSigner(
      buildReleaseTx({ network, coinType: state.coinType, poolId }),
      120_000_000,
      'Goal reached — pot released to the beneficiary! 🎉',
      goalSponsorRequest('releaseGoal', poolId),
    );
  }, [state, network, poolId, runWithSigner]);

  const onCancel = useCallback(() => {
    if (!state) return;
    void runWithSigner(
      buildCancelTx({ network, coinType: state.coinType, poolId }),
      60_000_000,
      'Goal cancelled. Everyone who paid in can now take their money back.',
      goalSponsorRequest('cancelGoal', poolId),
    );
  }, [state, network, poolId, runWithSigner]);

  const onCancelDeadline = useCallback(() => {
    if (!state) return;
    void runWithSigner(
      buildCancelAfterDeadlineTx({ network, coinType: state.coinType, poolId }),
      60_000_000,
      'Deadline passed — refunds are open.',
      goalSponsorRequest('cancelGoalAfterDeadline', poolId),
    );
  }, [state, network, poolId, runWithSigner]);

  const onRefund = useCallback(() => {
    if (!state) return;
    void runWithSigner(
      buildClaimRefundTx({ network, coinType: state.coinType, poolId }),
      120_000_000,
      'Refunded to your wallet.',
      goalSponsorRequest('claimGoalRefund', poolId),
    );
  }, [state, network, poolId, runWithSigner]);

  const back = { href: '/dashboard', label: 'Home' };

  if (loading) {
    return (
      <Screen
        width="narrow"
        stage={
          <>
            <StageHeader back={back} title="Shared goal" />
            <p className="sr-only" role="status">Loading the pot…</p>
            <div className="mt-6 flex flex-col items-center gap-4">
              <Skeleton onNight className="h-[220px] w-[220px] !rounded-full" />
              <Skeleton onNight className="h-6 w-56" />
            </div>
          </>
        }
      >
        <div className="space-y-4">
          <Skeleton className="h-7 w-40" />
          <Skeleton className="h-5 w-full" />
          <Skeleton className="h-5 w-5/6" />
          <Skeleton className="h-5 w-2/3" />
        </div>
      </Screen>
    );
  }
  if (!state || !view) {
    return (
      <Screen width="narrow" stage={<StageHeader back={back} title="Shared goal" />}>
        <Notice
          tone="danger"
          role="alert"
          title="Could not load this shared goal."
          action={
            <Button
              tone="quiet"
              size="sm"
              onClick={() => {
                setLoading(true);
                void refresh();
              }}
            >
              Try again
            </Button>
          }
        >
          <p>Nothing has changed with the money in it. Check the link, or try again in a moment.</p>
        </Notice>
      </Screen>
    );
  }

  const { coin } = view;
  const released = state.released;
  const cancelled = state.cancelled;

  const copyShare = async () => {
    if (typeof window === 'undefined') return;
    const link = window.location.href;
    // Only report a copy that happened: the old fire-and-forget write toasted
    // "copied" even when the browser refused it.
    const outcome = await copyToClipboard(link);
    if (outcome === 'failed') {
      toast.error(manualCopyMessage('link', link), { duration: 12000 });
      return;
    }
    toast.success('Link copied — share it with friends!');
  };

  const day = (ms: number) =>
    new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  const beneficiaryOpenedIt = state.beneficiary.toLowerCase() === state.admin.toLowerCase();
  const reached = view.goalMet && !cancelled;

  // What is happening, in a word and in a sentence.
  const status = cancelled
    ? { tone: 'danger' as const, word: 'Cancelled', line: 'Cancelled — refunds open' }
    : released
      ? { tone: 'done' as const, word: 'Paid out', line: `Released to ${short(state.beneficiary)}` }
      : reached
        ? { tone: 'attention' as const, word: 'Goal reached', line: 'The goal is reached 🎉' }
        : view.deadlinePassed
          ? { tone: 'attention' as const, word: 'Deadline passed', line: 'The deadline passed before the goal was reached.' }
          : { tone: 'idle' as const, word: 'Open', line: payoutRule(view) };

  // The one next step for this viewer, when it is a single tap.
  const deadlineRefunds = view.canCancelDeadline && !view.canCancelAdmin && !view.canRefund;
  const cancelNow = view.canCancelAdmin && view.deadlinePassed && !view.canRefund;

  return (
    <Screen
      width="narrow"
      stage={
        <>
          <StageHeader
            back={back}
            title={state.name || 'Shared goal'}
            status={<Status tone={status.tone} onNight>{status.word}</Status>}
          />

          {/* The pot */}
          <div className="mt-6 flex flex-col items-center">
            <GoalPotProgress
              tone="night"
              percent={released ? 100 : view.percent}
              size={228}
              achieved={released || reached}
              goalKind={view.isDate ? 'date' : 'amount'}
              center={
                coin ? (
                  <>
                    <span className="font-display text-[2rem] font-bold leading-none tracking-tight [overflow-wrap:anywhere]">
                      {fmt(view.total, coin.decimals)}
                    </span>
                    <span className="mt-1.5 text-[15px] leading-tight text-mist-2">
                      {view.hasAmount ? `of ${fmt(view.target, coin.decimals)} ${coin.symbol}` : `${coin.symbol} pooled`}
                    </span>
                  </>
                ) : undefined
              }
              label={
                cancelled
                  ? 'Cancelled — refunds open'
                  : released
                    ? `Released to ${short(state.beneficiary)}`
                    : !coin
                      ? `Amounts in an ${UNSUPPORTED_COIN_LABEL}`
                      : view.hasAmount
                        ? `${fmt(view.total, coin.decimals)} of ${fmt(view.target, coin.decimals)} ${coin.symbol}${view.hasReleaseDate ? ` · by ${new Date(view.targetMs).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}` : ''}`
                        : `${fmt(view.total, coin.decimals)} ${coin.symbol} pooled`
              }
            />
            {!coin ? <p className="mt-3 text-center text-base text-mist-2">Amounts in an {UNSUPPORTED_COIN_LABEL}</p> : null}
            <p className="mt-4 max-w-prose text-center text-base leading-relaxed text-mist-2">
              The whole pot goes to <span className="font-semibold text-mist">{short(state.beneficiary)}</span>
              {beneficiaryOpenedIt ? ', who opened this goal' : ''}.
              {!released && !cancelled && !reached ? ` ${payoutRule(view)}` : ''}
            </p>
          </div>

          {/* The one next step */}
          <div className="mt-6 flex flex-col gap-3">
            {view.canRelease ? (
              <>
                <p className="text-[17px] leading-relaxed text-mist">
                  <span className="font-semibold">The goal is reached 🎉</span>{' '}
                  Release the full pot ({amountIn(coin, view.total)}) to {short(state.beneficiary)}.
                </p>
                <Button tone="gold" full onClick={onRelease} disabled={busy}>
                  Release the pot
                </Button>
              </>
            ) : view.canRefund ? (
              <>
                <p className="text-[17px] leading-relaxed text-mist">
                  <span className="font-semibold">Claim your refund.</span>{' '}
                  {view.contributionUnknown
                    ? "This goal was cancelled. We couldn't check what you chipped in. If you paid in, you can take it back."
                    : `This goal was cancelled. You can take back your ${amountIn(coin, view.myAmount)}.`}
                </p>
                <Button tone="gold" full onClick={onRefund} disabled={busy}>
                  {view.contributionUnknown ? 'Take your refund' : `Refund ${amountIn(coin, view.myAmount)}`}
                </Button>
              </>
            ) : deadlineRefunds ? (
              <>
                <p className="text-[17px] leading-relaxed text-mist">{status.line}</p>
                <Button tone="gold" full onClick={onCancelDeadline} disabled={busy}>
                  Deadline passed — open refunds
                </Button>
              </>
            ) : cancelNow ? (
              <>
                <p className="text-[17px] leading-relaxed text-mist">{status.line}</p>
                <Button tone="gold" full onClick={() => setConfirmingCancel(true)} disabled={busy}>
                  Cancel goal &amp; open refunds
                </Button>
              </>
            ) : released ? (
              <p className="text-center text-[17px] font-medium leading-relaxed text-mist" role="status">
                Released {amountIn(coin, view.total)} to the beneficiary. 🎉
              </p>
            ) : view.canContribute ? null : cancelled && userAddress ? (
              <p className="text-center text-[17px] leading-relaxed text-mist-2">
                This goal was cancelled. There is nothing for you to do here.
              </p>
            ) : null}
            <Button tone="quiet" onNight full size="sm" onClick={copyShare}>
              Share
            </Button>
          </div>
        </>
      }
    >
      {!coin && !released && !cancelled ? (
        <div className="mb-8">
          <Notice tone="attention" role="status">
            <p>
              This pot holds a coin the app doesn&rsquo;t support, so its amounts aren&rsquo;t shown and
              chipping in is off.
            </p>
          </Notice>
        </div>
      ) : null}

      {/* Contribute — gated pools included; the handler resolves the
          caller's attestation and explains when verification is missing. */}
      {view.canContribute && coin ? (
        <Section id="chip-in" title="Chip in to the pot" intro="Add what you want.">
          {/* What happens to the money, before anyone pays. */}
          <ul className="list-disc space-y-2 ps-5 text-base leading-relaxed text-soot">
            <li>
              The whole pot goes to{' '}
              <span className="break-all font-mono text-[15px]" dir="ltr">{state.beneficiary}</span>
              {beneficiaryOpenedIt ? ', who opened this goal' : ''}. This can&apos;t be changed.
            </li>
            <li>{payoutRule(view)}</li>
            <li>You can&apos;t take your money back before then unless the person who opened this goal cancels it.</li>
            <li>Chip in only if you know and trust the person receiving the pot.</li>
          </ul>
          {userAddress ? (
            <div className="mt-5">
              <label htmlFor="goal-chip-in-amount" className="mb-2 block text-base font-semibold">
                Amount
              </label>
              <div className="flex items-baseline gap-3 rounded-2xl border border-slate-300 bg-white px-4 py-3 focus-within:border-soot">
                <input
                  id="goal-chip-in-amount"
                  type="number"
                  inputMode="decimal"
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  placeholder="0.00"
                  min="0"
                  step="0.01"
                  className="w-full min-w-0 border-0 bg-transparent p-0 text-2xl font-semibold text-soot placeholder:text-soot-3 focus:outline-none focus:ring-0 md:font-display md:font-bold"
                />
                <span className="shrink-0 text-[17px] font-semibold">{coin.symbol}</span>
              </div>
              <Button tone="gold" full className="mt-4" onClick={onContribute} disabled={busy}>
                Chip in
              </Button>
            </div>
          ) : (
            <SignInHere poolId={poolId} reason="Sign in to chip in. You'll come straight back here." />
          )}
          {view.myAmount > BigInt(0) ? (
            <p className="mt-3 text-base text-soot-2">You have chipped in {amountIn(coin, view.myAmount)} so far.</p>
          ) : null}
        </Section>
      ) : null}

      {cancelled && !userAddress ? (
        <Section title="Did you chip in?">
          <SignInHere poolId={poolId} reason="This goal was cancelled. Sign in to take your money back." />
        </Section>
      ) : null}

      <Section title="About this goal">
        <Facts
          items={[
            {
              label: 'Goal',
              value: view.hasAmount ? amountIn(coin, view.target) : 'No set amount',
            },
            { label: 'Collected', value: amountIn(coin, view.total) },
            ...(view.hasReleaseDate ? [{ label: 'Pays out on', value: day(view.targetMs) }] : []),
            ...(view.deadlineMs > 0 ? [{ label: 'Deadline', value: day(view.deadlineMs) }] : []),
            {
              label: 'Chipped in',
              value: `${state.contributorCount} contributor${state.contributorCount === 1 ? '' : 's'}`,
            },
            ...(view.myAmount > BigInt(0) ? [{ label: 'Your part', value: amountIn(coin, view.myAmount) }] : []),
            ...(state.requiresAttestation ? [{ label: 'To chip in', value: 'Verification required' }] : []),
          ]}
        />
      </Section>

      <Section title="Who receives the pot" intro="Fixed when the goal was opened. This can&apos;t be changed.">
        <p className="break-all rounded-2xl bg-paper-sunk px-4 py-3 font-mono text-[15px] leading-relaxed text-soot" dir="ltr">
          {state.beneficiary}
        </p>
        <p className="mt-2 text-base text-soot-2">
          Beneficiary {short(state.beneficiary)}
          {beneficiaryOpenedIt ? ', who opened this goal' : ''}.
        </p>
      </Section>

      {!released ? (
        <Section title={cancelled ? 'This goal was cancelled' : 'If it is cancelled'}>
          <p className="max-w-prose text-base leading-relaxed text-soot">
            {cancelled
              ? 'Everyone who paid in can now take their money back.'
              : 'Everyone who chipped in will be able to take their money back, and nobody can chip in again.'}
          </p>
          {!cancelled ? <p className="mt-2 max-w-prose text-base leading-relaxed text-soot-2">{payoutRule(view)}</p> : null}
          {/* Organizer / deadline controls */}
          {(view.canCancelAdmin || view.canCancelDeadline) && !view.canRefund && !deadlineRefunds && !cancelNow ? (
            <div className="mt-4 flex flex-wrap gap-2">
              {view.canCancelAdmin ? (
                <Button tone="quiet" onClick={() => setConfirmingCancel(true)} disabled={busy}>
                  Cancel goal &amp; open refunds
                </Button>
              ) : null}
              {view.canCancelDeadline && !view.canCancelAdmin ? (
                <Button tone="quiet" onClick={onCancelDeadline} disabled={busy}>
                  Deadline passed — open refunds
                </Button>
              ) : null}
            </div>
          ) : null}
        </Section>
      ) : null}

      <ConfirmationModal
        isOpen={confirmingCancel}
        onClose={() => setConfirmingCancel(false)}
        onConfirm={onCancel}
        title="Cancel this goal?"
        message="Everyone who chipped in will be able to take their money back, and nobody can chip in again. This can't be undone."
        confirmText="Cancel goal"
        cancelText="Keep it open"
        confirmButtonVariant="danger"
      />

      <VerificationRequiredModal
        open={showVerificationRequired}
        onClose={() => setShowVerificationRequired(false)}
      />
    </Screen>
  );
}

/** The sign-in buttons, coming back to this goal afterwards. */
function SignInHere({ poolId, reason }: { poolId: string; reason: string }) {
  useEffect(() => {
    rememberPostLoginDestination(`/pool/${poolId}`);
    // Leaving the goal without signing in: a later sign-in elsewhere must not
    // land here. Going to the sign-in provider unloads the page and keeps it.
    return clearPostLoginDestination;
  }, [poolId]);
  return (
    <>
      <p className="mt-4 text-base font-semibold text-soot">{reason}</p>
      <LoginButton variant="landing" className="mt-3" />
    </>
  );
}

/** When the pot pays out, and what happens if the goal is missed. */
function payoutRule(view: { hasAmount: boolean; hasReleaseDate: boolean; targetMs: number; deadlineMs: number }): string {
  const day = (ms: number) =>
    new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  if (view.hasReleaseDate) {
    return view.hasAmount
      ? `It pays out when the goal is reached, or on ${day(view.targetMs)} with whatever is in it.`
      : `It pays out on ${day(view.targetMs)} with whatever is in it.`;
  }
  return view.deadlineMs > 0
    ? `It pays out when the goal is reached. If that hasn't happened by ${day(view.deadlineMs)}, everyone can take back what they put in.`
    : 'It pays out when the goal is reached. This goal has no end date.';
}

function balanceGtZero(balance: string): boolean {
  try {
    return BigInt(balance) > BigInt(0);
  } catch {
    return false;
  }
}
