import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'react-hot-toast';
import { Transaction } from '@mysten/sui/transactions';
import { SuiClient } from '@mysten/sui/client';
import ConfirmationModal from '@/components/ConfirmationModal';
import { LoginButton } from '@/components/LoginButton';
import GoalPotProgress from '@/components/goals/GoalPotProgress';
import { copyToClipboard, manualCopyMessage } from '@/lib/copy-to-clipboard';
import { goalDisplayFont } from '@/lib/fonts';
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

const primaryBtn =
  'inline-flex items-center justify-center gap-2 rounded-full bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white transition duration-100 hover:bg-emerald-700 active:scale-[0.98] disabled:opacity-50';
const ghostBtn =
  'inline-flex items-center justify-center gap-2 rounded-full border border-stone-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition duration-100 hover:bg-stone-50 active:scale-[0.98] disabled:opacity-50';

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

  if (loading) {
    return <div className="rounded-[24px] border border-[#e7dfd4] bg-[#fbfaf7] p-6 text-sm text-[#5f6674]">Loading the pot…</div>;
  }
  if (!state || !view) {
    return <div className="rounded-[24px] border border-red-200 bg-red-50 p-6 text-sm text-red-700">Could not load this shared goal.</div>;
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

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <h1 className={`${goalDisplayFont.className} text-2xl font-semibold tracking-[-0.02em] text-[#171923] sm:text-3xl`}>
          {state.name || 'Shared goal'}
        </h1>
        <button type="button" onClick={copyShare} className={ghostBtn}>
          Share
        </button>
      </div>

      {/* The growing pot */}
      <div className="flex flex-col items-center gap-6 rounded-[28px] border border-[#e7dfd4] bg-white/85 p-6 sm:p-8">
        <GoalPotProgress
          percent={released ? 100 : view.percent}
          size={190}
          achieved={released || (view.goalMet && !cancelled)}
          goalKind={view.isDate ? 'date' : 'amount'}
          primaryLabel={
            view.hasAmount
              ? `Goal: ${amountIn(coin, view.target)}`
              : new Date(view.targetMs).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
          }
          secondaryLabel={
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

        <div className="flex flex-wrap items-center justify-center gap-2 text-xs">
          <span className="rounded-full border border-[#dde5ef] bg-white px-3 py-1.5 font-medium text-[#51627b]">
            {state.contributorCount} contributor{state.contributorCount === 1 ? '' : 's'}
          </span>
          <span className="rounded-full border border-[#dde5ef] bg-white px-3 py-1.5 font-medium text-[#51627b]">
            Beneficiary {short(state.beneficiary)}
          </span>
          {state.requiresAttestation ? (
            <span className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1.5 font-medium text-amber-800">
              Verification required
            </span>
          ) : null}
        </div>
      </div>

      {!coin && !released && !cancelled ? (
        <p role="status" className="rounded-[24px] border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
          This pot holds a coin the app doesn&rsquo;t support, so its amounts aren&rsquo;t shown and
          chipping in is off.
        </p>
      ) : null}

      {/* Contribute — gated pools included; the handler resolves the
          caller's attestation and explains when verification is missing. */}
      {view.canContribute && coin ? (
        <div className="rounded-[24px] border border-emerald-200/70 bg-gradient-to-br from-emerald-50 to-[#fbfaf7] p-5">
          <h3 className={`${goalDisplayFont.className} text-lg font-semibold text-[#0f5132]`}>Chip in to the pot</h3>
          <p className="mt-1 text-sm text-[#3f6b54]">Add what you want.</p>
          {/* What happens to the money, before anyone pays. */}
          <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-[#3f6b54]">
            <li>
              The whole pot goes to{' '}
              <span className="break-all font-mono text-xs">{state.beneficiary}</span>
              {state.beneficiary.toLowerCase() === state.admin.toLowerCase() ? ', who opened this goal' : ''}. This can&apos;t be changed.
            </li>
            <li>{payoutRule(view)}</li>
            <li>You can&apos;t take your money back before then unless the person who opened this goal cancels it.</li>
            <li>Chip in only if you know and trust the person receiving the pot.</li>
          </ul>
          {userAddress ? (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-2 rounded-md border border-gray-300 bg-white px-3 py-2">
                <input
                  type="number"
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  placeholder="0.00"
                  min="0"
                  step="0.01"
                  className="w-32 border-0 p-0 text-sm focus:outline-none focus:ring-0"
                />
                <span className="text-sm text-gray-500">{coin.symbol}</span>
              </div>
              <button type="button" onClick={onContribute} disabled={busy} className={primaryBtn}>
                Chip in
              </button>
            </div>
          ) : (
            <SignInHere poolId={poolId} reason="Sign in to chip in. You'll come straight back here." />
          )}
          {view.myAmount > BigInt(0) ? (
            <p className="mt-2 text-xs text-[#3f6b54]">You have chipped in {amountIn(coin, view.myAmount)} so far.</p>
          ) : null}
        </div>
      ) : null}

      {/* Release */}
      {view.canRelease ? (
        <div className="rounded-[24px] border border-amber-200 bg-amber-50/80 p-5">
          <h3 className={`${goalDisplayFont.className} text-lg font-semibold text-amber-900`}>The goal is reached 🎉</h3>
          <p className="mt-1 text-sm text-amber-800">
            Release the full pot ({amountIn(coin, view.total)}) to {short(state.beneficiary)}.
          </p>
          <button type="button" onClick={onRelease} disabled={busy} className={`${primaryBtn} mt-3 bg-amber-500 hover:bg-amber-600`}>
            Release the pot
          </button>
        </div>
      ) : null}

      {/* Refund */}
      {view.canRefund ? (
        <div className="rounded-[24px] border border-stone-200 bg-white p-5">
          <h3 className="text-base font-semibold text-[#171923]">Claim your refund</h3>
          <p className="mt-1 text-sm text-[#5f6674]">
            This goal was cancelled. You can take back your {amountIn(coin, view.myAmount)}.
          </p>
          <button type="button" onClick={onRefund} disabled={busy} className={`${primaryBtn} mt-3`}>
            Refund {amountIn(coin, view.myAmount)}
          </button>
        </div>
      ) : null}

      {cancelled && !userAddress ? (
        <div className="rounded-[24px] border border-stone-200 bg-white p-5">
          <h3 className="text-base font-semibold text-[#171923]">Did you chip in?</h3>
          <SignInHere poolId={poolId} reason="This goal was cancelled. Sign in to take your money back." />
        </div>
      ) : null}

      {/* Organizer / deadline controls */}
      {(view.canCancelAdmin || view.canCancelDeadline) && !view.canRefund ? (
        <div className="flex flex-wrap gap-2">
          {view.canCancelAdmin ? (
            <button type="button" onClick={() => setConfirmingCancel(true)} disabled={busy} className={ghostBtn}>
              Cancel goal &amp; open refunds
            </button>
          ) : null}
          {view.canCancelDeadline && !view.canCancelAdmin ? (
            <button type="button" onClick={onCancelDeadline} disabled={busy} className={ghostBtn}>
              Deadline passed — open refunds
            </button>
          ) : null}
        </div>
      ) : null}

      {released ? (
        <p className="text-center text-sm font-medium text-emerald-700">
          Released {amountIn(coin, view.total)} to the beneficiary. 🎉
        </p>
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
    </div>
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
      <p className="mt-3 text-sm font-medium text-[#171923]">{reason}</p>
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
