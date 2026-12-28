import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'react-hot-toast';
import { Transaction } from '@mysten/sui/transactions';
import { SuiClient } from '@mysten/sui/client';
import ConfirmationModal from '@/components/ConfirmationModal';
import { LoginButton } from '@/components/LoginButton';
import GoalPotProgress from '@/components/goals/GoalPotProgress';
import { copyToClipboard, manualCopyMessage } from '@/lib/copy-to-clipboard';
import { Button, Facts, More, Notice, Screen, Section, Skeleton, StageHeader, Status } from '@/components/njangi';
import { goalViewerRole, openerLine, receiverName, shortAddress } from '@/lib/goal-viewer-role';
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
      goalViewerRole(userAddress, state).isReceiver
        ? 'Goal reached. The pot was paid to you! 🎉'
        : 'Goal reached. The pot was paid to the receiver! 🎉',
      goalSponsorRequest('releaseGoal', poolId),
    );
  }, [state, userAddress, network, poolId, runWithSigner]);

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
      'The deadline passed. Refunds are open.',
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
  // Who the viewer is to this goal. Wording only: what they may do is `view`.
  const role = goalViewerRole(userAddress, state);
  const receiver = receiverName(role, state.beneficiary);
  const opener = openerLine(role);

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
    toast.success('Link copied. Share it with friends!');
  };

  // The receiver's full address, for anyone who wants to check it.
  const copyReceiver = async () => {
    const outcome = await copyToClipboard(state.beneficiary);
    if (outcome === 'failed') {
      toast.error(manualCopyMessage('address', state.beneficiary), { duration: 12000 });
      return;
    }
    toast.success("Receiver's address copied.");
  };

  const day = (ms: number) =>
    new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  const reached = view.goalMet && !cancelled;
  const open = !released && !cancelled && !reached;

  // What is happening, in a word and in a sentence.
  const status = cancelled
    ? { tone: 'danger' as const, word: 'Cancelled', line: 'Cancelled. Refunds are open.' }
    : released
      ? { tone: 'done' as const, word: 'Paid out', line: `Paid out to ${receiver}` }
      : reached
        ? { tone: 'attention' as const, word: 'Goal reached', line: 'The goal is reached 🎉' }
        : view.deadlinePassed
          ? { tone: 'attention' as const, word: 'Deadline passed', line: 'The deadline passed before the goal was reached.' }
          : { tone: 'idle' as const, word: 'Open', line: payoutRule(view) };

  // The one next step for this viewer, when it is a single tap.
  const deadlineRefunds = view.canCancelDeadline && !view.canCancelAdmin && !view.canRefund;
  const cancelNow = view.canCancelAdmin && view.deadlinePassed && !view.canRefund;
  // Nothing to pay out, refund or cancel right now: the pot is still filling.
  const filling =
    !view.canRelease && !view.canRefund && !deadlineRefunds && !cancelNow && !released && view.canContribute;
  // A goal fills because people hear about it, so sharing is the next step
  // for the person it is for and the person who opened it.
  const shareIsNext = filling && (role.isReceiver || role.isOpener);

  // The stage's "Chip in" only brings the form into view; paying is the form's own button.
  const goToChipIn = () => {
    const target = document.getElementById('goal-chip-in-amount') ?? document.getElementById('chip-in');
    target?.scrollIntoView({ block: 'center' });
    target?.focus({ preventScroll: true });
  };

  // Paying in. Gated pools included; the handler resolves the caller's
  // attestation and explains when verification is missing.
  const chipIn =
    view.canContribute && coin ? (
      <>
        {/* What happens to the money, before anyone pays. */}
        <ul className="list-disc space-y-2 ps-5 text-base leading-relaxed text-soot">
          <li>
            The whole pot goes to{' '}
            {role.isReceiver ? (
              'you'
            ) : (
              <span className="font-semibold" dir="ltr">{receiver}</span>
            )}
            {!role.isReceiver && role.receiverOpenedIt ? ', who opened this goal' : ''}. This can&apos;t be changed.
          </li>
          <li>{payoutRule(view)}</li>
          <li>
            {role.isOpener
              ? "You can't take your money back before then unless you cancel this goal."
              : "You can't take your money back before then unless the person who opened this goal cancels it."}
          </li>
          {role.isReceiver ? null : <li>Chip in only if you know and trust the person receiving the pot.</li>}
        </ul>
        {userAddress ? (
          <div className="mt-5">
            <label htmlFor="goal-chip-in-amount" className="mb-2 block text-base font-semibold">
              Amount
            </label>
            <div className="flex items-baseline gap-3 rounded-2xl border border-slate-300 bg-white px-4 py-2 focus-within:border-soot">
              <input
                id="goal-chip-in-amount"
                type="number"
                inputMode="decimal"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder="0.00"
                min="0"
                step="0.01"
                className="min-h-[44px] w-full min-w-0 border-0 bg-transparent p-0 text-2xl font-semibold text-soot placeholder:text-soot-3 focus:outline-none focus:ring-0 md:font-display md:font-bold"
              />
              <span className="shrink-0 text-[17px] font-semibold">{coin.symbol}</span>
            </div>
            <Button tone="ink" full className="mt-4" onClick={onContribute} disabled={busy}>
              Chip in
            </Button>
          </div>
        ) : (
          <SignInHere poolId={poolId} reason="Sign in to chip in. You'll come straight back here." />
        )}
        {view.myAmount > BigInt(0) ? (
          <p className="mt-3 text-base text-soot-2">You have chipped in {amountIn(coin, view.myAmount)} so far.</p>
        ) : null}
      </>
    ) : null;

  return (
    <Screen
      width="narrow"
      stage={
        <>
          <StageHeader
            back={back}
            title={state.name || 'Shared goal'}
            status={<Status tone={status.tone} onNight>{status.word}</Status>}
          >
            Shared goal{opener ? `. ${opener}` : ''}
          </StageHeader>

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
                      {view.hasAmount ? `of ${fmt(view.target, coin.decimals)} ${coin.symbol}` : `${coin.symbol} in the pot`}
                    </span>
                  </>
                ) : undefined
              }
              label={
                cancelled
                  ? status.line
                  : released
                    ? status.line
                    : !coin
                      ? `Amounts in an ${UNSUPPORTED_COIN_LABEL}`
                      : view.hasAmount
                        ? `${fmt(view.total, coin.decimals)} of ${fmt(view.target, coin.decimals)} ${coin.symbol}${view.hasReleaseDate ? ` · by ${new Date(view.targetMs).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}` : ''}`
                        : `${fmt(view.total, coin.decimals)} ${coin.symbol} in the pot`
              }
            />
            {!coin ? <p className="mt-3 text-center text-base text-mist-2">Amounts in an {UNSUPPORTED_COIN_LABEL}</p> : null}
            {/* What is happening, said to this viewer. The receiver hears "you" first. */}
            <p className="mt-4 max-w-prose text-center text-[17px] leading-relaxed text-mist-2">
              {cancelled ? (
                <>
                  <span className="font-semibold text-mist">This goal was cancelled.</span>{' '}
                  {role.isReceiver ? 'The pot was for you, but nothing is paid out.' : 'Nothing is paid out.'}{' '}
                  Everyone who chipped in can take their money back.
                </>
              ) : role.isReceiver ? (
                <>
                  <span className="font-semibold text-mist">
                    {released ? 'This pot was for you.' : 'This pot is for you.'}
                  </span>{' '}
                  {released
                    ? `The whole pot, ${amountIn(coin, view.total)}, was paid to you.`
                    : reached
                      ? ''
                      : `${payoutRule(view)} The whole pot is paid to you.`}
                </>
              ) : (
                <>
                  {released ? 'The whole pot went to ' : 'The whole pot goes to '}
                  <span className="font-semibold text-mist" dir="ltr">{receiver}</span>
                  {role.receiverOpenedIt ? ', who opened this goal' : ''}.
                  {open ? ` ${payoutRule(view)}` : ''}
                </>
              )}
            </p>
          </div>

          {/* The one next step */}
          <div className="mt-6 flex flex-col gap-3">
            {view.canRelease ? (
              <>
                <p className="text-[17px] leading-relaxed text-mist">
                  <span className="font-semibold">The goal is reached 🎉</span>{' '}
                  {role.isReceiver
                    ? `Collect the full pot (${amountIn(coin, view.total)}). It is paid to you.`
                    : `Release the full pot (${amountIn(coin, view.total)}) to ${receiver}. Anyone here can do this.`}
                </p>
                <Button tone="gold" full onClick={onRelease} disabled={busy}>
                  {role.isReceiver ? 'Collect the pot' : 'Release the pot'}
                </Button>
              </>
            ) : view.canRefund ? (
              <>
                <p className="text-[17px] leading-relaxed text-mist">
                  <span className="font-semibold">Take your money back.</span>{' '}
                  {view.contributionUnknown
                    ? "We couldn't check what you chipped in just now. If you paid in, you can take it back."
                    : `You chipped in ${amountIn(coin, view.myAmount)}. You can take it back now.`}
                </p>
                <Button tone="gold" full onClick={onRefund} disabled={busy}>
                  {view.contributionUnknown ? 'Take your refund' : `Refund ${amountIn(coin, view.myAmount)}`}
                </Button>
              </>
            ) : deadlineRefunds ? (
              <>
                <p className="text-[17px] leading-relaxed text-mist">
                  {status.line} Open refunds so everyone can take back what they put in.
                </p>
                <Button tone="gold" full onClick={onCancelDeadline} disabled={busy}>
                  Open refunds
                </Button>
              </>
            ) : cancelNow ? (
              <>
                <p className="text-[17px] leading-relaxed text-mist">{status.line}</p>
                <Button tone="gold" full onClick={() => setConfirmingCancel(true)} disabled={busy}>
                  Cancel goal and open refunds
                </Button>
              </>
            ) : released ? (
              <p className="text-center text-[17px] font-medium leading-relaxed text-mist" role="status">
                {role.isReceiver
                  ? 'Nothing more to do here. 🎉'
                  : `${amountIn(coin, view.total)} was paid to the receiver. 🎉`}
              </p>
            ) : filling ? (
              shareIsNext ? (
                <p className="text-[17px] leading-relaxed text-mist">
                  <span className="font-semibold">Next: share the link.</span>{' '}
                  Anyone with it can chip in{role.isReceiver ? ' to your pot' : ''}.
                </p>
              ) : (
                <Button tone="gold" full onClick={goToChipIn}>
                  Chip in
                </Button>
              )
            ) : cancelled && userAddress ? (
              <p className="text-center text-[17px] leading-relaxed text-mist-2">
                There is nothing for you to do here.
              </p>
            ) : null}
            {/* A cancelled goal takes no more money, so there is nothing to invite anyone to. */}
            {cancelled ? null : (
              <Button tone={shareIsNext ? 'gold' : 'quiet'} onNight={!shareIsNext} full size={shareIsNext ? 'md' : 'sm'} onClick={copyShare}>
                {shareIsNext ? 'Copy the link to share' : 'Share'}
              </Button>
            )}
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

      {/* Everyone but the receiver pays in first. The receiver finds it lower down. */}
      {chipIn && !role.isReceiver ? (
        <Section id="chip-in" title="Chip in to the pot" intro="Add what you want.">
          {chipIn}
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
            {
              label: released ? 'Collected' : 'In the pot',
              value:
                view.hasAmount && coin
                  ? `${fmt(view.total, coin.decimals)} of ${fmt(view.target, coin.decimals)} ${coin.symbol}`
                  : amountIn(coin, view.total),
            },
            ...(view.hasReleaseDate && !released
              ? [{ label: cancelled ? 'Was due to pay out on' : 'Pays out on', value: day(view.targetMs) }]
              : []),
            ...(view.deadlineMs > 0 ? [{ label: 'Deadline', value: day(view.deadlineMs) }] : []),
            {
              label: 'Chipped in',
              value:
                state.contributorCount === 0
                  ? 'Nobody yet'
                  : `${state.contributorCount} ${state.contributorCount === 1 ? 'person' : 'people'}`,
            },
            ...(view.myAmount > BigInt(0) ? [{ label: 'Your part', value: amountIn(coin, view.myAmount) }] : []),
            ...(state.requiresAttestation ? [{ label: 'To chip in', value: 'Verification required' }] : []),
            {
              label: 'Receiver',
              value: role.isReceiver ? (
                'You'
              ) : (
                <span className="inline-flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
                  <span dir="ltr">{receiver}</span>
                  <Button tone="quiet" size="sm" onClick={copyReceiver} aria-label="Copy the receiver's full address">
                    Copy
                  </Button>
                </span>
              ),
              note: cancelled || released ? undefined : "Fixed when the goal was opened. This can't be changed.",
            },
            {
              label: 'Opened by',
              value: role.isOpener ? 'You' : role.receiverOpenedIt ? 'The receiver' : <span dir="ltr">{shortAddress(state.admin)}</span>,
            },
          ]}
        />
      </Section>

      {/* Once the goal is reached it can no longer be cancelled, so there is nothing to explain. */}
      {!released && !reached ? (
        <Section title={cancelled ? 'What cancelled means' : 'If it is cancelled'}>
          <p className="max-w-prose text-base leading-relaxed text-soot">
            {cancelled
              ? 'Nobody can chip in any more and the pot will not be paid out. Everyone who paid in can take their money back, whenever they like.'
              : 'Everyone who chipped in will be able to take their money back, and nobody can chip in again.'}
          </p>
          {!cancelled ? (
            <p className="mt-2 max-w-prose text-base leading-relaxed text-soot-2">
              {role.isOpener
                ? 'Only you can cancel this goal, and only before it is reached.'
                : 'Only the person who opened this goal can cancel it, and only before it is reached.'}
            </p>
          ) : null}
          {/* Organizer / deadline controls */}
          {(view.canCancelAdmin || view.canCancelDeadline) && !view.canRefund && !deadlineRefunds && !cancelNow ? (
            <div className="mt-4 flex flex-wrap gap-2">
              {view.canCancelAdmin ? (
                <Button tone="quiet" onClick={() => setConfirmingCancel(true)} disabled={busy}>
                  Cancel goal and open refunds
                </Button>
              ) : null}
              {view.canCancelDeadline && !view.canCancelAdmin ? (
                <Button tone="quiet" onClick={onCancelDeadline} disabled={busy}>
                  Open refunds
                </Button>
              ) : null}
            </div>
          ) : null}
        </Section>
      ) : null}

      {/* The receiver can add to their own pot (the contract allows it), but it is not their next step. */}
      {chipIn && role.isReceiver ? (
        <More id="chip-in" summary="Add to your own pot">
          {chipIn}
        </More>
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
