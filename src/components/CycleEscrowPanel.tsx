import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'react-hot-toast';
import {
  buildAdvanceCircleAfterClaimTx,
  buildCancelUnfinalizedEscrowForRecoveryTx,
  buildCancelUnfinalizedEscrowTx,
  buildContributeWithAutoCoinTx,
  buildFinalizeAndRedeemTx,
  buildFinalizeAndRedeemWithAttestationTx,
  buildOpenCycleTx,
  buildRedeemClaimTx,
  buildRefundExpiredClaimTx,
} from '@/services/cycle-escrow-service';
import {
  cancelAvailableAtMs,
  findRecipientClaim,
  resolveCancelRoundRoute,
  resolveCollectRoute,
  resolveEscrowStage,
  resolveExpiredClaimRefundAccess,
  type EscrowStage,
} from '@/lib/cycle-escrow-collect';
import { readChainClockMs } from '@/lib/chain-clock';
import { readCircleRecoveryStopped } from '@/lib/circle-recovery-state';
import { preparePaymentCoin } from '@/lib/payment-coin-builder';
import { signerPauseReason, useZkLoginSigner, type SponsorRequest } from '@/hooks/useZkLoginSigner';
import type { TransactionBuilder } from '@/lib/zklogin-client-signer';
import {
  cancelStalledRoundSponsorRequest,
  escrowSponsorRequest,
  openRoundSponsorRequest,
  payShareSponsorRequest,
} from '@/lib/round-sponsorship';
import { assertTransactionSucceeded, isOnChainFailure } from '@/lib/tx-effects-status';
import { useTranslation } from '@/hooks/useTranslation';
import { textLocaleFor } from '@/lib/i18n';
import { COMPLETED_PARTS_PROBE_KEY, completedRoundSentence } from '@/lib/completed-round-sentence';
import {
  pressWithBusy,
  SIGN_IN_AGAIN_KEYS,
  SIGN_IN_AS_THIS_ACCOUNT_KEYS,
  type MoneyButton,
} from '@/lib/money-press';
import {
  findCurrentCycleEscrow,
  listContributors,
  potBaseUnits,
  readCircleRotationPointer,
  readCycleEscrowState,
  type CycleEscrowLiveState,
  type CycleEscrowSummary,
} from '@/lib/cycle-escrow-discovery';
import {
  completedRoundCopyKey,
  resolveNextRoundAction,
  type CircleRotationPointer,
} from '@/lib/cycle-round-progression';
import { roundNumber } from '@/lib/round-number';
import { roundReadRetryDelayMs } from '@/lib/round-read-retry';
import { resolveRoundMemberStatus, type RoundMemberStatus } from '@/lib/round-member-status';
import {
  beginOpenRound,
  classifyOpenRoundError,
  IDLE_OPEN_ROUND_LOCK,
  isOpenRoundLocked,
  OPEN_ROUND_CONFIRM_POLL_MS,
  openRoundResolved,
  settleOpenRoundLock,
  type ObservedRound,
  type OpenRoundLock,
} from '@/lib/cycle-open-round-lock';
import { getNetworkConfig, getPackageIdForNetwork } from '@/services/network-config';
import { insufficientBalanceUserMessage, moveAbortUserMessage } from '@/lib/user-error-messages';
import { checkPayShortfall } from '@/lib/pay-shortfall';
import { readBalance } from '@/lib/reading-sui-client';
import { getPooledSuiClient } from '@/services/sui-rpc-failover';
import type { NetworkType } from '@/services/whatsapp-registry-service';
import {
  findFreshestAttestation,
  isComplianceGateEnabled,
  requireComplianceConfigId,
} from '@/lib/compliance-gate';
import {
  isEscrowRoundGuardEnabled,
  isFinalizedEscrowCollectEnabled,
  isTimedEscrowEntriesEnabled,
} from '@/config/feature-flags';
import type { SettlementCoin } from '@/lib/circle-settlement';
import {
  escrowExitCoinType,
  escrowPayCoin,
  formatEscrowAmount,
  resolveEscrowCoin,
  resolveOpenRoundCoin,
} from '@/lib/escrow-coin';
import type { SupportedCoin } from '@/lib/supported-coins';
import VerificationRequiredModal from '@/components/VerificationRequiredModal';
import PayoutCelebration from '@/components/PayoutCelebration';
import {
  preflightSanctionsCheck,
  SANCTIONS_BLOCKED_MESSAGE,
} from '@/lib/sanctions-preflight';
import {
  loadWhatsAppLinkNotice,
  type WhatsAppLinkNotice,
} from '@/lib/whatsapp-link-notice';
import { COLLECT_ANCHOR } from '@/lib/circle-primary-action';
import {
  progressRingCount,
  roundCopyKey,
  shareTileLabel,
  whoseTurnLabel,
} from '@/lib/round-panel-labels';

interface CycleEscrowPanelProps {
  circleId: string;
  network: NetworkType;
  /**
   * The coin a NEW round opens in: the circle's SUI/USDC mode
   * (resolveCircleSettlementCoin). Nothing else. Every call on a round that
   * already exists, and every amount shown for it, uses that round's own
   * coin from its escrow snapshot (src/lib/escrow-coin.ts), because the
   * admin can change the mode between laps.
   */
  openCoin: SettlementCoin;
  /** Optional human label for the circle, used in the header. */
  circleName?: string;
  /** True when the signed-in user is the admin. */
  isAdmin: boolean;
  /**
   * Optional map of `address → display name` so the UI can show
   * "It's Aminata's turn this round" instead of a raw 0x address.
   */
  memberNames?: Record<string, string>;
  /**
   * The circle's admin address. Names come from join requests, and the
   * admin who created the circle never files one, so without this their
   * rows and sentences fall back to a raw 0x address. With it they read
   * "The organizer" (escrow.whoseTurn.organizer).
   */
  adminAddress?: string | null;
  /**
   * The signed-in member's part in the round this panel shows (paid, due,
   * recipient, no round, …), read off the escrow. The page around the
   * panel shows it in its own payment status instead of reading the
   * legacy member row, which the escrow never writes.
   */
  onRoundStatusChange?: (status: RoundMemberStatus) => void;
  /**
   * The stage of the round this panel shows and that round's recipient, as
   * read off the escrow. Manage labels its member list with it: a recipient
   * whose collect window closed reads "Payout expired", not "Receiving
   * payout". Labels only; nothing signs from it.
   */
  onRoundStageChange?: (round: { stage: EscrowStage; recipient: string | null }) => void;
  /**
   * The circle-wide number of the round the panel shows (round-number.ts),
   * null until it can be placed: the manage page's "What's next" card names
   * the round with it, and says "this round" while it is null.
   */
  onRoundLabelChange?: (roundNo: number | null) => void;
  /**
   * The signed-in member's address as the page knows it. The status above
   * falls back to it when the zkLogin signer is not loaded (a new tab drops
   * it while the login itself stands), so a member who paid still reads
   * "Contributed" there rather than "Couldn't check".
   */
  viewerAddress?: string | null;
  /**
   * Called once a transaction this panel signed (pay, collect, open, send
   * back, advance) has landed and the panel has re-read its round. The page
   * re-reads the circle with it: a collect that ends a lap pauses the
   * circle, and the page's own tags, tiles and Resume control come from the
   * circle, not from this panel. Keep that refresh quiet: a full reload
   * unmounts this panel and closes its payout celebration.
   */
  onTransactionSettled?: () => void;
  /**
   * Render the admin-only "Open this round" button. Members never see
   * this; admins use it from the manage page. Default false so the
   * member-facing contribute page stays clean.
   */
  showAdminOpenButton?: boolean;
  /**
   * True when the underlying circle is active (all security deposits
   * paid). When false, the admin "Open this round" button is disabled
   * and we explain that deposits must be in first.
   */
  circleIsActive?: boolean;
  /**
   * When true, once the panel detects that the circle is active and no
   * round is open yet, it auto-fires the admin "Open this round" call
   * exactly once. Use this to chain "Activate Circle → Open first round"
   * from the manage page so the admin doesn't have to click twice.
   * The parent should clear the flag after firing via `onAutoOpenFired`.
   */
  autoOpenWhenReady?: boolean;
  /** Callback fired once the panel kicks off an auto-open. */
  onAutoOpenFired?: () => void;
  /**
   * The circle has ended (stopped or closed). Its last round, once collected
   * or sent back, or when none was opened, is history: render nothing. A
   * round that still has something to collect or send back stays, and so
   * does a round that could not be read. The panel keeps reading and
   * reporting its status either way.
   */
  hideSettledRound?: boolean;
  /**
   * Opens the page's Add funds guide. When Pay finds the wallet short of the
   * share, the line saying how much is missing offers it as a button.
   */
  onAddFunds?: () => void;
}

function shortenAddress(addr: string | null | undefined): string {
  if (!addr) return '—';
  const lower = addr.toLowerCase();
  return lower.length > 14 ? `${lower.slice(0, 8)}…${lower.slice(-4)}` : lower;
}

function explain(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

export function CycleEscrowPanel({
  circleId,
  network,
  openCoin,
  circleName,
  isAdmin,
  memberNames,
  adminAddress,
  onRoundStatusChange,
  onRoundStageChange,
  onRoundLabelChange,
  viewerAddress,
  onTransactionSettled,
  showAdminOpenButton = false,
  circleIsActive = true,
  autoOpenWhenReady = false,
  onAutoOpenFired,
  hideSettledRound = false,
  onAddFunds,
}: CycleEscrowPanelProps) {
  const { isReady, userAddress, recheckSigner, signAndExecute } = useZkLoginSigner();
  // 'other-account': this tab's signer is someone else's (a sign-in in another
  // tab). The hook then reports the account the page shows as `userAddress`,
  // so the status below describes the person the header names, and nothing
  // signs until this tab signs in again (src/lib/signer-account.ts).
  const signerPause = signerPauseReason({ isReady, userAddress });
  const { t, locale } = useTranslation();
  const [summary, setSummary] = useState<CycleEscrowSummary | null>(null);
  const [liveState, setLiveState] = useState<CycleEscrowLiveState | null>(null);
  const [contributors, setContributors] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  // Distinguishes "could not read this round" from "no round yet". Without
  // it a rate-limited lookup renders as a confident (and wrong) statement
  // that the admin has not opened the round.
  const [loadError, setLoadError] = useState(false);
  // Failed reads in a row, for the automatic retry (round-read-retry.ts).
  // Any read that succeeds resets it.
  const failedReadsRef = useRef(0);
  const [busy, setBusy] = useState<null | 'pay' | 'claim' | 'advance' | 'refund' | 'cancel'>(
    null,
  );
  // What Pay found missing from the wallet (base units of the round's coin),
  // keyed to its escrow so a later round never inherits it. Cleared by the
  // next press, which checks again.
  const [payShortfall, setPayShortfall] = useState<{ escrowId: string; missing: string } | null>(null);
  // Why the last Collect on a finalized round did not sign, keyed to its
  // escrow so a later round never inherits it. `unreadable` is a failed
  // lookup (retry); `missing` means the claim is not in this wallet.
  const [collectIssue, setCollectIssue] = useState<{
    escrowId: string;
    kind: 'unreadable' | 'missing';
  } | null>(null);
  // The chain's own clock, read only while a deadline can apply — a
  // finalized round sitting uncollected (its claim window) or an open round
  // with shares in it but not full (its cancel window) — so both are judged
  // the way the contract judges them. Null is "not read" or "unreadable",
  // and never closes or opens a window.
  const [chainNowMs, setChainNowMs] = useState<number | null>(null);
  // Whether the circle's recovery vote has executed (circle-recovery-state.ts),
  // read in the same open-and-partly-paid state: a stopped circle's round can
  // be cancelled with no grace wait. Null is unknown and leaves the time rule.
  const [circleStopped, setCircleStopped] = useState<boolean | null>(null);
  // The one in-flight flag for every control that opens a round. Held past
  // the transaction's resolution until discovery shows the new escrow (or
  // a bounded timeout) — see cycle-open-round-lock.ts for the incident
  // this closes. The ref mirrors the state so a click handler can check
  // the CURRENT lock, not the one rendered when it was created.
  const [openLock, setOpenLock] = useState<OpenRoundLock>(IDLE_OPEN_ROUND_LOCK);
  const openLockRef = useRef<OpenRoundLock>(IDLE_OPEN_ROUND_LOCK);
  // The page's latest callback, read when a transaction settles, so the
  // signing handlers need not be rebuilt whenever the page re-renders.
  const onTransactionSettledRef = useRef(onTransactionSettled);
  onTransactionSettledRef.current = onTransactionSettled;
  // Bumped after every refresh, successful or not, so the confirm-poll
  // effect re-evaluates even when a re-read leaves the summary identical
  // (null again, most often) and React skips the re-render.
  const [refreshSeq, setRefreshSeq] = useState(0);
  // The payout moment (PayoutCelebration). Set once per successful claim,
  // keyed by the claim digest so a re-render or refresh never re-fires it.
  const [celebration, setCelebration] = useState<{
    digest: string;
    amount: string;
    roundNo: number | null;
  } | null>(null);
  // Gated round + no attestation on the caller's wallet: explain the
  // verification requirement instead of a dead-end error toast.
  const [showVerificationRequired, setShowVerificationRequired] = useState(false);
  // Admin-only: set when the circle has no WhatsApp number linked, or only a
  // group that nothing can message. Members never get a notice, because
  // nothing they can do changes what WhatsApp sends them; see
  // src/lib/whatsapp-link-notice.ts.
  const [whatsAppNotice, setWhatsAppNotice] = useState<WhatsAppLinkNotice | null>(null);
  // Where the circle's rotation pointer stands. Only read once a round has
  // been claimed, because that is the only stage whose next action depends
  // on it — see `nextRound` below. Null covers both "not needed yet" and
  // "the read failed", which resolveNextRoundAction treats as unknown
  // rather than guessing.
  const [rotationPointer, setRotationPointer] = useState<CircleRotationPointer | null>(null);

  const rpcClient = useMemo(
    () => getPooledSuiClient({ network, rpcUrl: getNetworkConfig(network).rpcUrl }),
    [network],
  );

  const refresh = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const found = await findCurrentCycleEscrow(network, circleId, { client: rpcClient });
      setSummary(found);
      if (found) {
        const state = await readCycleEscrowState(found.escrowId, network, rpcClient);
        setLiveState(state);
        const paidList = await listContributors(found.escrowId, network, rpcClient);
        setContributors(paidList);
        // A settled round is the one stage where the escrow alone cannot say
        // what happens next: the circle may have rotated on (open the next
        // round) or stalled (run the recovery advance). Kept out of the hot
        // path — an in-progress round never needs this extra read.
        if (state?.claimed) {
          try {
            setRotationPointer(await readCircleRotationPointer(circleId, network, rpcClient));
          } catch (pointerErr) {
            // Scoped catch on purpose: a pointer read that fails must not
            // blank the whole panel, and it must not be mistaken for a
            // rotation state either. Null → "unknown", which offers no
            // control rather than a wrong one.
            console.warn('[CycleEscrowPanel] rotation pointer read failed', pointerErr);
            setRotationPointer(null);
          }
        } else {
          setRotationPointer(null);
        }
        // Two deadlines are chain-clock questions (chain-clock.ts), asked
        // only in the states they can apply to: the claim window of a
        // finalized, uncollected round, and the cancel window of an open
        // round that has shares in it but is not full. A full pot waits on
        // its recipient and an empty one has nothing to cancel (abort 225),
        // so neither reads the clock.
        const awaitingRecipient =
          !!state && state.finalized && !state.claimed && !state.refunded;
        const partlyPaidOpen =
          !!state &&
          !state.finalized &&
          !state.refunded &&
          state.contributorsSoFar > 0 &&
          !(state.requiredContributors > 0 && state.contributorsSoFar >= state.requiredContributors);
        setChainNowMs(
          awaitingRecipient || partlyPaidOpen ? await readChainClockMs(rpcClient) : null,
        );
        // A circle stopped by its recovery vote lets that same round be
        // cancelled with no grace wait (circle-recovery-state.ts). Read for
        // the one state it changes; null (unread) leaves the time rule.
        setCircleStopped(
          partlyPaidOpen ? await readCircleRecoveryStopped(circleId, network, rpcClient) : null,
        );
      } else {
        setLiveState(null);
        setContributors([]);
        setRotationPointer(null);
        setChainNowMs(null);
        setCircleStopped(null);
      }
      failedReadsRef.current = 0;
    } catch (err) {
      console.warn('[CycleEscrowPanel] refresh failed', err);
      failedReadsRef.current += 1;
      // Say so, rather than falling through to the "not open yet" copy.
      setLoadError(true);
      setSummary(null);
      setLiveState(null);
      setContributors([]);
      setRotationPointer(null);
      setChainNowMs(null);
      setCircleStopped(null);
    } finally {
      setLoading(false);
      setRefreshSeq((n) => n + 1);
    }
  }, [circleId, network, rpcClient]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // A read that failed tries again by itself, so a short RPC cooldown clears
  // without anyone pressing Refresh status (round-read-retry.ts). An open
  // that is confirming re-reads on its own schedule below; not twice.
  useEffect(() => {
    if (!loadError || loading || openLock.kind === 'confirming') return;
    const delay = roundReadRetryDelayMs(failedReadsRef.current);
    if (delay === null) return;
    const timer = setTimeout(() => {
      void refresh();
    }, delay);
    return () => clearTimeout(timer);
  }, [loadError, loading, openLock.kind, refreshSeq, refresh]);

  // Best-effort and off the hot path: the panel never waits on the probe,
  // and a failed one just leaves the notice hidden.
  useEffect(() => {
    let cancelled = false;
    void loadWhatsAppLinkNotice({ circleId, network, isAdmin }).then((notice) => {
      if (!cancelled) setWhatsAppNotice(notice);
    });
    return () => {
      cancelled = true;
    };
  }, [circleId, network, isAdmin]);

  const recipient = liveState?.recipient ?? summary?.recipient ?? null;
  const contributionAmountBase = liveState?.contributionAmount ?? summary?.contributionAmount ?? '0';
  const totalRequired = liveState?.requiredContributors ?? summary?.requiredContributors ?? 0;
  const paidSoFar = liveState?.contributorsSoFar ?? contributors.length;
  const userHasPaid =
    !!userAddress &&
    contributors.some((c) => c.toLowerCase() === userAddress.toLowerCase());
  const isUserRecipient =
    !!userAddress && !!recipient && userAddress.toLowerCase() === recipient.toLowerCase();

  // The circle-wide round number (round-number.ts). The snapshot's cycle_no
  // counts laps, so every round of a lap used to share one number. Its
  // member list arrives with the live state; until then, and if it cannot
  // be placed, no number is shown rather than a wrong one: the header and
  // every sentence that names the round say "this round" instead
  // (roundCopyKey), never "round —".
  const roundLabel: number | null = useMemo(
    () =>
      roundNumber({
        cycleNo: liveState?.cycleNo ?? summary?.cycleNo,
        recipient,
        members: liveState?.members,
      }),
    [liveState?.cycleNo, summary?.cycleNo, recipient, liveState?.members],
  );

  // Join-request name, else "The organizer" for the admin's address (as the
  // "Whose turn it is" tile says), else the short address. The organizer
  // never files a join request, so no name is stored for them.
  const nameFor = useCallback(
    (addr: string): string => {
      const name = memberNames?.[addr.toLowerCase()] ?? memberNames?.[addr];
      if (name) return name;
      if (adminAddress && adminAddress.toLowerCase() === addr.toLowerCase()) {
        return t('escrow.whoseTurn.organizer');
      }
      return shortenAddress(addr);
    },
    [memberNames, adminAddress, t],
  );

  const stage: EscrowStage = useMemo(
    () =>
      resolveEscrowStage({
        loading,
        state: summary ? liveState : null,
        paidSoFar,
        totalRequired,
        chainNowMs,
        circleStopped,
      }),
    [loading, summary, liveState, paidSoFar, totalRequired, chainNowMs, circleStopped],
  );

  // The viewer's own part in this round, for the page around the panel
  // (round-member-status.ts). Without any signed-in address there is no
  // viewer to place, which is unknown rather than "your share is due".
  const statusViewer = (userAddress ?? viewerAddress ?? '').toLowerCase();
  const roundMemberStatus: RoundMemberStatus = useMemo(() => {
    if (!statusViewer) return stage === 'loading' ? 'checking' : 'unknown';
    const members = liveState?.members;
    return resolveRoundMemberStatus({
      stage,
      loadError,
      userHasPaid: contributors.some((c) => c.toLowerCase() === statusViewer),
      isUserRecipient: !!recipient && recipient.toLowerCase() === statusViewer,
      isRoundMember:
        members && members.length > 0
          ? members.some((m) => m.toLowerCase() === statusViewer)
          : null,
    });
  }, [stage, loadError, contributors, recipient, liveState?.members, statusViewer]);

  useEffect(() => {
    onRoundStatusChange?.(roundMemberStatus);
  }, [roundMemberStatus, onRoundStatusChange]);

  useEffect(() => {
    onRoundStageChange?.({ stage, recipient });
  }, [stage, recipient, onRoundStageChange]);

  useEffect(() => {
    onRoundLabelChange?.(roundLabel);
  }, [roundLabel, onRoundLabelChange]);

  // Who may send an expired round's contributions back: every member of the
  // round, the admin included, never only the admin. An unreadable member
  // list is 'unknown', which neither offers nor silently hides the control.
  const refundAccess = useMemo(
    () =>
      resolveExpiredClaimRefundAccess({
        userAddress,
        isAdmin,
        members: liveState?.members,
        contributors,
      }),
    [userAddress, isAdmin, liveState?.members, contributors],
  );

  // The day the claim window closed, in the reader's locale. Only formats
  // the recorded expiry; whether it has passed is the chain clock's call.
  const claimClosedOn = useMemo(() => {
    const ms = liveState?.claimExpiresAtMs ?? 0;
    if (!ms) return '—';
    try {
      return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(ms));
    } catch {
      return new Date(ms).toISOString().slice(0, 10);
    }
  }, [liveState?.claimExpiresAtMs, locale]);

  // When the cancel became possible: the snapshot due date plus the
  // contract's 7-day grace, in the reader's locale. Only formats the sum;
  // whether it has passed is the chain clock's call (cancelWindowOpen).
  const cancelAvailableOn = useMemo(() => {
    const ms = cancelAvailableAtMs({ dueAtMs: liveState?.dueAtMs ?? 0 });
    if (!ms) return '—';
    try {
      return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(
        new Date(ms),
      );
    } catch {
      return new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
    }
  }, [liveState?.dueAtMs, locale]);

  // What a settled round can do next. Only meaningful in the `completed`
  // stage; everywhere else the escrow itself already says what happens.
  const nextRound = useMemo(
    () =>
      resolveNextRoundAction({
        escrowRecipient: liveState?.recipient ?? null,
        escrowCycleNo: liveState?.cycleNo ?? 0,
        pointer: rotationPointer,
      }),
    [liveState?.recipient, liveState?.cycleNo, rotationPointer],
  );

  // The admin's round controls, gated exactly like the `no-round-open`
  // open button so the two agree about who may drive a round.
  const showAdminRoundControls = isAdmin && showAdminOpenButton;

  // Every control that opens a round shares this gate and this label, so no
  // two of them can be enabled at once — the 2026-08-30 duplicate open came
  // from two controls with two separate ideas of "in flight". A failed read
  // is not "no round": while loadError is set the round may already be open
  // (the escrow.loadFailed notice says so), so no open control is offered.
  const openControlDisabled = !isReady || isOpenRoundLocked(openLock) || !circleIsActive || loadError;
  const openControlLabel = (idleLabel: string): string =>
    openLock.kind === 'submitting'
      ? t('escrow.openingRound')
      : openLock.kind === 'confirming'
        ? t('escrow.confirmingRound')
        : idleLabel;

  const recipientLabel = useMemo(
    () => (recipient ? nameFor(recipient) : '—'),
    [recipient, nameFor],
  );

  // The first two tiles, for the viewer the page knows (round-panel-labels.ts):
  // the recipient pays nothing into their own round, and "whose turn" names
  // them as "You", a member by name, or the organizer in plain words.
  const viewerIsRecipient = !!recipient && !!statusViewer && recipient.toLowerCase() === statusViewer;
  const whoseTurnText = useMemo(() => {
    const label = whoseTurnLabel({ recipient, viewer: statusViewer || null, memberNames, adminAddress });
    switch (label.kind) {
      case 'unknown':
        return '—';
      case 'you':
        return t('escrow.whoseTurn.you');
      case 'name':
        return label.name;
      case 'organizer':
        return t('escrow.whoseTurn.organizer');
      case 'address':
        return shortenAddress(label.address);
    }
  }, [recipient, statusViewer, memberNames, adminAddress, t]);
  const shareTile = shareTileLabel({ viewerIsRecipient, stage });

  // Beside a money button this tab cannot sign for: the button stays off,
  // but it says why instead of only dimming (money-press.ts).
  const signInAgainLine = (button: MoneyButton) =>
    !isReady ? (
      signerPause === 'other-account' ? (
        <p className="text-xs font-medium text-amber-800" data-testid={`sign-in-as-this-account-${button}`}>
          {t(SIGN_IN_AS_THIS_ACCOUNT_KEYS[button])}
        </p>
      ) : (
        <p className="text-xs font-medium text-amber-800" data-testid={`sign-in-again-${button}`}>
          {t(SIGN_IN_AGAIN_KEYS[button])}
        </p>
      )
    ) : null;

  // A settled round's sentence, for its reader (completed-round-sentence.ts):
  // "You collected the payout", and "You can open the next round" for the
  // organizer. A language without the parts keeps its whole sentence.
  const viewerIsOrganizer = !!statusViewer && !!adminAddress && adminAddress.toLowerCase() === statusViewer;
  const completedSentence =
    textLocaleFor(COMPLETED_PARTS_PROBE_KEY, locale) === locale
      ? completedRoundSentence(t, {
          action: nextRound.action,
          roundNo: roundLabel,
          recipientLabel,
          viewerIsRecipient,
          viewerIsOrganizer,
        })
      : t(roundCopyKey(completedRoundCopyKey(nextRound.action), roundLabel), {
          round: roundLabel ?? '',
          recipient: recipientLabel,
        });

  const progressLabel = useMemo(() => {
    if (!summary || totalRequired === 0) return '';
    return t('escrow.progressLabel', { paid: paidSoFar, required: totalRequired });
  }, [summary, paidSoFar, totalRequired, t]);

  // The ring's centre reads "1 of 2 paid", never "50% complete".
  const ringCount = progressRingCount(paidSoFar, totalRequired);

  const progressPercentage = useMemo(() => {
    if (totalRequired <= 0) return 0;
    return Math.min(100, Math.round((paidSoFar / totalRequired) * 100));
  }, [paidSoFar, totalRequired]);

  // Per-member rows for the progress ring + status pills. We prefer the
  // full rotation list from the frozen snapshot (includes the recipient);
  // if it isn't available yet we reconstruct an approximate list from the
  // recipient + everyone who has paid so far.
  const memberRows = useMemo(() => {
    const recipientLower = recipient?.toLowerCase() ?? null;
    const paid = new Set(contributors.map((c) => c.toLowerCase()));
    const source =
      liveState?.members && liveState.members.length > 0
        ? liveState.members
        : recipient
          ? [recipient, ...contributors.filter((c) => c.toLowerCase() !== recipientLower)]
          : contributors;
    return source.map((addr) => {
      const lower = addr.toLowerCase();
      const isRecipient = !!recipientLower && lower === recipientLower;
      const hasContributed = paid.has(lower);
      return {
        addr,
        // The reader's own row says "You", as the "Whose turn it is" tile does.
        label: statusViewer && lower === statusViewer ? t('escrow.whoseTurn.you') : nameFor(addr),
        isRecipient,
        hasContributed,
      };
    });
  }, [liveState?.members, contributors, recipient, nameFor, statusViewer, t]);

  // Who still owes this round's share, named for the stalled notice. The
  // recipient pays nothing in, so they are never listed.
  const unpaidMembersLabel = useMemo(() => {
    const names = memberRows
      .filter((member) => !member.isRecipient && !member.hasContributed)
      .map((member) => member.label);
    return names.length > 0 ? names.join(', ') : null;
  }, [memberRows]);

  // The round's own coin, read from its escrow snapshot. Not the circle's
  // current mode: that only decides what a NEW round opens in.
  const escrowCoin = useMemo(
    () => resolveEscrowCoin(liveState, summary, network),
    [liveState, summary, network],
  );
  // Paying in needs a supported coin. Getting money out (collect, send the
  // contributions back, advance after a collect) is built with the escrow's
  // own type whenever it was read, supported or not: our coin list never
  // blocks a way out. Only an unreadable type refuses, since no call can be
  // built without it.
  const payCoin = escrowPayCoin(escrowCoin);
  const exitCoinType = escrowExitCoinType(escrowCoin);
  const unsupportedCoinLabel = t('coin.unsupported');
  const escrowCoinNoticeKey =
    escrowCoin?.kind === 'unsupported' ? 'escrow.coin.unsupported' : 'escrow.coin.unreadable';
  const requirePayCoin = useCallback((): SupportedCoin | null => {
    if (!payCoin) toast.error(t(escrowCoinNoticeKey));
    return payCoin;
  }, [payCoin, escrowCoinNoticeKey, t]);
  const requireExitCoinType = useCallback((): string | null => {
    if (!exitCoinType) toast.error(t('escrow.coin.unreadable'));
    return exitCoinType;
  }, [exitCoinType, t]);
  const friendlyAmount = formatEscrowAmount(contributionAmountBase, escrowCoin, unsupportedCoinLabel);
  // The whole pot, which is what a collect pays out. Taken from the state
  // read before the claim, which drains the balance.
  const potBase = useMemo(() => (liveState ? potBaseUnits(liveState) : '0'), [liveState]);

  // Opened from a "Collect" button (circle-primary-action.ts): once the
  // round reads as ready for this member to collect, bring its Collect
  // button into view. Once per visit, and only for the recipient.
  const collectRowRef = useRef<HTMLDivElement | null>(null);
  const broughtCollectIntoView = useRef(false);
  const collectIsOffered = isUserRecipient && stage === 'full-waiting-for-claim';
  useEffect(() => {
    if (!collectIsOffered || broughtCollectIntoView.current) return;
    if (typeof window === 'undefined' || window.location.hash !== `#${COLLECT_ANCHOR}`) return;
    broughtCollectIntoView.current = true;
    collectRowRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [collectIsOffered]);

  const runWithSigner = useCallback(
    async (
      action: 'pay' | 'claim' | 'advance' | 'refund' | 'cancel',
      build: TransactionBuilder,
      gasBudget: number,
      // The sponsor pays the network fee when the circle's plan covers it;
      // any decline signs with the member's own gas (round-sponsorship.ts).
      sponsor?: SponsorRequest,
    ) => {
      // The signer as it is now: the rendered isReady can be stale.
      if (!recheckSigner()) {
        toast.error(t('toast.signInAgain'));
        return;
      }
      setBusy(action);
      try {
        const result = await signAndExecute({ build, gasBudget }, { sponsor });
        // Landed is not succeeded: a refused transaction still has a digest.
        assertTransactionSucceeded(result);
        toast.success(
          action === 'pay'
            ? t('toast.sharePaid')
            : action === 'advance'
              ? 'Cycle advanced to the next recipient.'
              : action === 'refund'
                ? t('toast.contributionsSentBack')
                : action === 'cancel'
                  ? t('toast.roundCancelled')
                  : t('toast.payoutSent'),
        );
        // No celebration figure for a coin the app does not support: it shows
        // no amounts for one.
        if (action === 'claim' && escrowCoin?.kind === 'supported') {
          // The member just collected their own turn: open the payout
          // moment with the pot they received. friendlyAmount (one member's
          // share) is only the fallback for a pot that could not be read.
          setCelebration({
            digest: result.digest,
            amount:
              potBase !== '0'
                ? formatEscrowAmount(potBase, escrowCoin, unsupportedCoinLabel)
                : friendlyAmount,
            roundNo: roundLabel,
          });
        }
        // Wait for the fullnode to finish indexing this tx so the
        // follow-up reads see fresh state. Without this, refresh() can
        // hit stale data and the pot counter doesn't move until the
        // user manually refreshes.
        try {
          await rpcClient.waitForTransaction({
            digest: result.digest,
            options: { showEffects: false },
            timeout: 15_000,
          });
        } catch (waitErr) {
          console.warn('[CycleEscrowPanel] waitForTransaction timed out', waitErr);
        }
        await refresh();
        onTransactionSettledRef.current?.();
        // Belt-and-braces: a second refresh after a short pause covers
        // the case where one RPC indexes faster than another in the
        // failover pool.
        setTimeout(() => {
          void refresh();
        }, 1500);
      } catch (err) {
        // A shortfall names the coin type and, from the SDK, the member's
        // address: it gets the plain line instead (user-error-messages.ts).
        toast.error(
          moveAbortUserMessage(err) ??
            insufficientBalanceUserMessage(err) ??
            t('toast.genericError', { error: explain(err) }),
        );
        // The chain refused it, so what this panel showed was likely stale
        // (someone else paid, collected or refunded first): re-read it.
        if (isOnChainFailure(err)) void refresh();
      } finally {
        setBusy(null);
      }
    },
    [
      recheckSigner,
      signAndExecute,
      refresh,
      rpcClient,
      t,
      friendlyAmount,
      roundLabel,
      potBase,
      escrowCoin,
      unsupportedCoinLabel,
    ],
  );

  const updateOpenLock = useCallback((next: OpenRoundLock) => {
    openLockRef.current = next;
    setOpenLock(next);
  }, []);

  // The latest loadError for onStartRound's re-check after its awaits: a
  // refresh can fail while the sanctions or compliance reads are in flight,
  // and the callback's own `loadError` is the value from before they began.
  const loadErrorRef = useRef(loadError);
  useEffect(() => {
    loadErrorRef.current = loadError;
  }, [loadError]);

  // Every open control funnels through here. The open does NOT go through
  // runWithSigner: its busy flag clears when the transaction resolves, and
  // that is exactly the window the duplicate open slipped through.
  const onStartRound = useCallback(async () => {
    // The ref, not the rendered value: two clicks inside one render must
    // not both get past this line.
    if (isOpenRoundLocked(openLockRef.current)) return;
    // A failed read is not "no round": the round may already be open. Refuse
    // without taking the lock, so the controls come back as soon as a later
    // read succeeds.
    if (loadError) {
      toast.error(t('escrow.loadFailed'));
      return;
    }
    // The signer as it is now: the rendered isReady can be stale.
    if (!recheckSigner()) {
      toast.error(t('toast.signInAgain'));
      return;
    }
    // A new round opens in the circle's mode, which must be SUI or this
    // network's USDC. USDC opens through `open_cycle_stable`, which derives
    // the share from the circle's USD value at USDC's decimals.
    const open = resolveOpenRoundCoin(openCoin.coinType, network);
    if (!open) {
      toast.error(t('escrow.coin.openUnconfigured'));
      return;
    }
    // Escrow opens sign client-side (straight to RPC), so the server
    // choke points never see this flow — courtesy OFAC preflight; the
    // server screens stay authoritative (docs/sanctions-program.md).
    if (userAddress && (await preflightSanctionsCheck(userAddress))) {
      toast.error(SANCTIONS_BLOCKED_MESSAGE);
      return;
    }
    // Compliance gating is an ops lever, not a per-circle admin control:
    // OFF unless NEXT_PUBLIC_COMPLIANCE_GATE_ENABLED is set (a corridor
    // that demands KYC). No user-facing toggle — for the CEX/DEX-funded,
    // no-KYC launch, admins never opt a circle into verification
    // (docs/compliance-roadmap-cex-dex-non-kyc.md §0).
    const gated = isComplianceGateEnabled();
    // The gated entrypoints need the shared ComplianceConfig object as an
    // argument. Resolve it up front and abort with a readable message if
    // it can't be found — sending the call without it aborts on-chain
    // with an unfriendly "Incorrect number of arguments".
    let complianceConfigId: string | undefined;
    if (gated) {
      const config = await requireComplianceConfigId(network);
      if ('error' in config) {
        toast.error(config.error);
        return;
      }
      complianceConfigId = config.id;
    }
    // The awaits above yielded; another control may have taken the lock.
    if (isOpenRoundLocked(openLockRef.current)) return;
    // ...and a refresh may have failed meanwhile: still not "no round".
    if (loadErrorRef.current) {
      toast.error(t('escrow.loadFailed'));
      return;
    }
    const priorEscrowId = summary?.escrowId ?? null;
    // A refunded escrow keeps its round pinned on chain once the
    // duplicate-open guard is published; the builder chains the release
    // ahead of the open (flag-gated on that publish, see the service).
    const releaseEscrowId = summary && liveState?.refunded ? summary.escrowId : undefined;
    // The release takes the refunded escrow's own coin, which can differ
    // from the open's when the mode changed since that round.
    const releaseCoinType = releaseEscrowId ? escrowExitCoinType(escrowCoin) : null;
    if (releaseEscrowId && isEscrowRoundGuardEnabled() && !releaseCoinType) {
      toast.error(t('escrow.coin.unreadable'));
      return;
    }
    const build = buildOpenCycleTx({
      network,
      circleId,
      coinType: open.coin.coinType,
      withComplianceGate: gated,
      complianceConfigId,
      stableDecimals: open.stableDecimals,
      releaseEscrowId,
      releaseCoinType: releaseCoinType ?? undefined,
      // Only the organizer reaches this open (the button renders for
      // isAdmin && showAdminOpenButton), so it restarts their away period.
      restartAwayPeriod: isAdmin,
    });
    const submitting = beginOpenRound(priorEscrowId);
    updateOpenLock(submitting);
    try {
      const result = await signAndExecute(
        { build, gasBudget: 80_000_000 },
        { sponsor: openRoundSponsorRequest(circleId, open.coin.coinType) },
      );
      // A refused open (abort 234 above all) lands with a digest too. Without
      // this the catch below never saw it: the toast said "opened" and the
      // lock waited out its timeout for a round that did not exist.
      assertTransactionSucceeded(result);
      toast.success(t('toast.roundOpened'));
      // Resolved is not confirmed: keep the lock until discovery shows the
      // new escrow (the confirm-poll effect below) or the timeout passes.
      updateOpenLock(openRoundResolved(submitting, result.digest, Date.now()));
      try {
        await rpcClient.waitForTransaction({
          digest: result.digest,
          options: { showEffects: false },
          timeout: 15_000,
        });
      } catch (waitErr) {
        console.warn('[CycleEscrowPanel] waitForTransaction timed out', waitErr);
      }
      await refresh();
      onTransactionSettledRef.current?.();
    } catch (err) {
      const refusal = classifyOpenRoundError(err);
      toast.error(
        refusal === 'round-already-open'
          ? t('escrow.roundAlreadyOpen')
          : moveAbortUserMessage(err) ?? t('toast.genericError', { error: explain(err) }),
      );
      updateOpenLock(IDLE_OPEN_ROUND_LOCK);
      // The chain refused because a round IS open (or its escrow is still
      // live): this panel's view is stale, so re-read it.
      if (refusal) void refresh();
    }
  }, [
    recheckSigner,
    loadError,
    userAddress,
    isAdmin,
    network,
    circleId,
    openCoin.coinType,
    escrowCoin,
    summary,
    liveState?.refunded,
    signAndExecute,
    rpcClient,
    refresh,
    updateOpenLock,
    t,
  ]);

  // Auto-chain: when the manage page sets `autoOpenWhenReady` after a
  // successful Activate Circle call, fire onStartRound exactly once as
  // soon as the panel sees the circle as active and no round open yet.
  useEffect(() => {
    if (!autoOpenWhenReady) return;
    if (!isAdmin || !showAdminOpenButton) return;
    if (!isReady || !circleIsActive) return;
    if (isOpenRoundLocked(openLock)) return;
    if (loading) return;
    // A failed read is not "no round": wait for the retry to answer.
    if (loadError) return;
    // Stage check: only when no round is currently open.
    if (summary || liveState) return;
    onAutoOpenFired?.();
    void onStartRound();
  }, [
    autoOpenWhenReady,
    isAdmin,
    showAdminOpenButton,
    isReady,
    circleIsActive,
    openLock,
    loading,
    loadError,
    summary,
    liveState,
    onAutoOpenFired,
    onStartRound,
  ]);

  // While an open is confirming, keep re-reading until discovery shows a
  // live escrow the panel did not know before the click, or the bounded
  // timeout hands the controls back with a warning.
  useEffect(() => {
    if (openLock.kind !== 'confirming' || loading) return;
    const observed: ObservedRound | null =
      summary && liveState
        ? {
            escrowId: summary.escrowId,
            finalized: liveState.finalized,
            claimed: liveState.claimed,
            refunded: liveState.refunded,
          }
        : null;
    const settled = settleOpenRoundLock(openLock, observed, Date.now());
    if (settled.outcome === 'confirmed') {
      updateOpenLock(settled.lock);
      return;
    }
    if (settled.outcome === 'timed-out') {
      updateOpenLock(settled.lock);
      toast(t('escrow.confirmTimedOut'));
      return;
    }
    const timer = setTimeout(() => {
      void refresh();
    }, OPEN_ROUND_CONFIRM_POLL_MS);
    return () => clearTimeout(timer);
  }, [openLock, loading, summary, liveState, refreshSeq, refresh, updateOpenLock, t]);

  // Phase 8: resolve the member's freshest valid ComplianceAttestation
  // once per session and reuse it for gated contribute/finalize calls.
  // Returns null when the attestation isn't required, or throws with a
  // njangi-friendly toast when it is required and missing.
  const resolveAttestationIdOrAbort = useCallback(async (): Promise<string | null> => {
    const gateActive =
      !!liveState?.requiresAttestation || isComplianceGateEnabled();
    if (!gateActive) return null;
    if (!userAddress) return null;
    const attestation = await findFreshestAttestation(userAddress, network);
    if (!attestation) {
      // No dead-end toast: the modal explains what verification is and
      // that the circle admin arranges it (there is no self-serve KYC
      // flow yet — see VerificationRequiredModal for the full context).
      setShowVerificationRequired(true);
      return 'ABORT';
    }
    return attestation.objectId;
  }, [liveState?.requiresAttestation, userAddress, network]);

  // A press is never silent: no signer says "sign in again", the button
  // shows "Paying…" before any lookup, and a failed step says so
  // (money-press.ts).
  const onPayShare = useCallback(async () => {
    if (!summary) return;
    const owner = recheckSigner();
    if (!owner) {
      toast.error(t('toast.signInAgain'));
      return;
    }
    const coin = requirePayCoin();
    if (!coin) return;
    const coinType = coin.coinType;
    const sponsor = payShareSponsorRequest(coin, summary.escrowId);
    await pressWithBusy({
      start: () => setBusy('pay'),
      finish: () => setBusy(null),
      fail: (err) => toast.error(moveAbortUserMessage(err) ?? t('toast.genericError', { error: explain(err) })),
      run: async () => {
        // Before anything is built or signed: does the wallet hold the share?
        // Coins plus the address balance, as the builders spend them
        // (pay-shortfall.ts). A balance that could not be read is not zero:
        // no shortfall is claimed and the build decides.
        setPayShortfall(null);
        const funds = await checkPayShortfall(
          () => readBalance(owner, coinType, network),
          BigInt(contributionAmountBase),
        );
        if (funds.kind === 'short') {
          setPayShortfall({ escrowId: summary.escrowId, missing: funds.missing.toString() });
          return;
        }
        if (funds.kind === 'unread') {
          console.warn('[CycleEscrowPanel] balance unread before paying; the build decides:', funds.error);
        }

        const attestationId = await resolveAttestationIdOrAbort();
        if (attestationId === 'ABORT') return;

        if (attestationId) {
          // Gated contribute: we inline the auto-coin + gated moveCall in a
          // single builder so the PTB contains the coin split + the
          // compliance-checked contribute in one atomic transaction.
          const packageId = getPackageIdForNetwork(network);
          if (!packageId) {
            toast.error('Missing package id for this network; restart the dev server.');
            return;
          }
          const contributionAmount = BigInt(contributionAmountBase);
          const escrowId = summary.escrowId;
          const ownerAddress = owner;
          // The on-chain *_with_attestation entries take the escrow-pinned
          // ComplianceConfig as an argument; omitting it is an arity abort —
          // the dormant bug that silently broke every gated contribution
          // until 2026-08-23. Resolve it up front and refuse with a readable
          // message rather than aborting on-chain.
          const config = await requireComplianceConfigId(network);
          if ('error' in config) {
            toast.error(config.error);
            return;
          }
          const complianceConfigId = config.id;
          const timedTarget = isTimedEscrowEntriesEnabled()
            ? 'contribute_timed_with_attestation'
            : 'contribute_with_attestation';
          const build: TransactionBuilder = async (txb, client) => {
            const { coinArg } = await preparePaymentCoin({
              txb,
              client,
              owner: ownerAddress,
              coinType,
              amount: contributionAmount,
            });
            txb.moveCall({
              target: `${packageId}::njangi_cycle_escrow::${timedTarget}`,
              typeArguments: [coinType],
              arguments: [
                txb.object(escrowId),
                coinArg,
                txb.object(attestationId),
                txb.object(complianceConfigId),
                txb.object('0x6'),
              ],
            });
          };
          await runWithSigner('pay', build, 120_000_000, sponsor);
          return;
        }

        const build = buildContributeWithAutoCoinTx({
          network,
          coinType,
          escrowId: summary.escrowId,
          contributionAmount: BigInt(contributionAmountBase),
          ownerAddress: owner,
        });
        await runWithSigner('pay', build, 100_000_000, sponsor);
      },
    });
  }, [summary, recheckSigner, network, requirePayCoin, contributionAmountBase, runWithSigner, resolveAttestationIdOrAbort, t]);

  const onCollectPayout = useCallback(async () => {
    if (!summary || !liveState) return;
    const owner = recheckSigner();
    if (!owner) {
      toast.error(t('toast.signInAgain'));
      return;
    }
    const coinType = requireExitCoinType();
    if (!coinType) return;
    setCollectIssue(null);
    // Someone else may already have finalized this round
    // (`finalize_to_recipient` is permissionless). Until the package that
    // collects a finalized escrow is live, finalize_and_redeem* would then
    // abort 205, so the route redeems the Claim instead. See
    // cycle-escrow-collect.ts.
    const route = resolveCollectRoute(liveState, {
      finalizedCollect: isFinalizedEscrowCollectEnabled(),
    });
    if (route.kind === 'none') {
      if (route.reason === 'gated-claim') {
        toast.error(
          'This round requires verification, so its payout cannot be collected here. Please contact support.',
        );
        return;
      }
      // Collected or refunded since this view rendered: re-read it.
      void refresh();
      return;
    }

    const sponsor = escrowSponsorRequest('collectPayout', summary.escrowId, coinType);
    // Busy before the lookups, and a failed one says so (money-press.ts).
    await pressWithBusy({
      start: () => setBusy('claim'),
      finish: () => setBusy(null),
      fail: (err) => toast.error(moveAbortUserMessage(err) ?? t('toast.genericError', { error: explain(err) })),
      run: async () => {
        const attestationId = await resolveAttestationIdOrAbort();
        if (attestationId === 'ABORT') return;

        if (route.kind === 'redeem-claim') {
          // Ungated escrows only: the route refuses gated ones. The pass
          // resolved above still applies the deployment's verification policy
          // (the gate flag) to this path, but `redeem_claim` takes none.
          const lookup = await findRecipientClaim({
            client: rpcClient,
            network,
            owner,
            escrowId: summary.escrowId,
            cycleNo: liveState.cycleNo,
            coinType,
          });
          if (lookup.kind !== 'found') {
            // A failed read is "try again", never "no claim".
            setCollectIssue({
              escrowId: summary.escrowId,
              kind: lookup.kind === 'absent' ? 'missing' : 'unreadable',
            });
            return;
          }
          const redeem = buildRedeemClaimTx({
            network,
            escrowId: summary.escrowId,
            claimId: lookup.claim.claimId,
            coinType,
            // Same atomic rotation advance as the one-step collect below.
            circleId,
          });
          await runWithSigner('claim', redeem, 120_000_000, sponsor);
          return;
        }

        // Same arity requirement as the gated contribute: the on-chain entry
        // takes the escrow-pinned ComplianceConfig, so resolve it or refuse
        // readably instead of aborting on-chain.
        let collectConfigId: string | undefined;
        if (attestationId) {
          const config = await requireComplianceConfigId(network);
          if ('error' in config) {
            toast.error(config.error);
            return;
          }
          collectConfigId = config.id;
        }

        const build = attestationId
          ? buildFinalizeAndRedeemWithAttestationTx({
              network,
              escrowId: summary.escrowId,
              coinType,
              // Advance the circle's rotation atomically with the payout — without
              // this the cycle stalls on the same recipient.
              circleId,
              attestationObjectId: attestationId,
              complianceConfigId: collectConfigId as string,
            })
          : buildFinalizeAndRedeemTx({
              network,
              escrowId: summary.escrowId,
              coinType,
              circleId,
            });
        await runWithSigner('claim', build, 120_000_000, sponsor);
      },
    });
  }, [
    summary,
    liveState,
    recheckSigner,
    network,
    requireExitCoinType,
    circleId,
    rpcClient,
    refresh,
    runWithSigner,
    resolveAttestationIdOrAbort,
    t,
  ]);

  // Recovery: advance a circle whose payout was collected but whose rotation
  // never moved on (e.g. claimed before the collect flow chained the advance).
  // Permissionless + idempotent on-chain, so it's safe to expose to the admin.
  const onAdvanceCycle = useCallback(() => {
    if (!summary) return;
    const coinType = requireExitCoinType();
    if (!coinType) return;
    const build = buildAdvanceCircleAfterClaimTx({
      network,
      coinType,
      circleId,
      escrowId: summary.escrowId,
    });
    void runWithSigner(
      'advance',
      build,
      60_000_000,
      escrowSponsorRequest('advanceRound', summary.escrowId, coinType),
    );
  }, [summary, network, requireExitCoinType, circleId, runWithSigner]);

  // An expired round's pot can only go back to its contributors, and
  // refund_expired_claim (permissionless) does exactly that, paying nobody
  // else. Recovery is member-initiated, so every member of the round runs
  // it, the admin included: nobody's money should wait on one person, the
  // recipient or the admin, to act (resolveExpiredClaimRefundAccess).
  const onSendContributionsBack = useCallback(() => {
    if (!summary || refundAccess !== 'offer') return;
    const coinType = requireExitCoinType();
    if (!coinType) return;
    const build = buildRefundExpiredClaimTx({
      network,
      coinType,
      escrowId: summary.escrowId,
    });
    void runWithSigner(
      'refund',
      build,
      100_000_000,
      escrowSponsorRequest('refundExpiredClaim', summary.escrowId, coinType),
    );
  }, [summary, refundAccess, network, requireExitCoinType, runWithSigner]);

  // A stalled round's shares can only go back to the members who paid them,
  // and cancel_unfinalized_escrow* (permissionless) does exactly that, paying
  // nobody else. Offered by the same member rule as the refund above. The
  // stopped-circle variant waives the grace; when the recovery state could
  // not be read, the stage only got here through the time rule, so the plain
  // cancel is the right call. No release_open_round: the escrow reads
  // `refunded` afterwards and the admin's re-open chains the release itself
  // (onStartRound), so chaining it here would release twice.
  const onCancelStalledRound = useCallback(() => {
    if (!summary || refundAccess !== 'offer') return;
    const coinType = requireExitCoinType();
    if (!coinType) return;
    const route = resolveCancelRoundRoute(circleStopped);
    const build =
      route.kind === 'cancel-for-recovery'
        ? buildCancelUnfinalizedEscrowForRecoveryTx({
            network,
            coinType,
            escrowId: summary.escrowId,
            circleId,
          })
        : buildCancelUnfinalizedEscrowTx({ network, coinType, escrowId: summary.escrowId });
    void runWithSigner(
      'cancel',
      build,
      100_000_000,
      cancelStalledRoundSponsorRequest(summary.escrowId, coinType),
    );
  }, [
    summary,
    refundAccess,
    circleStopped,
    network,
    circleId,
    requireExitCoinType,
    runWithSigner,
  ]);

  if (
    hideSettledRound
    && !loadError
    && (stage === 'completed' || stage === 'refunded' || stage === 'no-round-open')
  ) {
    return null;
  }

  return (
    <section className="rounded-2xl border border-emerald-200 bg-white p-5 shadow-sm">
      <header className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.2em] text-emerald-700">
            {t('escrow.sectionTitle')}
          </p>
          <h3 className="mt-1 text-lg font-semibold text-slate-900">
            {circleName
              ? roundLabel !== null
                ? t('escrow.header.withCircle', {
                    circle: circleName,
                    round: roundLabel,
                  })
                : circleName
              : t(roundCopyKey('escrow.header.noCircle', roundLabel), { round: roundLabel ?? '' })}
          </h3>
          <p className="mt-1 text-sm text-slate-600">{t('escrow.headerBlurb')}</p>
        </div>
        <button
          type="button"
          onClick={refresh}
          disabled={loading}
          className="self-start rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-50"
        >
          {loading ? t('escrow.refreshing') : t('escrow.refresh')}
        </button>
      </header>

      {!isReady ? (
        <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          {t('escrow.signInHint')}
        </div>
      ) : null}

      {whatsAppNotice ? (
        // Admin-only, so raw English like the activation note below. It names
        // no updates: the manage page's WhatsApp section owns that list.
        <div className="mt-4 rounded-lg border border-yellow-200 bg-yellow-50 p-3 text-sm text-yellow-900">
          {whatsAppNotice === 'group-link' ? (
            <>
              📱 This circle is linked to a WhatsApp group, which gets no updates:
              WhatsApp only lets a business number message groups it created itself.
              Unlink it in the WhatsApp section of the manage page, then link a phone
              number.
            </>
          ) : (
            <>
              📱 No WhatsApp number is linked to this circle. To get circle updates on
              WhatsApp, link a phone number in the WhatsApp section of the manage page.
            </>
          )}
        </div>
      ) : null}

      {stage === 'loading' ? (
        <div className="mt-5 rounded-lg border border-dashed border-slate-200 p-4 text-sm text-slate-600">
          {t('escrow.loading')}
        </div>
      ) : stage === 'no-round-open' ? (
        <div className="mt-5 rounded-lg border border-dashed border-slate-200 p-4">
          <p className="text-sm text-slate-700">
            {openLock.kind === 'confirming'
              ? t('escrow.confirmingRoundNotice')
              : loadError
                ? t('escrow.loadFailed')
                : t('escrow.notOpen')}
          </p>
          {isAdmin && showAdminOpenButton ? (
            <>
              <button
                type="button"
                onClick={onStartRound}
                disabled={openControlDisabled}
                className="mt-3 inline-flex items-center justify-center rounded-full bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
              >
                {openControlLabel(t('escrow.openRound'))}
              </button>
              {signInAgainLine('open')}
              {!circleIsActive ? (
                // Deliberately does NOT enumerate the activation requirements.
                // It used to, and got them wrong: it claimed a non-admin
                // recovery delegate was always needed, when activate_circle
                // only requires one if auto-release is enabled — and a circle
                // created without auto-release can never have a delegate at
                // all. The manage page owns that truth via
                // getActivationRequirementMessage(), which is gated correctly
                // and lists what is actually outstanding for THIS circle.
                //
                // Kept as raw English to match the neighbouring WhatsApp
                // warning; adding a t() key would oblige EN+FR parity updates
                // for a string only the admin manage page renders.
                <p className="mt-2 text-xs text-amber-700">
                  Start the circle first: use <span className="font-semibold">Start circle</span> in
                  the Start the circle section below. What this circle still needs is
                  listed above.
                </p>
              ) : null}
            </>
          ) : (
            <p className="mt-2 text-xs text-slate-500">{t('escrow.onlyAdminOpens')}</p>
          )}
        </div>
      ) : (
        <>
          {escrowCoin && escrowCoin.kind !== 'supported' ? (
            <p
              role="status"
              className="mt-5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"
            >
              {t(escrowCoinNoticeKey)}
            </p>
          ) : null}
          <div className="mt-5 grid gap-3 sm:grid-cols-3">
            <div className="rounded-lg bg-emerald-50 p-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-emerald-700">
                {t('escrow.yourShare')}
              </p>
              <p className="mt-1 text-lg font-semibold text-emerald-900">
                {shareTile.kind === 'share' ? friendlyAmount : t('escrow.yourShare.nothingToPay')}
              </p>
              {shareTile.kind === 'nothing-to-pay' && shareTile.note ? (
                <p className="mt-1 text-xs font-medium text-emerald-700">
                  {shareTile.note === 'pot-ready-to-collect'
                    ? t('escrow.yourShare.recipientNote.full')
                    : t('escrow.yourShare.recipientNote.open')}
                </p>
              ) : null}
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-slate-600">
                {t('escrow.whoseTurn')}
              </p>
              <p className="mt-1 text-lg font-semibold text-slate-900">
                {whoseTurnText}
              </p>
              {/* "Your payout is waiting" only once the pot is full: before
                  that, the share tile says it comes once everyone has paid. */}
              {isUserRecipient && stage === 'full-waiting-for-claim' ? (
                <p className="mt-1 text-xs font-medium text-emerald-700">
                  {t('escrow.yourTurn')}
                </p>
              ) : null}
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-slate-600">
                {t('escrow.paymentsReceived')}
              </p>
              {/* A refunded round's count reads "0 / 2" once the shares are
                  back, which looks like nobody paid. Say where they went. */}
              {stage === 'refunded' ? (
                <p className="mt-1 text-sm font-medium text-slate-900" data-testid="payments-received-refunded">
                  {t('escrow.paymentsReceived.refunded')}
                </p>
              ) : (
                <>
                  <p className="mt-1 text-lg font-semibold text-slate-900">
                    {paidSoFar} / {totalRequired}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">{progressLabel}</p>
                </>
              )}
            </div>
          </div>

          {liveState && totalRequired > 0 && stage !== 'refunded' ? (
            <div className="mt-6 flex flex-col items-center">
              <div className="relative h-36 w-36">
                <svg className="h-full w-full" viewBox="0 0 100 100">
                  <circle cx="50" cy="50" r="45" fill="none" stroke="#e7e5e4" strokeWidth="8" />
                  <circle
                    cx="50"
                    cy="50"
                    r="45"
                    fill="none"
                    stroke={progressPercentage === 100 ? '#10B981' : '#0f172a'}
                    strokeWidth="8"
                    strokeDasharray={`${progressPercentage * 2.83} 283`}
                    strokeDashoffset="0"
                    transform="rotate(-90 50 50)"
                    strokeLinecap="round"
                    className="transition-all duration-500 ease-in-out"
                  />
                  <text
                    x="50"
                    y="48"
                    textAnchor="middle"
                    dominantBaseline="middle"
                    className={`fill-current ${ringCount.compact ? 'text-sm' : 'text-lg'} font-bold ${
                      progressPercentage === 100 ? 'text-emerald-600' : 'text-slate-900'
                    }`}
                  >
                    {t('escrow.ring.count', { paid: ringCount.paid, required: ringCount.required })}
                  </text>
                  <text
                    x="50"
                    y="64"
                    textAnchor="middle"
                    dominantBaseline="middle"
                    className="fill-current text-[9px] uppercase tracking-wide text-slate-500"
                  >
                    {t('escrow.ring.caption')}
                  </text>
                </svg>

                {(() => {
                  const ringMembers = memberRows.filter((m) => !m.isRecipient);
                  const numDots = ringMembers.length;
                  return ringMembers.map((member, index) => {
                    const angle =
                      numDots > 0 ? (index / numDots) * Math.PI * 2 - Math.PI / 2 : 0;
                    const x = 50 + 55 * Math.cos(angle);
                    const y = 50 + 55 * Math.sin(angle);
                    const dotColor = member.hasContributed ? 'bg-emerald-500' : 'bg-stone-300';
                    return (
                      <div key={member.addr} className="group">
                        <div
                          className={`absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 transform rounded-full border border-white ${dotColor} transition-all duration-200 hover:scale-125`}
                          style={{ left: `${x}%`, top: `${y}%` }}
                        />
                        <div
                          className="absolute z-10 hidden rounded bg-slate-900 p-2 text-xs text-white group-hover:block"
                          style={{
                            left: `${x}%`,
                            top: `${y}%`,
                            transform: 'translate(-50%, -100%)',
                            marginTop: '-10px',
                          }}
                        >
                          <p className="whitespace-nowrap">
                            {member.label}
                            {member.hasContributed ? ' ✓' : ' ✘'}
                          </p>
                        </div>
                      </div>
                    );
                  });
                })()}
              </div>

              <div className="mt-4 text-center">
                <p className="text-sm font-medium text-slate-900">
                  {t('escrow.progressLabel', { paid: paidSoFar, required: totalRequired })}
                </p>
                <p className="text-xs text-slate-500">{t('escrow.ringCaption')}</p>
              </div>

              <div className="mt-3 grid w-full max-w-xs grid-cols-1 gap-2 text-xs">
                {memberRows.map((member) => {
                  // Past the collect window the payout can no longer be
                  // collected, so the recipient is not "Receiving payout".
                  const payoutExpired = member.isRecipient && stage === 'claim-expired';
                  const statusText = member.isRecipient
                    ? payoutExpired
                      ? t('escrow.status.payoutExpired')
                      : t('escrow.status.receiving')
                    : member.hasContributed
                      ? t('escrow.status.paid')
                      : t('escrow.status.pending');
                  const statusColorClass = payoutExpired
                    ? 'text-amber-700 font-medium'
                    : member.isRecipient
                    ? 'text-sky-700 font-medium'
                    : member.hasContributed
                      ? 'text-emerald-700 font-medium'
                      : 'text-slate-500';
                  const dotColorClass = payoutExpired
                    ? 'bg-amber-500'
                    : member.isRecipient
                    ? 'bg-sky-500'
                    : member.hasContributed
                      ? 'bg-emerald-500'
                      : 'bg-stone-300';
                  return (
                    <div
                      key={member.addr}
                      className="flex items-center justify-between rounded-full border border-stone-200 bg-white px-3 py-2"
                    >
                      <div className="flex items-center">
                        <div className={`mr-2 h-3 w-3 rounded-full ${dotColorClass}`} />
                        <span className="font-mono">{member.label}</span>
                      </div>
                      <span className={`ml-4 ${statusColorClass}`}>{statusText}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}

          <div
            id={COLLECT_ANCHOR}
            ref={collectRowRef}
            className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
          >
            {/* A stalled round is still open on chain (contribute checks
                finalized/refunded/membership, never the due date), so its
                pay prompt stays: a late payer can still complete it. The
                cancel sits in its own notice below this row. */}
            {stage === 'in-progress' || stage === 'stalled' ? (
              isUserRecipient ? (
                <p className="text-sm font-medium text-emerald-700">
                  You&rsquo;re the recipient this round. You don&rsquo;t pay your
                  own share — just wait for the others to pay in, then tap{' '}
                  <span className="font-semibold">{t('escrow.action.collect')}</span>{' '}
                  when the pot is full.
                </p>
              ) : userHasPaid ? (
                <p className="text-sm font-medium text-emerald-700">
                  {t('escrow.alreadyPaid')}
                </p>
              ) : (
                <>
                  <p className="text-sm text-slate-700">
                    {t('escrow.prompt.payYourShare')}
                  </p>
                  <button
                    type="button"
                    onClick={onPayShare}
                    disabled={!isReady || busy === 'pay' || !payCoin}
                    className="inline-flex items-center justify-center rounded-full bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
                  >
                    {busy === 'pay'
                      ? t('escrow.action.paying')
                      : t('escrow.action.payShare', { amount: friendlyAmount })}
                  </button>
                  {signInAgainLine('pay')}
                  {payShortfall && payShortfall.escrowId === summary?.escrowId ? (
                    <div
                      role="status"
                      className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2"
                    >
                      <p className="text-sm text-amber-900">
                        {t('escrow.pay.shortfall', {
                          amount: formatEscrowAmount(payShortfall.missing, escrowCoin, unsupportedCoinLabel),
                        })}
                      </p>
                      {onAddFunds ? (
                        <button
                          type="button"
                          onClick={onAddFunds}
                          className="inline-flex items-center justify-center rounded-full border border-amber-300 bg-white px-3 py-1 text-sm font-semibold text-amber-900 hover:bg-amber-100"
                        >
                          {t('escrow.pay.addFunds')}
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </>
              )
            ) : null}

            {stage === 'full-waiting-for-claim' ? (
              isUserRecipient ? (
                <>
                  <p className="text-sm text-slate-700">
                    {t('escrow.prompt.collectPayout')}
                  </p>
                  <button
                    type="button"
                    onClick={onCollectPayout}
                    disabled={!isReady || busy === 'claim' || !exitCoinType}
                    className="inline-flex items-center justify-center rounded-full bg-emerald-700 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-emerald-800 disabled:opacity-50"
                  >
                    {busy === 'claim'
                      ? t('escrow.action.collecting')
                      : t('escrow.action.collect')}
                  </button>
                  {signInAgainLine('collect')}
                </>
              ) : (
                <p className="text-sm text-slate-700">
                  {t('escrow.prompt.someoneElseCollects', { recipient: recipientLabel })}
                </p>
              )
            ) : null}

            {/* The claim window closed, on the chain clock, before anyone
                collected: collecting aborts 211 now, and the pot can only go
                back to the members who paid in. refund_expired_claim is
                permissionless and pays nobody else; it is offered to every
                member of the round, the admin included, and to no one
                outside it. When the member list could not be read, say so
                rather than offer or hide the control on a guess. */}
            {stage === 'claim-expired' ? (
              <div className="flex w-full flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="sm:max-w-md">
                  <p className="text-sm font-medium text-amber-700">
                    {t(roundCopyKey('escrow.claimExpired', roundLabel), {
                      round: roundLabel ?? '',
                      date: claimClosedOn,
                    })}
                  </p>
                  {refundAccess === 'unknown' ? (
                    <p role="status" className="mt-2 text-xs text-amber-700">
                      {t('escrow.sendBack.membershipUnknown')}
                    </p>
                  ) : null}
                </div>
                {refundAccess === 'offer' ? (
                  <button
                    type="button"
                    onClick={onSendContributionsBack}
                    disabled={!isReady || busy === 'refund' || !exitCoinType}
                    className="inline-flex shrink-0 items-center justify-center rounded-full bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
                  >
                    {busy === 'refund' ? t('escrow.action.sendingBack') : t('escrow.action.sendBack')}
                  </button>
                ) : null}
                {refundAccess === 'offer' ? signInAgainLine('sendBack') : null}
              </div>
            ) : null}

            {/* Refunds began on chain (cancelled, or an expired claim): pay,
                finalize and redeem all abort now, so the only way forward is
                to open the round again. The refunded escrow still pins its
                round once the duplicate-open guard is published, so the
                re-open chains release_open_round (see onStartRound). */}
            {stage === 'refunded' ? (
              <div className="flex w-full flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm font-medium text-amber-700 sm:max-w-md">
                  {t(roundCopyKey(liveState?.finalized ? 'escrow.refundedExpired' : 'escrow.refunded', roundLabel), {
                    round: roundLabel ?? '',
                  })}
                </p>
                {showAdminRoundControls ? (
                  <div className="flex shrink-0 flex-col items-start gap-1">
                    <button
                      type="button"
                      onClick={onStartRound}
                      disabled={openControlDisabled}
                      className="inline-flex shrink-0 items-center justify-center rounded-full bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
                    >
                      {openControlLabel(t('escrow.reopenRound'))}
                    </button>
                    {signInAgainLine('open')}
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* A settled round. Which control belongs here depends on where
                the circle's rotation pointer stands, NOT on the escrow — the
                escrow looks identical in every case. Getting this wrong is
                how the panel got stuck: it only ever offered the recovery
                advance, which aborts 221 on a circle whose claim already
                rotated it, so no circle could reach round 2 from the UI.

                Exactly one control is offered, and never a control that
                cannot work. In particular `open` is withheld whenever the
                circle still points at the member who just collected, since
                opening there would snapshot them again and pay them twice.

                The sentence above the control is keyed by the same action
                (completedRoundCopyKey). One sentence used to serve every
                action, promising "the admin can open the next round" above a
                Resume Cycle instruction (0xa3fada…675ed, 2026-08-30). */}
            {stage === 'completed' ? (
              <div className="flex w-full flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="sm:max-w-md">
                  <p className="text-sm font-medium text-emerald-700">
                    {completedSentence}
                  </p>
                  {showAdminRoundControls && nextRound.action === 'resume-cycle' ? (
                    <p className="mt-2 text-xs text-amber-700">
                      Use <span className="font-semibold">Start the next lap</span> above,
                      then open its first round here.
                    </p>
                  ) : null}
                  {showAdminRoundControls && nextRound.action === 'advance-rotation' ? (
                    <p className="mt-2 text-xs text-amber-700">
                      Advance it below, then open the next round here.
                    </p>
                  ) : null}
                  {showAdminRoundControls && nextRound.action === 'unknown' ? (
                    <p className="mt-2 text-xs text-amber-700">
                      {nextRound.reason === 'pointer-unavailable'
                        ? 'Refresh to try again. No control is offered until the rotation can be read, rather than one that might be the wrong one.'
                        : 'This circle’s rotation is in a state we can’t safely act on from here. Please contact support before opening another round.'}
                    </p>
                  ) : null}
                </div>
                {showAdminRoundControls && nextRound.action === 'open-next-round' ? (
                  <div className="flex shrink-0 flex-col items-start gap-1">
                    <button
                      type="button"
                      onClick={onStartRound}
                      disabled={openControlDisabled}
                      title="Open the next member's round so everyone can pay in."
                      className="inline-flex shrink-0 items-center justify-center rounded-full bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
                    >
                      {openControlLabel('Open the next round')}
                    </button>
                    {signInAgainLine('open')}
                  </div>
                ) : null}
                {/* Recovery only, and only while it can actually succeed:
                    the circle still sits on this escrow's round. Shown
                    unconditionally it was a button that always aborted. */}
                {showAdminRoundControls && nextRound.action === 'advance-rotation' ? (
                  <button
                    type="button"
                    onClick={onAdvanceCycle}
                    disabled={!isReady || busy === 'advance' || !exitCoinType}
                    title="This payout was collected but the rotation never moved on. Click to advance the circle to the next recipient."
                    className="inline-flex shrink-0 items-center justify-center rounded-full border border-emerald-300 bg-white px-4 py-2 text-sm font-semibold text-emerald-800 shadow-sm hover:bg-emerald-50 disabled:opacity-50"
                  >
                    {busy === 'advance' ? 'Advancing…' : 'Advance to next round'}
                  </button>
                ) : null}
                {showAdminRoundControls && nextRound.action === 'advance-rotation' ? signInAgainLine('advance') : null}
              </div>
            ) : null}
          </div>

          {/* Past its due date plus the contract's 7-day grace on the chain
              clock (or stopped by a recovery vote), with shares in it but not
              full: cancel_unfinalized_escrow* sends each recorded share back to
              the member who paid it, and to nobody else. Offered by the same
              rule as the expired-claim refund, to every member of the round,
              the admin included, and to no one outside it; an unreadable member
              list says so rather than offer or hide the control on a guess. */}
          {stage === 'stalled' ? (
            <div className="mt-4 flex w-full flex-col gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="sm:max-w-md">
                <p className="text-sm font-medium text-amber-800">
                  {t(roundCopyKey(circleStopped === true ? 'escrow.stalled.stopped' : 'escrow.stalled', roundLabel), {
                    round: roundLabel ?? '',
                    date: cancelAvailableOn,
                  })}
                </p>
                {unpaidMembersLabel ? (
                  <p className="mt-1 text-xs text-amber-900">
                    {t('escrow.stalled.unpaid', { members: unpaidMembersLabel })}
                  </p>
                ) : null}
                {refundAccess === 'unknown' ? (
                  <p role="status" className="mt-2 text-xs text-amber-700">
                    {t('escrow.cancel.membershipUnknown')}
                  </p>
                ) : null}
              </div>
              {refundAccess === 'offer' ? (
                <button
                  type="button"
                  onClick={onCancelStalledRound}
                  disabled={!isReady || busy === 'cancel' || !exitCoinType}
                  className="inline-flex shrink-0 items-center justify-center rounded-full border border-amber-300 bg-white px-4 py-2 text-sm font-semibold text-amber-800 shadow-sm hover:bg-amber-100 disabled:opacity-50"
                >
                  {busy === 'cancel'
                    ? t('escrow.action.cancellingRound')
                    : t('escrow.action.cancelRound')}
                </button>
              ) : null}
              {refundAccess === 'offer' ? signInAgainLine('cancel') : null}
            </div>
          ) : null}

          {stage === 'full-waiting-for-claim' &&
          isUserRecipient &&
          collectIssue &&
          collectIssue.escrowId === summary?.escrowId ? (
            <p role="status" className="mt-3 text-sm text-amber-700">
              {collectIssue.kind === 'missing'
                ? t('escrow.collect.claimNotFound')
                : t('escrow.collect.claimUnreadable')}
            </p>
          ) : null}
        </>
      )}

      <VerificationRequiredModal
        open={showVerificationRequired}
        onClose={() => setShowVerificationRequired(false)}
      />
      <PayoutCelebration
        open={celebration !== null}
        onClose={() => setCelebration(null)}
        amount={celebration?.amount ?? friendlyAmount}
        roundNo={celebration?.roundNo ?? roundLabel}
        circleName={circleName}
        circleId={circleId}
        txDigest={celebration?.digest ?? null}
      />
    </section>
  );
}

export default CycleEscrowPanel;
