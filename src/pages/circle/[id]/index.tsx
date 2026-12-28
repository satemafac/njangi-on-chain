import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/router';
import { useAuth } from '../../../contexts/AuthContext';
import { toast } from 'react-hot-toast';
import { copyToClipboard as copyTextToClipboard, manualCopyMessage } from '@/lib/copy-to-clipboard';
import ConfirmationModal from '@/components/ConfirmationModal';
import {
  ArrowLeft,
  AlertTriangle,
  ArrowUpRight,
  CalendarDays,
  CheckCircle2,
  CircleDot,
  Copy,
  Link2,
  RefreshCw,
  Wallet,
} from 'lucide-react';
import * as Tooltip from '@radix-ui/react-tooltip';
import { RecoveryProposalCard } from '@/components/recovery/RecoveryProposalCard';
import { RecoveryRefundTable } from '@/components/recovery/RecoveryRefundTable';
import { RecoveryStateBadge } from '@/components/recovery/RecoveryStateBadge';
import { ShortAddress } from '@/components/recovery/ShortAddress';
import {
  endedCircleCopy,
  readEndedCircleDeposit,
  type EndedCircleDeposit,
  type EndedDepositReader,
  type EndedDepositView,
} from '@/lib/ended-circle-deposit';
import {
  UNSUPPORTED_COIN_LABEL,
  formatCoinAmount as formatSupportedCoinAmount,
  resolveSupportedCoin,
} from '@/lib/supported-coins';
import { getCircleConfigFields } from '@/lib/circle-config';
import {
  getRecoveryAutoReleaseUiState,
  parseRecoveryStatus,
  type RecoveryStatusSnapshot,
} from '@/lib/recovery-liveness';
import {
  loadRecoveryExecutionStatus,
  type RecoveryExecutionStatus,
} from '@/lib/recovery-execution';
import { getRecoveryProposalUiState } from '@/lib/recovery-ui';
import { safetyView } from '@/lib/safety-disclosure';
import { SafetySummary } from '@/components/recovery/SafetySummary';
import {
  AWAY_SETTINGS_LOADING,
  CALL_STOP_VOTE_LIMITS,
  CALL_STOP_VOTE_LINE,
  NO_AWAY_PERIOD_INTRO,
  ORGANIZER_AWAY_EYEBROW,
  stopPathLabel,
  awayDelegateState,
  circlePageDelegateState,
  organizerAwayIntro,
} from '@/lib/organizer-away-copy';
import { circleScheduleSummary, scheduleMemberCount } from '@/lib/circle-schedule-summary';
import { resolveStablecoinMetadata } from '@/lib/stablecoin-metadata';
import { useCircleCoinTerms } from '@/lib/circle-coin-terms';
import {
  formatUsd,
  pinnedAmountText,
  recordedCircleAmounts,
  type RecordedCircleAmounts,
} from '@/lib/circle-amount-display';
import GoalPotProgress from '@/components/goals/GoalPotProgress';
import { goalDisplayFont } from '@/lib/fonts';
import { useMilestones } from '@/hooks/useMilestones';
import { readCircleGoalContext, type CircleGoalContext } from '@/lib/milestone-discovery';
import type { NetworkType } from '@/services/whatsapp-registry-service';
import type { NetworkType as CoinTermsNetworkType } from '@/config/public-env';
import { priceService } from '../../../services/price-service';
import { getSuiClientFromPool, readCirclePackageId } from '../../../services/circle-service';
import {
  readObject,
  readAllEvents,
  queryEventsCached,
  invalidateObject,
  invalidateSuiRead,
  isGoneObjectResponse,
} from '@/lib/sui-read';
import { getReadingSuiClient } from '@/lib/reading-sui-client';
import { resolveCircleLifecycleState } from '@/lib/circle-chain';
import { moveJsonToRpcFields, readObjectViaGraphql, type GraphqlMoveObject } from '@/lib/object-graphql';
import { isCurrentMemberOrAdmin, memberEntryCanTriggerAutoRelease, readMembersTableEntry } from '@/lib/membership-discovery';
import { memberEventTimes, membershipFromEventTimes, readEveryEvent } from '@/lib/circle-membership-events';
import { resolveCustodyWalletId } from '@/lib/custody-wallet-discovery';
import { recoveryCoinTypeErrorMessage, resolveRecoveryCoinType } from '@/lib/recovery-coin-type';
import { readCircleCompletion, type CircleCompletionRecord } from '@/lib/v11-circle-tx';
import { claimOwnRefundVisible } from '@/lib/claim-own-refund-visible';
import { circleStatusBadge, recoveryStateCardLabel, type CircleStatusTone } from '@/lib/circle-status-badge';
import { circleStartedFromFields, potBaseUnits } from '@/lib/cycle-escrow-discovery';
import { nextPayoutView } from '@/lib/next-payout';
import { useCurrentRounds } from '@/hooks/useCurrentRounds';
import { logSuiReadError } from '@/services/sui-rpc-failover';
import { ZkLoginClient, ZkLoginError } from '../../../services/zkLoginClient';
import { getCurrentCoinTypes, getCurrentNetwork, getCurrentRpcUrl } from '../../../services/network-config';
import { waitForTxIndexed } from '@/lib/wait-for-tx-indexed';
import { humanizeErrorMessage, moveAbortUserMessage } from '@/lib/user-error-messages';
import { isMemberStopVoteEnabled } from '@/config/feature-flags';
import {
  Button,
  ButtonLink,
  EmptyState,
  Facts,
  More,
  Notice,
  RingAmount,
  RotationRing,
  Screen,
  Section,
  Skeleton,
  StageHeader,
  Status,
  type RingSeat,
} from '@/components/njangi';
import { PayoutOrderList, type PayoutOrderRow, type PayoutOrderWords } from '@/components/circle/PayoutOrderList';
import { placeholderSeats, roundRingSeats } from '@/components/circle/ringSeats';
import { useCircleRound } from '@/components/circle/useCircleRound';
import { resolveEscrowStage, type EscrowStage } from '@/lib/cycle-escrow-collect';
import { resolveRoundMemberStatus } from '@/lib/round-member-status';
import { whoseTurnLabel } from '@/lib/round-panel-labels';
import { formatEscrowAmount, resolveEscrowCoin } from '@/lib/escrow-coin';
import { COLLECT_ANCHOR } from '@/lib/circle-primary-action';

// Define a proper Circle type to fix linter errors
interface Circle {
  id: string;
  name: string;
  admin: string;
  contributionAmount: number;
  contributionAmountUsd: number;
  currencyType?: string; // Add currency type field
  securityDeposit: number;
  securityDepositUsd: number;
  cycleLength: number;
  cycleDay: number;
  maxMembers: number;
  /** The circle's own member count; null when it could not be read (shown as unknown, never 0). */
  currentMembers: number | null;
  /** Null when neither the circle's is_active field nor its activation events could be read. */
  isActive: boolean | null;
  /** From the same object read as isActive (circleStartedFromFields): never-started, started, or unknown. */
  started: 'never-started' | 'started' | 'unknown';
  /** The circle's paused_after_cycle; null when it could not be read. */
  pausedAfterCycle: boolean | null;
  custody?: {
    walletId: string;
  };
}

/** The header status dot, by the tone circleStatusBadge gives. The label carries the meaning. */
const STATUS_DOT: Record<CircleStatusTone, 'idle' | 'done' | 'attention' | 'danger'> = {
  active: 'done',
  waiting: 'attention',
  warning: 'attention',
  stopped: 'danger',
  neutral: 'idle',
  unknown: 'idle',
};

const ORDER_WORDS: PayoutOrderWords = {
  you: 'You',
  collected: 'Collected this lap',
  current: 'Collects this round',
  upcoming: 'Waiting for their turn',
  paid: 'Paid',
  due: 'Not paid yet',
  none: 'Nothing to pay',
  yourTurn: {
    collected: 'You collected this lap',
    current: 'You collect this round',
    upcoming: 'Waiting for your turn',
  },
};

/** The one thing the stage asks of this viewer. Links only: nothing signs on this page. */
interface CircleNextStep {
  sentence: string;
  action?:
    | { kind: 'link'; href: string; label: string; tone: 'gold' | 'quiet' }
    | { kind: 'retry'; label: string; onClick: () => void };
  secondary?: { href: string; label: string } | null;
  /**
   * A stop vote that is live while this viewer has a share to pay or a payout
   * to collect: the money step keeps first place, and the vote is said second.
   */
  also?: { sentence: string; href: string; label: string };
  /** Replaces the stage's round headline when a stop vote leads. */
  headline?: { title: string; detail: string | null };
}

/** The anchor of the stop vote on this page; the home page links to it (dashboard-stop-vote.ts). */
const STOP_VOTE_ANCHOR = 'stop-vote';

/**
 * What a stop gives back (njangi_circles.move, njangi_cycle_escrow.move):
 * `execute_recovery<T>` refunds every recorded security deposit in the
 * circle's one pinned coin in the same transaction (`refund_asset_internal`).
 * Shares paid into a round that is partly paid come back when that round is
 * cancelled (`cancel_unfinalized_escrow_for_recovery`), which the round panel
 * offers to the members of that round (CycleEscrowPanel, stage 'stalled').
 * A full round is never offered that cancel ('full-waiting-for-claim'), and
 * its recipient's Collect works on a stopped circle: `finalize_and_redeem*`
 * reads only the escrow, and the stop leaves the lap and the payout pointer
 * where `advance_circle_after_claim` checks them.
 */
const STOP_REFUND_LINE =
  "Security deposits go back to the members who paid them. Shares in a round that was open but not yet full come back when that round is cancelled, which any member of that round can do from the circle's contribute page. A round that was already full can still be collected by its recipient.";

// Fix linter errors by using more specific types
type SuiFieldValue = string | number | boolean | null | undefined | SuiFieldValue[] | Record<string, unknown>;

// Define CircleCreatedEvent interface
interface CircleCreatedEvent {
  circle_id: string;
  admin: string;
  name: string;
  contribution_amount: string;
  currency_type?: string;                  // Currency code (e.g., "USD", "XAF", "NGN")
  contribution_amount_local?: string;      // Amount in local currency
  security_deposit_local?: string;         // Amount in local currency
  max_members: string;
  cycle_length: string;
}

const parseU64Like = (value: unknown): bigint => {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return BigInt(Math.max(0, Math.trunc(value)));
  if (typeof value === 'string' && /^\d+$/.test(value)) return BigInt(value);
  return 0n;
};

const asRecord = (value: unknown): Record<string, unknown> | null => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
};

const unwrapMoveValue = (value: unknown): unknown => {
  const record = asRecord(value);
  if (!record) return value;
  if ('fields' in record) return unwrapMoveValue(record.fields);
  if ('value' in record) return unwrapMoveValue(record.value);
  return value;
};

const moveVectorToArray = (value: unknown): unknown[] => {
  if (Array.isArray(value)) return value;
  const unwrapped = unwrapMoveValue(value);
  if (Array.isArray(unwrapped)) return unwrapped;
  const record = asRecord(unwrapped);
  if (!record) return [];
  return Array.isArray(record.vec) ? record.vec : [];
};

const moveOptionToValue = (value: unknown): unknown | null => {
  if (value === null || typeof value === 'undefined') return null;
  const record = asRecord(value);
  if (record && 'some' in record) return record.some ?? null;
  const vec = moveVectorToArray(value);
  return vec.length > 0 ? vec[0] : null;
};

const normalizeAddress = (value: string | null | undefined): string | null =>
  typeof value === 'string' && value.length > 0 ? value.toLowerCase() : null;

const canMemberTriggerAutoReleaseFromFieldObject = (value: unknown): boolean => {
  const wrapper = asRecord(value);
  const memberValue = wrapper?.value ? asRecord(wrapper.value) : wrapper;
  const memberFields = memberValue?.fields ? asRecord(memberValue.fields) : memberValue;
  if (!memberFields) {
    return false;
  }

  const status = Number(parseU64Like(memberFields.status));
  const suspensionEndTime = moveOptionToValue(memberFields.suspension_end_time);
  return status === 0 && suspensionEndTime === null;
};

/** The circle object as readObject (the JSON-RPC read) returns it. */
type CircleObjectResponse = Awaited<ReturnType<typeof readObject>>;

/**
 * A circle read over Sui GraphQL, in the shape of the JSON-RPC read
 * (`data.type` and `data.content.fields`, with `members.fields.id.id`), so
 * fetchCircleDetails reads one shape whichever source answered. Only what
 * GraphQL returned is carried: no digest or transfer flag is made up.
 */
const circleObjectResponseFromGraphql = (objectId: string, read: GraphqlMoveObject): CircleObjectResponse =>
  ({
    data: {
      objectId,
      version: read.version,
      type: read.type,
      content: { dataType: 'moveObject', type: read.type, fields: moveJsonToRpcFields(read.json) },
    },
  }) as unknown as CircleObjectResponse;


/** What the confirmation dialog asks before a recovery transaction. */
interface RecoveryConfirmation {
  title: string;
  message: string;
  confirmText: string;
  confirmButtonVariant: 'primary' | 'danger' | 'warning';
  /** Sends the transaction. Runs after the dialog has closed. */
  onConfirm: () => Promise<void>;
}

export default function CircleDetails() {
  const router = useRouter();
  const { id } = router.query;
  const { isAuthenticated, isLoading: authLoading, userAddress, account } = useAuth();
  const [loading, setLoading] = useState(true);
  const [circle, setCircle] = useState<Circle | null>(null);
  // A failed read is not a gone circle: true while the last load could not
  // read the circle, so the page offers a retry instead of "Circle not found".
  const [loadError, setLoadError] = useState(false);
  const [membersTableId, setMembersTableId] = useState<string | null>(null);
  // Smart-goal pot: detect whether this circle has a shared goal, then track its
  // collective progress so members can watch the pot grow on the overview page.
  const goalNetwork = getCurrentNetwork() as NetworkType;
  const goalCircleId = typeof id === 'string' ? id : '';
  const [goalCtx, setGoalCtx] = useState<CircleGoalContext | null>(null);
  useEffect(() => {
    let cancelled = false;
    if (!goalCircleId) {
      setGoalCtx(null);
      return;
    }
    readCircleGoalContext(goalCircleId, goalNetwork)
      .then((ctx) => {
        if (!cancelled) setGoalCtx(ctx);
      })
      .catch(() => {
        if (!cancelled) setGoalCtx(null);
      });
    return () => {
      cancelled = true;
    };
  }, [goalCircleId, goalNetwork]);
  const isGoalCircle = !!goalCtx?.hasGoal;
  const {
    state: goalMilestonesState,
    overallPercent: goalOverallPercent,
    goalAchieved: goalIsAchieved,
  } = useMilestones({ circleId: goalCircleId, network: goalNetwork, enabled: isGoalCircle });
  const goalHasMilestones = !!goalMilestonesState && goalMilestonesState.milestones.length > 0;
  const [circlePackageId, setCirclePackageId] = useState<string | null>(null);
  const [recoveryStatus, setRecoveryStatus] = useState<RecoveryStatusSnapshot | null>(null);
  const [loadingRecoveryStatus, setLoadingRecoveryStatus] = useState(false);
  // The last refresh of the circle's settings failed (the status above may
  // be stale): the safety line says it couldn't check, never "all fine".
  const [recoveryStatusReadFailed, setRecoveryStatusReadFailed] = useState(false);
  // The safety cards fold into one line while nothing about them needs
  // anyone (safety-disclosure.ts); this opens them on request.
  const [safetyExpanded, setSafetyExpanded] = useState(false);
  const [recoveryExecution, setRecoveryExecution] = useState<RecoveryExecutionStatus | null>(null);
  const [loadingRecoveryExecution, setLoadingRecoveryExecution] = useState(false);
  // The last read of the recovery execution events failed (not "no events").
  const [recoveryExecutionReadFailed, setRecoveryExecutionReadFailed] = useState(false);
  const [recoveryCoinTypeRead, setRecoveryCoinTypeRead] = useState<{
    walletId: string;
    coinType: string;
  } | null>(null);
  const [viewerCanAutoReleaseFallback, setViewerCanAutoReleaseFallback] = useState(false);
  const [delegateCanAutoReleaseFallback, setDelegateCanAutoReleaseFallback] = useState(false);
  // The delegate whose membership was last read successfully ('' for "no
  // delegate"), null before any read. Until it matches the current delegate,
  // "not eligible" means "not read", never "gone".
  const [delegateMembershipReadFor, setDelegateMembershipReadFor] = useState<string | null>(null);
  const [loadingRecoveryLiveness, setLoadingRecoveryLiveness] = useState(false);
  const [isSubmittingRecoveryVote, setIsSubmittingRecoveryVote] = useState(false);
  const [isSubmittingAutoRelease, setIsSubmittingAutoRelease] = useState(false);
  const [isExecutingRecovery, setIsExecutingRecovery] = useState(false);
  // The vote, the liveness fallback and the emergency stop are confirmed in
  // the shared in-app dialog (as on the manage page), not window.confirm,
  // which in-app browsers can block. Null while the dialog is closed.
  const [recoveryConfirmation, setRecoveryConfirmation] = useState<RecoveryConfirmation | null>(null);
  // One in-flight lock per recovery transaction. The flags above only drive
  // the buttons: a dialog's onConfirm closes over the render that opened it,
  // so it would read them stale. The lock is what stops a second submission.
  const recoveryInFlightRef = useRef({ vote: false, autoRelease: false, execute: false });
  // A member collecting their own deposit after a stop (claim_own_refund).
  const claimRefundInFlightRef = useRef(false);
  const [isClaimingOwnRefund, setIsClaimingOwnRefund] = useState(false);
  // The planned-close record, read once the circle is stopped: it tells a
  // close by the organizer apart from an emergency stop. Null while unread
  // or when the circle carries none; a failed read is said so, never shown
  // as "not closed".
  const [completionRecord, setCompletionRecord] = useState<CircleCompletionRecord | null>(null);
  const [completionReadFailed, setCompletionReadFailed] = useState(false);

  useEffect(() => {
    const stopped = recoveryStatus?.rawState === 2 || recoveryStatus?.rawState === 3;
    if (typeof id !== 'string' || !stopped) {
      setCompletionRecord(null);
      setCompletionReadFailed(false);
      return;
    }
    let cancelled = false;
    readCircleCompletion(getReadingSuiClient(), id)
      .then((record) => {
        if (cancelled) return;
        setCompletionRecord(record);
        setCompletionReadFailed(false);
      })
      .catch((error) => {
        console.error('Details - close record unreadable:', error);
        if (!cancelled) setCompletionReadFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [id, recoveryStatus?.rawState]);
  // What happened to this viewer's own security deposit, read once the circle
  // is stopped (ended-circle-deposit.ts, as the contribute page reads it): the
  // first thing an ended circle's page answers. A failed read is said so and
  // offers a retry, never shown as "returned" or "nothing to return".
  const [endedDepositRead, setEndedDepositRead] = useState<
    { status: 'loading' } | { status: 'unreadable' } | { status: 'read'; deposit: EndedCircleDeposit }
  >({ status: 'loading' });
  const [endedDepositAttempt, setEndedDepositAttempt] = useState(0);
  useEffect(() => {
    const stopped = recoveryStatus?.rawState === 2 || recoveryStatus?.rawState === 3;
    // Read again once a "get my deposit back" has settled.
    if (typeof id !== 'string' || !stopped || !userAddress || isClaimingOwnRefund) return;
    let cancelled = false;
    setEndedDepositRead({ status: 'loading' });
    readEndedCircleDeposit(getReadingSuiClient() as unknown as EndedDepositReader, id, userAddress)
      .then((deposit) => {
        if (!cancelled) setEndedDepositRead({ status: 'read', deposit });
      })
      .catch((error) => {
        logSuiReadError('Details - deposit record unreadable:', error);
        if (!cancelled) setEndedDepositRead({ status: 'unreadable' });
      });
    return () => {
      cancelled = true;
    };
  }, [id, recoveryStatus?.rawState, userAddress, isClaimingOwnRefund, endedDepositAttempt]);

  // A link to this page's stop vote (/circle/<id>#stop-vote, from the home
  // page) arrives before the vote has been read, so the browser finds no
  // anchor to scroll to. Scroll once, when the vote section first renders.
  const stopVoteScrolledRef = useRef(false);
  useEffect(() => {
    if (stopVoteScrolledRef.current || loading || typeof window === 'undefined') return;
    if (window.location.hash !== `#${STOP_VOTE_ANCHOR}`) return;
    const target = document.getElementById(STOP_VOTE_ANCHOR);
    if (!target) return;
    stopVoteScrolledRef.current = true;
    target.scrollIntoView();
  }, [loading, recoveryStatus]);

  // The SUI price as read: null until it is read and when the read fails,
  // shown as "price unavailable", never as a default rate.
  const [suiPrice, setSuiPrice] = useState<number | null>(null);
  // The circle's pinned coin and amounts (v11), shown in that coin as the
  // contribute page shows them; a failed read is `unknown`, never 0.
  const { terms: coinTerms, reload: reloadCoinTerms } = useCircleCoinTerms(
    typeof id === 'string' ? id : null,
    getCurrentNetwork() as CoinTermsNetworkType,
    () => getReadingSuiClient(),
  );
  // The circle's recorded amounts and currency as read (fetchCircleDetails).
  const [recordedAmounts, setRecordedAmounts] = useState<RecordedCircleAmounts | null>(null);
  const [copiedId, setCopiedId] = useState(false);
  // Track membership verification status (used for access control flow)
  const [, setMembershipVerified] = useState<boolean | null>(null);

  useEffect(() => {
    if (authLoading) {
      return;
    }

    if (!isAuthenticated && id) {
      // Redirect to home with returnUrl so user comes back after login
      const returnUrl = encodeURIComponent(`/circle/${id}`);
      router.replace(`/?returnUrl=${returnUrl}`);
      return;
    }
  }, [authLoading, isAuthenticated, router, id]);

  // Verify user membership before showing circle details
  const verifyMembership = async (): Promise<boolean | null> => {
    if (!id || !userAddress) return false;
    
    try {
      // Read-only: its JSON-RPC-shaped reads go through Sui gRPC, then GraphQL.
      const client = getReadingSuiClient();
      // Admin always has access, and so does an entry in the members table.
      // isCurrentMemberOrAdmin reads both over Sui GraphQL first (it still
      // answers when every JSON-RPC endpoint refuses JSON-RPC, NJA-2830) and
      // over JSON-RPC second; null means neither source could be read.
      const currentMember = await isCurrentMemberOrAdmin(client, id as string, userAddress);
      if (currentMember === true) {
        console.log('[Membership] User is the admin or in the members table, access granted');
        return true;
      }
      // Only a verified absence may fall through to the event scan.
      // Any other error is UNKNOWN — and the caller turns a false
      // answer into "You are no longer a member of this circle" plus
      // a forced redirect off the page.
      if (currentMember !== false) {
        console.warn('[Membership] Circle or members table unreadable, membership unknown');
        return null;
      }

      // The circle's own package (its events carry it); a failed read throws.
      const determinedPackageId = await readCirclePackageId(id as string);
      if (determinedPackageId === null) return null;

      // Check if user ever joined this circle and get their join events
      // (every page of them: an unread page is not "never joined")
      const joinEvents = await readEveryEvent(`${determinedPackageId}::njangi_circles::MemberJoined`);
      if (joinEvents === null) return null;
      
      // Find the user's join events for this circle and get the latest timestamp
      const userJoinTimes = memberEventTimes(joinEvents, id as string, userAddress);
      if (userJoinTimes === null) return null;
      
      if (userJoinTimes.length === 0) {
        console.log('[Membership] User never joined this circle');
        return false;
      }

      // Check for MemberRemoved events to see if user was removed
      // (every page of them: an unread page is not "never removed")
      const removedEvents = await readEveryEvent(`${determinedPackageId}::njangi_circles::MemberRemoved`);
      if (removedEvents === null) return null;

      // Find the user's removal events for this circle
      const userRemovalTimes = memberEventTimes(removedEvents, id as string, userAddress);
      if (userRemovalTimes === null) return null;

      // Joined and never removed, or rejoined after the last removal: access.
      // Removed after the last join: no access.
      const member = membershipFromEventTimes(userJoinTimes, userRemovalTimes);
      console.log(`[Membership] From join and removal events: ${member ? 'access granted' : 'removed after the last join, access denied'}`);
      return member;
      
    } catch (error) {
      logSuiReadError('[Membership] Error verifying membership:', error);
      return null;
    }
  };

  useEffect(() => {
    // Fetch circle details when ID is available
    if (authLoading || !router.isReady || !id || !userAddress) {
      return;
    }

    if (id && userAddress) {
      // First verify membership, then fetch details
      verifyMembership().then(isMember => {
        setMembershipVerified(isMember ?? null);
        if (isMember === false) {
          setLoading(false);
          toast.error('You are no longer a member of this circle');
          router.replace('/dashboard');
          return;
        }

        fetchCircleDetails();
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, id, router.isReady, userAddress]);

  useEffect(() => {
    // Fetch SUI price. A price that was not read (null, not a positive
    // number, or a failed read) stays null: labelled unavailable, never a
    // default rate.
    const fetchPrice = async () => {
      try {
        const price = await priceService.getSUIPrice();
        setSuiPrice(typeof price === 'number' && Number.isFinite(price) && price > 0 ? price : null);
      } catch {
        setSuiPrice(null);
      }
    };
    fetchPrice();
  }, []);

  const fetchCircleDetails = async () => {
    if (!id || !userAddress) return;
    console.log('Details - Fetching circle details:', id);
    // Only for getTransactionBlock, which nothing serves off JSON-RPC (its
    // failure is caught below); every other read here goes off JSON-RPC.
    const client = getSuiClientFromPool(getCurrentRpcUrl());

    // Central refetch (also called after recovery votes/actions): drop cached
    // reads for this circle so we reflect the latest chain state.
    invalidateObject(id as string);
    invalidateSuiRead('events:');

    try {
      setLoading(true);
      setLoadError(false);
      
      // The package that defines this circle's type (its events carry it),
      // read from the circle itself: a failed read throws to the load error.
      const determinedPackageId = await readCirclePackageId(id as string);
      if (determinedPackageId === null) {
        // The chain answered that the circle is gone: "Circle not found".
        console.log('Details - Circle object is gone:', id);
        setCircle(null);
        return;
      }
      console.log('Details - Using package ID:', determinedPackageId);
      setCirclePackageId(determinedPackageId);
      // Get object data: Sui GraphQL first, as the access check reads it (it
      // still answers when every JSON-RPC endpoint refuses JSON-RPC,
      // NJA-2830); the JSON-RPC read only when the GraphQL read fails.
      let objectData: CircleObjectResponse;
      try {
        const viaGraphql = await readObjectViaGraphql(id as string);
        if (viaGraphql === null) {
          // `object: null` with no errors: the circle is gone, which is
          // "Circle not found", not a load error.
          console.log('Details - Circle object is gone:', id);
          setCircle(null);
          return;
        }
        objectData = circleObjectResponseFromGraphql(id as string, viaGraphql);
      } catch (graphqlError) {
        console.warn('Details - GraphQL circle read failed, trying JSON-RPC:', graphqlError);
        objectData = await readObject(id as string, { showContent: true, showType: true });
        if (isGoneObjectResponse(objectData)) {
          console.log('Details - Circle object is gone:', id);
          setCircle(null);
          return;
        }
      }
      
      console.log('Details - Circle object data:', objectData);
      if (!objectData.data?.content || !('fields' in objectData.data.content)) {
        throw new Error('Invalid circle object data received');
      }
      const fields = objectData.data.content.fields as Record<string, SuiFieldValue>;
      const resolvedMembersTableId = fields.members && typeof fields.members === 'object' && fields.members !== null &&
        'fields' in fields.members && fields.members.fields && typeof fields.members.fields === 'object' &&
        fields.members.fields !== null && 'id' in fields.members.fields &&
        fields.members.fields.id && typeof fields.members.fields.id === 'object' &&
        fields.members.fields.id !== null && 'id' in fields.members.fields.id
        ? (fields.members.fields.id as { id: string }).id
        : null;
      setMembersTableId(resolvedMembersTableId);

      // Fetch creation event and transaction inputs
      let transactionInput: Record<string, unknown> | undefined;
      let circleCreationEventData: CircleCreatedEvent | undefined;
      // Set when a read failed: the CircleConfig below supplies what these
      // give, and without one the load stops rather than show defaults.
      let creationEventsUnread = false;
      let creationTxUnread = false;
      let createEvent: Awaited<ReturnType<typeof readAllEvents>>[number] | undefined;

      try {
        // Every CircleCreated event, read to the end (a first page is not the list).
        const circleEvents = await readAllEvents({
          MoveEventType: `${determinedPackageId}::njangi_circles::CircleCreated`,
        });
        createEvent = circleEvents.find(event =>
          (event.parsedJson as { circle_id?: string })?.circle_id === id
        );
        console.log('Details - Found creation event:', !!createEvent);

        if (createEvent?.parsedJson) {
          circleCreationEventData = createEvent.parsedJson as CircleCreatedEvent;
          transactionInput = {
            contribution_amount: circleCreationEventData.contribution_amount,
            contribution_amount_local: circleCreationEventData.contribution_amount_local,
            security_deposit_local: circleCreationEventData.security_deposit_local,
          };
        }
      } catch (error) {
        creationEventsUnread = true;
        logSuiReadError('Details - Error reading the creation event:', error);
      }

      try {
        if (createEvent?.id?.txDigest) {
          const txData = await client.getTransactionBlock({
            digest: createEvent.id.txDigest,
            options: { showInput: true }
          });
          console.log('Details - Transaction data fetched:', !!txData);
          if (txData?.transaction?.data?.transaction?.kind === 'ProgrammableTransaction') {
            const inputs = txData.transaction.data.transaction.inputs || [];
            console.log('Details - Transaction inputs:', inputs);
            if (!transactionInput) transactionInput = {};
            if (inputs.length > 1 && inputs[1]?.type === 'pure') transactionInput.contribution_amount = inputs[1].value;
            if (inputs.length > 2 && inputs[2]?.type === 'pure') transactionInput.contribution_amount_local = inputs[2].value;
            if (inputs.length > 4 && inputs[4]?.type === 'pure') transactionInput.security_deposit_local = inputs[4].value;
            if (inputs.length > 6 && inputs[6]?.type === 'pure') transactionInput.cycle_day = inputs[6].value;
            console.log('Details - Extracted from Tx Inputs:', transactionInput);
          }
        }
      } catch (error) {
        // Not served off JSON-RPC: what it gave comes from the CircleConfig.
        creationTxUnread = true;
        logSuiReadError('Details - Error fetching transaction data:', error);
      }

      // --- Process Extracted Data ---
      const configValues = {
        contributionAmount: 0,
        contributionAmountUsd: 0,
        securityDeposit: 0,
        securityDepositUsd: 0,
        cycleLength: 0,
        cycleDay: 1,
        maxMembers: 3,
      };

      // 1. Use values from transaction/event first
      if (transactionInput) {
        if (transactionInput.contribution_amount) configValues.contributionAmount = Number(transactionInput.contribution_amount) / 1e9;
        if (transactionInput.contribution_amount_local) configValues.contributionAmountUsd = Number(transactionInput.contribution_amount_local) / 100;
        if (transactionInput.security_deposit_local) configValues.securityDepositUsd = Number(transactionInput.security_deposit_local) / 100;
        if (transactionInput.cycle_day) configValues.cycleDay = Number(transactionInput.cycle_day);
      }
      if (circleCreationEventData) {
        if (circleCreationEventData.cycle_length) configValues.cycleLength = Number(circleCreationEventData.cycle_length);
        if (circleCreationEventData.max_members) configValues.maxMembers = Number(circleCreationEventData.max_members);
      }
      console.log('Details - Config after Tx/Event:', configValues);

      // 2. The CircleConfig field of the circle's complete dynamic-field
      // list: Sui GraphQL first (it answers when every JSON-RPC endpoint
      // refuses JSON-RPC, NJA-2830), JSON-RPC across every page only when
      // GraphQL cannot (circle-config.ts). A list or config neither source
      // can read throws to the load-error catch below, never to a null
      // recovery status and the default settings; null means only that the
      // complete list has no CircleConfig field.
      const configFields = await getCircleConfigFields(getReadingSuiClient(), id as string);

      // Without a CircleConfig the terms rest on the creation event (and the
      // cycle day on the creation transaction when the object has none): one
      // that could not be read leaves them unknown, never the defaults below.
      if (!configFields && (creationEventsUnread || (creationTxUnread && fields.cycle_day === undefined))) {
        throw new Error('Details - no CircleConfig, and the creation record could not be read');
      }

      // The circle's recorded amounts (cents) and currency for the amount
      // cards, kept as read from the same records as above (the CircleConfig
      // first, then the creation record): one that was not found or does not
      // parse is null, shown as the coin amount alone, never as 0, "$0.00" or
      // a currency defaulted to USD.
      setRecordedAmounts(
        recordedCircleAmounts({
          config: asRecord(configFields),
          creationEvent: circleCreationEventData,
          transactionInput,
        }),
      );

      if (configFields) {
        console.log('Details - CircleConfig fields:', configFields);
        setRecoveryStatus(parseRecoveryStatus(configFields));

        if (configFields.contribution_amount) {
          configValues.contributionAmount = Number(configFields.contribution_amount) / 1e9;
        }
        if (configFields.contribution_amount_local) {
          configValues.contributionAmountUsd = Number(configFields.contribution_amount_local) / 100;
        } else if (configFields.contribution_amount_usd) {
          configValues.contributionAmountUsd = Number(configFields.contribution_amount_usd) / 100;
        }
        if (configFields.security_deposit) {
          configValues.securityDeposit = Number(configFields.security_deposit) / 1e9;
        }
        if (configFields.security_deposit_local) {
          configValues.securityDepositUsd = Number(configFields.security_deposit_local) / 100;
        } else if (configFields.security_deposit_usd) {
          configValues.securityDepositUsd = Number(configFields.security_deposit_usd) / 100;
        }
        if (configFields.cycle_length) {
          configValues.cycleLength = Number(configFields.cycle_length);
        }
        if (configFields.cycle_day) {
          configValues.cycleDay = Number(configFields.cycle_day);
        }
        if (configFields.max_members) {
          configValues.maxMembers = Number(configFields.max_members);
          console.log('Details - Extracted max_members from CircleConfig:', configValues.maxMembers);
        }
      } else {
        setRecoveryStatus(null);
      }
      console.log('Details - Config after Dynamic Fields:', configValues);

      // 3. Use direct fields from the circle object as a fallback
      if (configValues.contributionAmount === 0 && fields.contribution_amount) configValues.contributionAmount = Number(fields.contribution_amount) / 1e9;
      if (configValues.contributionAmountUsd === 0) {
        if (fields.contribution_amount_local) {
          configValues.contributionAmountUsd = Number(fields.contribution_amount_local) / 100;
        } else if (fields.contribution_amount_usd) {
          configValues.contributionAmountUsd = Number(fields.contribution_amount_usd) / 100;
        }
      }
      if (configValues.securityDeposit === 0 && fields.security_deposit) configValues.securityDeposit = Number(fields.security_deposit) / 1e9;
      if (configValues.securityDepositUsd === 0) {
        if (fields.security_deposit_local) {
          configValues.securityDepositUsd = Number(fields.security_deposit_local) / 100;
        } else if (fields.security_deposit_usd) {
          configValues.securityDepositUsd = Number(fields.security_deposit_usd) / 100;
        }
      }
      // Fallback for cycle info if not found earlier
      if (configValues.cycleLength === 0 && fields.cycle_length !== undefined) configValues.cycleLength = Number(fields.cycle_length);
      if (configValues.cycleDay === 1 && fields.cycle_day !== undefined) configValues.cycleDay = Number(fields.cycle_day);
      if (configValues.maxMembers === 3 && fields.max_members !== undefined) configValues.maxMembers = Number(fields.max_members);

      console.log('Details - Final Config Values:', configValues);

      // Check activation status: the circle's own is_active field, from the
      // object read above (as the dashboard and join page read it). Only an
      // object without a readable field falls back to every CircleActivated
      // event; when that cannot be read either, the status is unknown (null),
      // never "Awaiting activation".
      const lifecycle = resolveCircleLifecycleState(fields);
      let isActive: boolean | null = lifecycle.activeSource === 'field' ? lifecycle.isActive : null;
      if (isActive === null) {
        try {
          const activationEvents = await readAllEvents({
            MoveEventType: `${determinedPackageId}::njangi_circles::CircleActivated`,
          });
          isActive = activationEvents.some(event =>
            (event.parsedJson as { circle_id?: string })?.circle_id === id
          );
        } catch (error) {
          logSuiReadError('Details - Error checking activation:', error);
        }
      }
      console.log('Details - Circle activation status:', isActive);

      // Member count: the circle's own current_members (the contract adds the
      // admin and every member to it and takes removed members off), from the
      // object read above. Unreadable is unknown (null), never 0 or 1.
      const currentMembersField = fields.current_members;
      const actualMemberCount =
        (typeof currentMembersField === 'string' && /^\d+$/.test(currentMembersField)) ||
        (typeof currentMembersField === 'number' && Number.isSafeInteger(currentMembersField) && currentMembersField >= 0)
          ? Number(currentMembersField)
          : null;
      console.log(`Details - Member count: ${actualMemberCount ?? 'unknown'}`);

      let custodyWalletId: string | null = null;
      try {
        // Three-tier discovery — see custody-wallet-discovery.ts. Members
        // need this resolved to execute a passed emergency stop; the event-
        // only lookup went dark when RPC retention expired.
        //
        // The recovery coin type is NOT read here. This used to take it from
        // the wallet's `stablecoin_config.target_coin_type`, a field the
        // CustodyWallet struct does not have (every upgrade keeps the original
        // package's layout), and a configured coin is not a held one anyway.
        // resolveRecoveryCoinType reads what the wallet holds.
        const custodyResolution = await resolveCustodyWalletId({
          client: getReadingSuiClient(),
          circleId: id as string,
          packageId: determinedPackageId,
          userAddress,
          queryEvents: (params) => queryEventsCached(params),
        });
        custodyWalletId = custodyResolution?.walletId ?? null;
      } catch (error) {
        logSuiReadError('Details - Error fetching custody wallet info:', error);
      }
      
      // Set circle state
        setCircle({
          id: id as string,
        name: typeof fields.name === 'string' ? fields.name : '',
        admin: typeof fields.admin === 'string' ? fields.admin : '',
        contributionAmount: configValues.contributionAmount,
        contributionAmountUsd: configValues.contributionAmountUsd,
        // The CircleConfig's currency first: an unread creation event must not
        // turn a XAF circle into "USD settlement".
        currencyType:
          (typeof configFields?.currency_type === 'string' ? configFields.currency_type : '') ||
          circleCreationEventData?.currency_type ||
          'USD',
        securityDeposit: configValues.securityDeposit,
        securityDepositUsd: configValues.securityDepositUsd,
        cycleLength: configValues.cycleLength,
        cycleDay: configValues.cycleDay,
        maxMembers: configValues.maxMembers,
          currentMembers: actualMemberCount,
          isActive: isActive,
        started: circleStartedFromFields(fields),
        pausedAfterCycle: typeof fields.paused_after_cycle === 'boolean' ? fields.paused_after_cycle : null,
        custody: custodyWalletId ? { walletId: custodyWalletId } : undefined,
        });

    } catch (error) {
      // A failed read is not a gone circle: the page says so and offers a
      // retry instead of "Circle not found" (a circle already shown stays).
      setLoadError(true);
      // Transient cooldowns log quietly and skip the toast (self-heals on
      // refresh); only genuine failures surface to the user.
      if (!logSuiReadError('Details - Error fetching circle details:', error)) {
        toast.error('Error loading circle details');
      }
    } finally {
      setLoading(false);
    }
  };

  const fetchRecoveryStatus = useCallback(async () => {
    if (!id) return;

    setLoadingRecoveryStatus(true);
    try {
      const client = getReadingSuiClient();
      // The CircleConfig field of the circle's complete dynamic-field list,
      // Sui GraphQL first with JSON-RPC across every page as the fallback
      // (circle-config.ts). A failed read keeps the last known status (the
      // catch below); null means only that the list has no CircleConfig.
      setRecoveryStatus(parseRecoveryStatus(await getCircleConfigFields(client, id as string)));
      setRecoveryStatusReadFailed(false);
    } catch (error) {
      logSuiReadError('Details - Error refreshing recovery status:', error);
      setRecoveryStatusReadFailed(true);
    } finally {
      setLoadingRecoveryStatus(false);
    }
  }, [id]);

  const fetchRecoveryExecutionState = useCallback(async (packageIdOverride?: string) => {
    if (!id) {
      setRecoveryExecution(null);
      return;
    }

    setLoadingRecoveryExecution(true);
    try {
      const resolvedPackageId =
        packageIdOverride ||
        circlePackageId ||
        (await readCirclePackageId(id as string));

      if (!resolvedPackageId) {
        setRecoveryExecution(null);
        return;
      }

      if (!circlePackageId) {
        setCirclePackageId(resolvedPackageId);
      }

      // Read-only. Its queryEvents pages as JSON-RPC does (a limit gives the
      // first page); loadRecoveryExecutionStatus follows every page to the end.
      const client = getReadingSuiClient();
      const executionStatus = await loadRecoveryExecutionStatus({
        client,
        packageId: resolvedPackageId,
        circleId: id as string,
      });

      setRecoveryExecution(executionStatus);
      setRecoveryExecutionReadFailed(false);
    } catch (error) {
      // Keeps the last known execution; with none, the section says the
      // events could not be read rather than that there are none.
      setRecoveryExecutionReadFailed(true);
      logSuiReadError('Details - Error refreshing recovery execution state:', error);
    } finally {
      setLoadingRecoveryExecution(false);
    }
  }, [circlePackageId, id]);

  // The coin type a recovery unwinds — the type argument execute_recovery /
  // trigger_auto_release take, and the decimals the refund totals below are
  // formatted with — read from what the custody wallet holds (object reads,
  // once per wallet; the rule is in recovery-coin-type.ts). A wallet that
  // holds no stablecoin, as when every member paid in SUI, gets the network's
  // USDC type. It used to come from three event scans every poll, and none
  // of them describes an escrow-era wallet: StablecoinContributionMade is the
  // retired legacy rail, StablecoinDepositWithPrice carries the literal
  // "stablecoin" rather than a type, and StablecoinHoldingUpdated an
  // unprefixed name that resolveStablecoinMetadata misreads as SUI_USDE
  // (9 decimals) wherever SUI_USDE is unconfigured, as on testnet. A failed
  // read keeps the last known type; the handlers re-read the wallet before
  // signing when none is known.
  const custodyWalletIdForRecovery = circle?.custody?.walletId ?? null;
  // Keyed by wallet: Next reuses this page across circles, and another
  // circle's coin type must never reach this circle's transaction.
  const recoveryStablecoinType =
    recoveryCoinTypeRead && recoveryCoinTypeRead.walletId === custodyWalletIdForRecovery
      ? recoveryCoinTypeRead.coinType
      : null;
  useEffect(() => {
    if (!custodyWalletIdForRecovery) return;
    let cancelled = false;
    resolveRecoveryCoinType(
      getReadingSuiClient(),
      custodyWalletIdForRecovery,
      getCurrentCoinTypes().USDC,
    ).then(
      ({ coinType }) => {
        if (!cancelled) setRecoveryCoinTypeRead({ walletId: custodyWalletIdForRecovery, coinType });
      },
      (error) => {
        console.warn('[recovery] could not resolve the recovery coin type; the handlers re-read before signing', error);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [custodyWalletIdForRecovery]);

  const fetchRecoveryLivenessState = useCallback(async (nextInCommandOverride?: string | null) => {
    if (!membersTableId || !userAddress) {
      setViewerCanAutoReleaseFallback(false);
      setDelegateCanAutoReleaseFallback(false);
      setDelegateMembershipReadFor(null);
      return;
    }

    setLoadingRecoveryLiveness(true);
    try {
      const client = getReadingSuiClient();
      const configuredDelegate = nextInCommandOverride ?? recoveryStatus?.nextInCommand ?? null;
      const readEligibility = async (address: string | null | undefined): Promise<boolean> => {
        if (!address) {
          return false;
        }

        try {
          // The member's own fields from the members table: Sui GraphQL
          // first (it still answers when every JSON-RPC endpoint refuses
          // JSON-RPC, NJA-2830), JSON-RPC getDynamicFieldObject only when
          // GraphQL gives no confirmed answer; it throws when neither does.
          const member = await readMembersTableEntry(client, membersTableId, address);
          if (member === null) {
            // Verified absence => not eligible. Anything else is a failed
            // read, and returning false there hides the recovery
            // auto-release control with no explanation — on the one screen
            // a stuck circle needs.
            return false;
          }
          // Status 0 and no suspension_end_time, read at the member's own
          // level; a status or suspension that cannot be read throws, so it
          // is a failed read here, never permission.
          return memberEntryCanTriggerAutoRelease(member);
        } catch (err) {
          console.warn('[recovery] eligibility read failed for', address, err);
          throw err;
        }
      };

      const viewerEligibilityPromise = readEligibility(userAddress);
      const delegateEligibilityPromise = configuredDelegate
        ? normalizeAddress(configuredDelegate) === normalizeAddress(userAddress)
          ? viewerEligibilityPromise
          : readEligibility(configuredDelegate)
        : Promise.resolve(false);

      const [viewerEligible, delegateEligible] = await Promise.all([
        viewerEligibilityPromise,
        delegateEligibilityPromise,
      ]);

      setViewerCanAutoReleaseFallback(viewerEligible);
      setDelegateCanAutoReleaseFallback(delegateEligible);
      setDelegateMembershipReadFor(normalizeAddress(configuredDelegate) ?? '');
    } catch (error) {
      // Do NOT clobber to false. These flags gate the recovery
      // auto-release control; setting them false on a failed read hides
      // the escape hatch on the one screen a stuck circle needs, and says
      // "you are not eligible" when the truth is "we could not check".
      // Keep the last known values and let the retry settle it.
      logSuiReadError('Details - Error refreshing recovery liveness state:', error);
    } finally {
      setLoadingRecoveryLiveness(false);
    }
  }, [membersTableId, recoveryStatus?.nextInCommand, userAddress]);

  useEffect(() => {
    if (!id || !userAddress) return;

    void fetchRecoveryStatus();
    void fetchRecoveryExecutionState();
    // Recovery is a slow-moving safety status (liveness/grace windows are hours),
    // not a live feed — poll gently and skip while the tab is backgrounded. The
    // old 15s cadence on every open circle page was a top contributor to RPC
    // rate-limit cooldowns.
    const intervalId = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void fetchRecoveryStatus();
      void fetchRecoveryExecutionState();
    }, 60000);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [fetchRecoveryExecutionState, fetchRecoveryStatus, id, userAddress]);

  useEffect(() => {
    if (!membersTableId || !userAddress) {
      return;
    }

    void fetchRecoveryLivenessState();
  }, [fetchRecoveryLivenessState, membersTableId, recoveryStatus?.nextInCommand, userAddress]);

  const formatDate = (timestamp: number, useLocalTime = false) => {
    if (!timestamp) return 'Not set';
    return new Date(timestamp).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      timeZone: useLocalTime ? undefined : 'UTC' // Use local timezone when requested
    });
  };

  const formatRelativeDuration = (milliseconds: number) => {
    if (!Number.isFinite(milliseconds) || milliseconds <= 0) return 'Ready now';

    const totalSeconds = Math.ceil(milliseconds / 1000);
    const days = Math.floor(totalSeconds / 86400);
    const hours = Math.floor((totalSeconds % 86400) / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);

    if (days > 0) return `${days}d ${hours}h`;
    if (hours > 0) return `${hours}h ${minutes}m`;
    if (minutes > 0) return `${minutes}m`;
    return `${totalSeconds}s`;
  };

  // Format currency value based on currency type
  const formatCurrency = (amount: number, currencyType: string = 'USD') => {
    // Map currency codes to their formatting options
    const currencyFormats: Record<string, { 
      symbol: string; 
      locale: string; 
      code: string; 
      customFormat?: boolean;
      position?: 'before' | 'after';
    }> = {
      'USD': { symbol: '$', locale: 'en-US', code: 'USD' },
      'XAF': { symbol: 'FCFA', locale: 'fr-CM', code: 'XAF', customFormat: true, position: 'after' },
      'NGN': { symbol: '₦', locale: 'en-NG', code: 'NGN' },
      'EUR': { symbol: '€', locale: 'de-DE', code: 'EUR' },
      'GBP': { symbol: '£', locale: 'en-GB', code: 'GBP' },
      'CAD': { symbol: 'C$', locale: 'en-CA', code: 'CAD', customFormat: true, position: 'before' },
      'ZAR': { symbol: 'R', locale: 'en-ZA', code: 'ZAR', customFormat: true, position: 'before' },
      'KES': { symbol: 'KSh', locale: 'en-KE', code: 'KES', customFormat: true, position: 'before' },
      'EGP': { symbol: 'E£', locale: 'en-US', code: 'EGP', customFormat: true, position: 'before' },
      'MAD': { symbol: 'MAD', locale: 'en-US', code: 'MAD', customFormat: true, position: 'before' },
      'GHS': { symbol: 'GH₵', locale: 'en-GH', code: 'GHS', customFormat: true, position: 'before' }
    };

    const format = currencyFormats[currencyType] || currencyFormats['USD'];
    
    try {
      return new Intl.NumberFormat(format.locale, {
        style: 'currency',
        currency: format.code,
        minimumFractionDigits: 0,
        maximumFractionDigits: 2,
      }).format(amount);
    } catch {
      // Fallback for unsupported locales
      return `${format.symbol}${amount.toFixed(2)}`;
    }
  };

  // Format USD value
  const formatUSD = formatUsd;

  // A circle's contribution or deposit in its own coin, from its pinned
  // terms, as the contribute page shows it. A dollar figure is added only
  // when it is the circle's own recorded amount and agrees with the coin
  // amount (agreeingUsdCents); otherwise the coin amount alone. Nothing that
  // was not read is shown as 0, a default price or a conversion.
  const renderCircleAmount = (which: 'contribution' | 'deposit', className: string) => {
    if (coinTerms.status === 'loading') {
      return <p className={className}>Loading…</p>;
    }
    if (coinTerms.status === 'unknown') {
      return (
        <p className={className}>
          <span className="text-soot-2">{"Couldn't read the circle's coin terms"}</span>
          <button
            type="button"
            onClick={reloadCoinTerms}
            className="ms-2 text-[15px] font-semibold text-soot underline underline-offset-4"
          >
            Try again
          </button>
        </p>
      );
    }
    const recordedCents =
      (which === 'contribution' ? recordedAmounts?.contributionCents : recordedAmounts?.depositCents) ?? null;
    const recordedCurrency = recordedAmounts?.currencyType ?? null;
    if (coinTerms.status === 'unpinned') {
      // A circle from before v11 pins no coin: its own recorded amount in its
      // currency, or unknown when either was not read.
      return (
        <p className={className}>
          {recordedCents !== null && recordedCurrency !== null
            ? formatCurrency(Number(recordedCents) / 100, recordedCurrency)
            : 'Unknown'}
        </p>
      );
    }
    // The coin amount, with the recorded dollar amount only when they agree
    // (circle-amount-display.ts pinnedAmountText).
    const shown = pinnedAmountText(coinTerms, which, recordedAmounts);
    if (shown === null) {
      return <p className={className}>{UNSUPPORTED_COIN_LABEL}</p>;
    }
    if (coinTerms.symbol !== 'SUI') {
      return <p className={className}>{shown}</p>;
    }
    // A SUI circle: the SUI price only as read (a cached read says so),
    // otherwise labelled unavailable; never a default rate.
    const isPriceStale = priceService.isPriceStale();
    return (
      <Tooltip.Provider>
        <Tooltip.Root>
          <Tooltip.Trigger asChild>
            <p className={`${className} cursor-help`}>{shown}</p>
          </Tooltip.Trigger>
          <Tooltip.Portal>
            <Tooltip.Content
              className="rounded-xl bg-night px-3 py-2 text-sm text-mist shadow-lg"
              sideOffset={5}
            >
              <div className="space-y-1">
                <p>Paid in SUI, the coin this circle pins on chain.</p>
                <p>
                  {suiPrice === null
                    ? 'Current SUI price unavailable'
                    : `Current SUI price: 1 SUI = ${formatUSD(suiPrice)}${isPriceStale ? ' (cached)' : ''}`}
                </p>
              </div>
              <Tooltip.Arrow className="fill-night" />
            </Tooltip.Content>
          </Tooltip.Portal>
        </Tooltip.Root>
      </Tooltip.Provider>
    );
  };

  const copyToClipboard = async (text: string, type: 'id' | 'link') => {
    try {
      if (type === 'id') {
        if ((await copyTextToClipboard(text)) === 'failed') {
          toast.error(manualCopyMessage('text', text), { duration: 12000 });
          return;
        }
        setCopiedId(true);
        toast.success('Circle ID copied to clipboard!');
        setTimeout(() => setCopiedId(false), 2000);
      } else if (type === 'link') {
        const shareLink = `${window.location.origin}/circle/${text}/join`;
        if ((await copyTextToClipboard(shareLink)) === 'failed') {
          toast.error(manualCopyMessage('invite link', shareLink), { duration: 12000 });
          return;
        }
        toast.success('Invite link copied to clipboard!');
      }
    } catch (err: unknown) {
      console.error('Failed to copy:', err);
      toast.error('Failed to copy to clipboard');
    }
  };

  const shortenId = (id: string) => {
    if (!id) return '';
    return `${id.slice(0, 10)}...${id.slice(-8)}`;
  };


  // The current round, read after the circle (useCurrentRounds), for the
  // "Next payout" card. Only an active circle between laps' ends has one
  // that matters; for any other the lifecycle alone answers.
  const currentRounds = useCurrentRounds(
    circle && circle.isActive === true && circle.pausedAfterCycle !== true ? [circle.id] : [],
    getCurrentNetwork() as NetworkType,
    circle,
  );

  // The same round, with its members and who has paid, for the ring and the
  // payout order (useCircleRound). Read for any circle that has started; a
  // circle that never started has no round to read.
  const circleRound = useCircleRound(
    circle && circle.started !== 'never-started' ? circle.id : null,
    getCurrentNetwork() as NetworkType,
    circle,
  );

  if (authLoading || !isAuthenticated || !account) {
    return null;
  }

  const isAdmin = circle?.admin === userAddress;
  const recoveryProposal = recoveryStatus?.proposal ?? null;
  const recoveryProposalUi = recoveryProposal
    ? getRecoveryProposalUiState({
        proposal: recoveryProposal,
        userAddress,
      })
    : null;
  const recoveryProposalPassed = recoveryProposalUi?.isPassed ?? false;
  const recoveryProposalFailed = recoveryProposalUi?.isFailed ?? false;
  const recoveryDeadlinePassed = recoveryProposalUi?.isDeadlinePassed ?? false;
  const currentUserVote = recoveryProposalUi?.currentUserVote ?? null;
  const currentUserEligibleToVote = recoveryProposalUi?.currentUserEligibleToVote ?? false;
  const canVoteOnRecoveryProposal = recoveryProposalUi?.canVote ?? false;
  // A stop vote that needs people now: open and not yet decided, or passed
  // with the circle not stopped yet (the same condition as the Stop card
  // below). A vote that ran out asks nothing of anyone. While one is live it
  // leads the stage and sits first on the page, under the #stop-vote anchor.
  const circleNotStoppedYet = (recoveryStatus?.rawState ?? 1) < 2;
  const stopVoteOpen = Boolean(recoveryProposal) && recoveryProposalUi?.phase === 'pending' && circleNotStoppedYet;
  const stopVotePassed = Boolean(recoveryProposal) && recoveryProposalPassed && circleNotStoppedYet;
  const stopVoteLive = stopVoteOpen || stopVotePassed;
  // A vote that ran out without passing no longer blocks a new one.
  const canCallStopVote =
    isMemberStopVoteEnabled()
    && !isAdmin
    && viewerCanAutoReleaseFallback
    && (recoveryStatus?.rawState === 0 || (recoveryStatus?.rawState === 1 && recoveryProposalFailed));
  const autoReleaseUi = getRecoveryAutoReleaseUiState({
    recoveryStatus,
    adminAddress: circle?.admin,
    userAddress,
    viewerIsEligibleActiveMember: viewerCanAutoReleaseFallback,
    delegateIsEligibleActiveMember: delegateCanAutoReleaseFallback,
  });
  // Before Start, a missing delegate is one the organizer still has to
  // choose (Start needs one), not "no delegate goes first".
  const awayDelegate = circlePageDelegateState(
    awayDelegateState(
      autoReleaseUi.delegateStatus,
      delegateMembershipReadFor !== null
        && delegateMembershipReadFor === (normalizeAddress(recoveryStatus?.nextInCommand) ?? ''),
    ),
    circle?.started,
  );
  const recoveryStablecoinMeta = resolveStablecoinMetadata(recoveryStablecoinType);
  const canTriggerAutoRelease = autoReleaseUi.viewerCanTrigger;
  const recoveryExecutionStarted = Boolean(recoveryExecution?.startedAt);
  const recoveryExecutionCompleted = Boolean(recoveryExecution?.completedAt) || recoveryStatus?.rawState === 3;
  // Null decimals: a coin the app does not support, named but never scaled.
  const formatRecoveryAssetAmount = (rawAmount: bigint, decimals: number | null, label: string) =>
    decimals === null
      ? `${label} (${UNSUPPORTED_COIN_LABEL})`
      : `${(Number(rawAmount) / 10 ** decimals).toLocaleString(undefined, {
          minimumFractionDigits: 0,
          maximumFractionDigits: decimals === 9 ? 4 : 2,
        })} ${label}`;
  const shouldShowRecoverySection = Boolean(
    recoveryProposal
      || recoveryExecution
      || recoveryStatus?.autoReleaseEnabled
      || recoveryStatus?.rawState === 2
      || recoveryStatus?.rawState === 3,
  );
  // The safety cards in full only when they matter: a vote open or passed,
  // the circle stopped or refunding, or the away period run out. Otherwise
  // one line (safety-disclosure.ts). Every circle has its settings on chain,
  // so none read back is a failed read, never "nothing needs you".
  const circleSafetyView = safetyView({
    statusKnown: recoveryStatus !== null,
    readFailed: recoveryStatusReadFailed || (!loadingRecoveryStatus && recoveryStatus === null),
    rawState: recoveryStatus?.rawState ?? null,
    proposalPhase: recoveryProposal && recoveryProposalUi ? recoveryProposalUi.phase : null,
    refundsStarted: recoveryExecutionStarted,
    awayPeriodOver: autoReleaseUi.ready,
  });
  const safetyCardsOpen = circleSafetyView.kind === 'full' || (circleSafetyView.kind === 'quiet' && safetyExpanded);
  // One status for the header, from the circle state read above: its own
  // is_active and current_cycle, and the CircleConfig's recovery_state
  // (circle-status-badge.ts). Two badges used to say "Awaiting activation"
  // and "Active" at once.
  const headerStatus = circle
    ? circleStatusBadge({
        isActive: circle.isActive,
        started: circle.started,
        recoveryRawState: recoveryStatus?.rawState,
        pausedAfterCycle: circle.pausedAfterCycle,
        closedByOrganizer: completionRecord !== null ? true : completionReadFailed ? null : false,
      })
    : null;
  // When rounds are due and who collects, in plain words (circle-schedule-summary.ts).
  const schedule = circle
    ? circleScheduleSummary({
        cycleLength: circle.cycleLength,
        cycleDay: circle.cycleDay,
        members: scheduleMemberCount(circle),
        started: circle.started,
      })
    : null;
  // "Next payout" from the chain state read (next-payout.ts), never the
  // circle object's next_payout_time, which the round model leaves behind.
  const nextPayout = circle
    ? nextPayoutView({
        isActive: circle.isActive,
        pausedAfterCycle: circle.pausedAfterCycle,
        started: circle.started,
        round: currentRounds[circle.id] ?? 'loading',
      })
    : null;
  // The safety cards: a recessed panel, a plain label. No card in a card.
  const detailCardClass = 'rounded-2xl bg-paper-sunk';
  const detailLabelClass = 'text-[15px] font-semibold text-soot-2';

  // The contract decides who may call one (an active member with a deposit,
  // who has not had the pot this lap); its refusals are in
  // user-error-messages.ts.
  const handleCallStopVote = () => {
    if (!circle || !account) {
      toast.error('Circle or account information is unavailable.');
      return;
    }
    if (recoveryInFlightRef.current.vote) return;

    setRecoveryConfirmation({
      title: 'Call a stop vote?',
      message: `${CALL_STOP_VOTE_LINE} ${STOP_REFUND_LINE}`,
      confirmText: 'Call the vote',
      confirmButtonVariant: 'warning',
      onConfirm: async () => {
        if (recoveryInFlightRef.current.vote) return;
        recoveryInFlightRef.current.vote = true;
        setIsSubmittingRecoveryVote(true);
        const toastId = 'call-stop-vote';

        try {
          toast.loading('Calling the stop vote…', { id: toastId });
          const { digest } = await ZkLoginClient.getInstance().proposeEmergencyStop(account, {
            circleId: circle.id,
            network: getCurrentNetwork(),
          });
          toast.success('The stop vote is open. Cast your own vote below.', { id: toastId });
          await waitForTxIndexed(getReadingSuiClient(), digest);
          await Promise.all([fetchCircleDetails(), fetchRecoveryStatus()]);
        } catch (error) {
          console.error('Details - Failed to call a stop vote:', error);
          if (error instanceof ZkLoginError && error.requireRelogin) {
            router.push('/');
            return;
          }
          toast.error(
            moveAbortUserMessage(error)
              ?? humanizeErrorMessage(error instanceof Error ? error.message : '', 'Failed to call the stop vote'),
            { id: toastId },
          );
        } finally {
          recoveryInFlightRef.current.vote = false;
          setIsSubmittingRecoveryVote(false);
        }
      },
    });
  };

  const handleVoteEmergencyStop = (yesVote: boolean) => {
    if (!circle || !account) {
      toast.error('Circle or account information is unavailable.');
      return;
    }
    if (recoveryInFlightRef.current.vote) return;

    setRecoveryConfirmation({
      title: `Vote ${yesVote ? 'yes' : 'no'} in the stop vote?`,
      message: `You're voting ${yesVote ? 'yes' : 'no'} on stopping this circle. You can't change your vote afterwards.`,
      confirmText: yesVote ? 'Vote yes' : 'Vote no',
      confirmButtonVariant: yesVote ? 'warning' : 'primary',
      onConfirm: async () => {
        if (recoveryInFlightRef.current.vote) return;
        recoveryInFlightRef.current.vote = true;
        setIsSubmittingRecoveryVote(true);
        const toastId = `vote-recovery-${yesVote ? 'yes' : 'no'}`;

        try {
          toast.loading(`Submitting ${yesVote ? 'approval' : 'rejection'} vote...`, { id: toastId });
          const zkLoginClient = ZkLoginClient.getInstance();
          const { digest } = await zkLoginClient.voteEmergencyStop(account, {
            circleId: circle.id,
            yesVote,
            network: getCurrentNetwork(),
          });

          toast.success(`Your ${yesVote ? 'approval' : 'rejection'} vote was recorded.`, { id: toastId });
          // Re-read once the node has the vote, or the tally shows the old count.
          await waitForTxIndexed(getReadingSuiClient(), digest);
          await Promise.all([
            fetchCircleDetails(),
            fetchRecoveryStatus(),
            fetchRecoveryExecutionState(),
            fetchRecoveryLivenessState(),
          ]);
        } catch (error) {
          console.error('Details - Failed to vote on recovery proposal:', error);
          if (error instanceof ZkLoginError && error.requireRelogin) {
            router.push('/');
            return;
          }
          toast.error(
            moveAbortUserMessage(error) ?? humanizeErrorMessage(error instanceof Error ? error.message : '', 'Failed to cast vote'),
            { id: toastId },
          );
        } finally {
          recoveryInFlightRef.current.vote = false;
          setIsSubmittingRecoveryVote(false);
        }
      },
    });
  };

  // The type argument execute_recovery / trigger_auto_release are signed
  // with, or null after telling the member why there is none. The rule lives
  // in recovery-coin-type.ts: the coin the wallet holds; the network's USDC
  // when every read succeeded and the wallet holds no stablecoin (a circle
  // whose members all paid in SUI); an error, never a guess, when the wallet
  // could not be read. The read behind recoveryStablecoinType may not have
  // answered yet, or may have failed, so a missing type is read again here.
  const recoveryCoinTypeForSigning = async (walletId: string): Promise<string | null> => {
    if (recoveryCoinTypeRead?.walletId === walletId) return recoveryCoinTypeRead.coinType;
    try {
      const { coinType } = await resolveRecoveryCoinType(
        getReadingSuiClient(),
        walletId,
        getCurrentCoinTypes().USDC,
      );
      setRecoveryCoinTypeRead({ walletId, coinType });
      return coinType;
    } catch (error) {
      console.error('Details - Recovery coin type unavailable:', error);
      toast.error(recoveryCoinTypeErrorMessage(error));
      return null;
    }
  };

  const handleTriggerAutoRelease = async () => {
    if (!circle || !circle.custody?.walletId || !account) {
      toast.error('Recovery wallet information is unavailable.');
      return;
    }
    if (recoveryInFlightRef.current.autoRelease) return;
    const walletId = circle.custody.walletId;

    const resolvedStablecoinType = await recoveryCoinTypeForSigning(walletId);
    if (!resolvedStablecoinType) return;
    // Checked again after the lookup: an earlier click's dialog may have been
    // confirmed while it ran.
    if (recoveryInFlightRef.current.autoRelease) return;

    setRecoveryConfirmation({
      title: 'Stop the circle now?',
      message: 'This stops the circle and gives every member their recorded security deposit back.',
      confirmText: 'Stop the circle',
      confirmButtonVariant: 'warning',
      onConfirm: async () => {
        if (recoveryInFlightRef.current.autoRelease) return;
        recoveryInFlightRef.current.autoRelease = true;
        setIsSubmittingAutoRelease(true);
        const toastId = 'stop-circle-organizer-away';

        try {
          toast.loading('Stopping the circle…', { id: toastId });
          const zkLoginClient = ZkLoginClient.getInstance();
          await zkLoginClient.triggerAutoRelease(account, {
            circleId: circle.id,
            walletId,
            stablecoinType: resolvedStablecoinType,
            network: getCurrentNetwork(),
          });

          toast.success('The circle is stopped.', { id: toastId });
          await Promise.all([
            fetchCircleDetails(),
            fetchRecoveryStatus(),
            fetchRecoveryExecutionState(),
            fetchRecoveryLivenessState(),
          ]);
        } catch (error) {
          console.error('Details - Failed to trigger auto-release:', error);
          if (error instanceof ZkLoginError && error.requireRelogin) {
            router.push('/');
            return;
          }
          toast.error(error instanceof Error ? error.message : 'Couldn’t stop the circle', { id: toastId });
        } finally {
          recoveryInFlightRef.current.autoRelease = false;
          setIsSubmittingAutoRelease(false);
        }
      },
    });
  };

  const handleExecuteRecoveryAsMember = async () => {
    // execute_recovery is PERMISSIONLESS once the member vote passes — the
    // contract asserts only that the proposal passed, never who the sender
    // is. The UI used to offer it to the admin alone, which quietly
    // reintroduced the dependency the emergency stop exists to remove: an
    // admin who vanished after the vote left members unable to reach their
    // own approved refund through the product.
    if (!circle || !circle.custody?.walletId || !account) {
      toast.error('Recovery wallet information is unavailable. Refresh and try again.');
      return;
    }
    if (recoveryInFlightRef.current.execute) return;
    const walletId = circle.custody.walletId;

    const resolvedStablecoinType = await recoveryCoinTypeForSigning(walletId);
    if (!resolvedStablecoinType) return;
    // Checked again after the lookup: an earlier click's dialog may have been
    // confirmed while it ran.
    if (recoveryInFlightRef.current.execute) return;

    setRecoveryConfirmation({
      title: 'Stop the circle now?',
      message: "This stops the circle and sends every security deposit back to the member who paid it. It can't be undone.",
      confirmText: 'Stop the circle',
      confirmButtonVariant: 'danger',
      onConfirm: async () => {
        if (recoveryInFlightRef.current.execute) return;
        recoveryInFlightRef.current.execute = true;
        setIsExecutingRecovery(true);
        const toastId = 'execute-recovery-member';

        try {
          toast.loading('Stopping the circle…', { id: toastId });
          const zkLoginClient = ZkLoginClient.getInstance();
          const { digest } = await zkLoginClient.executeRecovery(account, {
            circleId: circle.id,
            walletId,
            stablecoinType: resolvedStablecoinType,
            network: getCurrentNetwork(),
          });

          toast.success('The circle has stopped. Security deposits have been returned.', { id: toastId });
          // Re-read once the node has the stop, or the Execute button stays up.
          await waitForTxIndexed(getReadingSuiClient(), digest);
          await Promise.all([
            fetchCircleDetails(),
            fetchRecoveryStatus(),
            fetchRecoveryExecutionState(),
            fetchRecoveryLivenessState(),
          ]);
        } catch (error) {
          console.error('Details - Failed to execute recovery:', error);
          if (error instanceof ZkLoginError && error.requireRelogin) {
            router.push('/');
            return;
          }
          toast.error(
            moveAbortUserMessage(error)
              ?? humanizeErrorMessage(error instanceof Error ? error.message : '', "Couldn't stop the circle"),
            { id: toastId },
          );
        } finally {
          recoveryInFlightRef.current.execute = false;
          setIsExecutingRecovery(false);
        }
      },
    });
  };

  // claim_own_refund<T>: the signer's own recorded deposit, once the circle
  // is stopped. The organizer's close and the recovery normally chain
  // refund_asset for everyone; this is the member's own path when a deposit
  // is still recorded for them (a stop recorded without the refund, or a
  // deposit in another coin). Pays the signer only; a no-op otherwise.
  const handleClaimOwnRefund = async () => {
    if (!circle || !circle.custody?.walletId || !account) {
      toast.error('Recovery wallet information is unavailable. Refresh and try again.');
      return;
    }
    if (claimRefundInFlightRef.current) return;
    const walletId = circle.custody.walletId;
    const coinType = await recoveryCoinTypeForSigning(walletId);
    if (!coinType) return;
    if (claimRefundInFlightRef.current) return;
    claimRefundInFlightRef.current = true;
    setIsClaimingOwnRefund(true);
    const toastId = 'claim-own-refund';

    try {
      toast.loading('Sending your security deposit back...', { id: toastId });
      const { digest } = await ZkLoginClient.getInstance().claimOwnRefund(account, {
        circleId: circle.id,
        walletId,
        stablecoinType: coinType,
        network: getCurrentNetwork(),
      });
      toast.success('Done. If a security deposit was still recorded for you, it is back in your wallet.', { id: toastId });
      await waitForTxIndexed(getReadingSuiClient(), digest);
      await Promise.all([fetchCircleDetails(), fetchRecoveryStatus(), fetchRecoveryExecutionState()]);
    } catch (error) {
      console.error('Details - Failed to claim own refund:', error);
      if (error instanceof ZkLoginError && error.requireRelogin) {
        // Say why before leaving: the loading toast used to follow the member
        // to the home page with no word about what happened.
        toast.error('Your sign-in has expired. Sign in again, then come back to get your security deposit back. Nothing was sent.', { id: toastId });
        router.push('/');
        return;
      }
      toast.error(
        moveAbortUserMessage(error)
          ?? humanizeErrorMessage(error instanceof Error ? error.message : '', 'Could not send your security deposit back'),
        { id: toastId },
      );
    } finally {
      claimRefundInFlightRef.current = false;
      setIsClaimingOwnRefund(false);
    }
  };

  // ── The circle, live: the ring, the payout order and this viewer's one
  // next step. Display only. Who owes what comes from the same helpers the
  // round panel uses (resolveEscrowStage, resolveRoundMemberStatus), fed by
  // the round read above; nothing here signs, and every button is a link to
  // the page where the action lives.
  const roundRead = circleRound.round;
  const roundState = roundRead.status === 'round' ? roundRead.state : null;
  const roundContributors = roundRead.status === 'round' ? roundRead.contributors : [];
  const viewerLower = (userAddress ?? '').toLowerCase();
  const roundStage: EscrowStage = resolveEscrowStage({
    loading: roundRead.status === 'loading',
    state: roundState,
    paidSoFar: roundState?.contributorsSoFar ?? 0,
    totalRequired: roundState?.requiredContributors ?? 0,
    chainNowMs: roundRead.status === 'round' ? roundRead.chainNowMs : null,
  });
  const viewerRoundStatus = resolveRoundMemberStatus({
    stage: roundStage,
    loadError: roundRead.status === 'unknown',
    userHasPaid: !!viewerLower && roundContributors.some((c) => c.toLowerCase() === viewerLower),
    isUserRecipient: !!viewerLower && !!roundState?.recipient && roundState.recipient.toLowerCase() === viewerLower,
    isRoundMember:
      roundState && roundState.members.length > 0
        ? roundState.members.some((m) => m.toLowerCase() === viewerLower)
        : null,
  });
  const roundIsOpen =
    roundStage === 'in-progress' || roundStage === 'stalled' || roundStage === 'full-waiting-for-claim';
  const memberLabel = (address: string): string => {
    const label = whoseTurnLabel({
      recipient: address,
      viewer: userAddress ?? null,
      memberNames: circleRound.names,
      adminAddress: circle?.admin,
    });
    switch (label.kind) {
      case 'you':
        return 'You';
      case 'name':
        return label.name;
      case 'organizer':
        return 'The organizer';
      case 'address':
        return shortenId(label.address);
      default:
        return '';
    }
  };
  const lapDone = circle?.pausedAfterCycle === true;
  const ringSeats: RingSeat[] =
    circle && roundState && roundState.members.length > 0
      ? roundRingSeats({
          members: roundState.members,
          recipient: roundState.recipient,
          contributors: roundContributors,
          viewer: userAddress,
          // The seat shows an initial: "O" for the organizer, a place number
          // for an account with no name.
          labelFor: (address) => {
            const label = memberLabel(address);
            return label === 'The organizer' ? 'Organizer' : /^0x/i.test(label) ? '' : label;
          },
          collected: roundState.claimed,
          lapDone,
          hidePaid: !roundIsOpen && roundStage !== 'claim-expired',
        })
      : circle
        ? placeholderSeats(circle.currentMembers, circle.maxMembers, lapDone)
        : [];
  const orderKnown = !!roundState && roundState.members.length > 0;
  const orderRows: PayoutOrderRow[] = orderKnown
    ? ringSeats.map((seat) => ({
        id: seat.id,
        name: memberLabel(seat.id),
        you: seat.you,
        turn: seat.turn === 'open' ? 'upcoming' : seat.turn,
        share: !roundIsOpen ? undefined : seat.turn === 'current' ? 'none' : seat.paid ? 'paid' : 'due',
      }))
    : [];
  const roundCoin = roundRead.status === 'round'
    ? resolveEscrowCoin(roundRead.state, roundRead.summary, getCurrentNetwork() as NetworkType)
    : null;
  const roundAmount = (base: string): string | null => {
    const text = formatEscrowAmount(base, roundCoin, UNSUPPORTED_COIN_LABEL);
    return text === '—' ? null : text;
  };
  const shareText = roundState ? roundAmount(roundState.contributionAmount) : null;
  const potNowText = roundState ? roundAmount(potBaseUnits(roundState)) : null;
  const potFullText = (() => {
    if (!roundState) return null;
    try {
      return roundAmount((BigInt(roundState.contributionAmount) * BigInt(roundState.requiredContributors)).toString());
    } catch {
      return null;
    }
  })();
  const recipientName = roundState?.recipient ? memberLabel(roundState.recipient) : null;
  const collectedCount = ringSeats.filter((seat) => seat.turn === 'collected').length;
  // The ring's centre while no pot is filling: how far the lap has come, or
  // how many places are taken before the circle starts.
  const ringCount: { amount: string; note: string } | null = !circle
    ? null
    : orderKnown
      ? { amount: `${collectedCount} of ${ringSeats.length}`, note: 'collected this lap' }
      : circle.currentMembers !== null
        ? lapDone
          ? { amount: `${circle.currentMembers} of ${circle.currentMembers}`, note: 'collected this lap' }
          : { amount: `${circle.currentMembers} of ${circle.maxMembers}`, note: 'places taken' }
        : null;
  const ringLabel = circle
    ? orderKnown
      ? `${circle.name}: ${ringSeats.length} members seated in payout order. ${collectedCount} have collected this lap.${
          roundIsOpen && recipientName
            ? ` This round pays ${recipientName === 'You' ? 'you' : recipientName}; ${roundState?.contributorsSoFar ?? 0} of ${roundState?.requiredContributors ?? 0} shares are in.`
            : ''
        }`
      : `${circle.name}: ${circle.currentMembers ?? 'an unknown number of'} of ${circle.maxMembers} places taken.`
    : '';
  const contributeHref = circle ? `/circle/${circle.id}/contribute` : '/dashboard';
  const manageHref = circle ? `/circle/${circle.id}/manage` : '/dashboard';
  const manageLink = isAdmin ? { href: manageHref, label: 'Manage circle' } : null;
  const circleEnded = recoveryStatus?.rawState === 2 || recoveryStatus?.rawState === 3;
  // The viewer's own deposit in an ended circle. With no record to go by (no
  // pinned terms), "no deposit record" says nothing about their deposit.
  const endedDepositView: EndedDepositView =
    endedDepositRead.status === 'read' && endedDepositRead.deposit.kind === 'none' && coinTerms.status !== 'pinned'
      ? coinTerms.status === 'loading' ? { status: 'loading' } : { status: 'not-recorded' }
      : endedDepositRead;
  const formatEndedDepositAmount = (amountRaw: string, coinType: string | null): string | null => {
    const network = getCurrentNetwork() as NetworkType;
    const coin = coinType
      ? resolveSupportedCoin(coinType, network)
      : coinTerms.status === 'pinned' ? resolveSupportedCoin(coinTerms.coinType, network) : null;
    return coin ? formatSupportedCoinAmount(amountRaw, coin) : null;
  };
  const endedDepositCopy = circleEnded
    ? endedCircleCopy({
        ending: completionRecord
          ? { kind: 'closed-by-organizer', completedAtMs: completionRecord.completedAtMs, cycleNo: completionRecord.cycleNo }
          : completionReadFailed ? { kind: 'unknown' } : { kind: 'stopped' },
        view: endedDepositView,
        formatAmount: formatEndedDepositAmount,
        formatDate: (ms) => formatDate(ms, true),
      })
    : null;
  const endedDeposit = endedDepositView.status === 'read' ? endedDepositView.deposit : null;
  // "Get my security deposit back" shows where it always did: a stopped circle
  // (not yet marked refunded) that carries no stop vote. It also shows on any
  // stopped circle, stopped by vote included, when the chain says this
  // member's deposit record is still held: `claim_own_refund` allows the claim
  // in both stopped states (2 and 3) and pays only the signer's own record.
  // The old rule left such a member with "has not come back yet" and no way
  // to act. Only where the button shows may the page point to it.
  const showClaimOwnRefund = claimOwnRefundVisible({
    signedIn: Boolean(account),
    recoveryRawState: recoveryStatus?.rawState,
    hasStopVote: Boolean(recoveryProposal),
    deposit: endedDeposit?.kind ?? null,
  });
  const stopVoteHash = `#${STOP_VOTE_ANCHOR}`;
  const yesVotesSoFar = recoveryProposal
    ? `${recoveryProposal.yesVotes} of ${recoveryProposal.majorityThreshold} yes votes needed so far.`
    : '';
  // The stop vote as this viewer's next step (who can do what is the
  // contract's rule: voters are the members active when the vote was called,
  // one vote each; once it passes, execute_recovery checks no sender and
  // refunds every recorded security deposit in the same transaction).
  const stopVoteStep: CircleNextStep | null = !stopVoteLive || !recoveryProposal
    ? null
    : stopVotePassed
      ? {
          headline: { title: 'The stop vote passed', detail: null },
          sentence:
            'The vote passed. Anyone in the circle can now stop it, and stopping sends every security deposit back to the member who paid it.',
          action: { kind: 'link', href: stopVoteHash, label: 'See how to stop the circle', tone: 'gold' },
        }
      : canVoteOnRecoveryProposal
        ? {
            headline: {
              title: 'A stop vote is open',
              detail: `${yesVotesSoFar} Voting closes ${formatDate(recoveryProposal.deadline, true)}.`,
            },
            sentence: 'A vote to stop this circle is open. Read what stopping means, then vote.',
            action: { kind: 'link', href: stopVoteHash, label: 'Read and vote', tone: 'gold' },
          }
        : {
            headline: {
              title: 'A stop vote is open',
              detail: `Voting closes ${formatDate(recoveryProposal.deadline, true)}.`,
            },
            sentence: currentUserVote
              ? `You voted ${currentUserVote.approved ? 'yes' : 'no'}. ${yesVotesSoFar}`
              : `A vote to stop this circle is open. Only members who were active when it was called can vote, and you are not one of them. ${yesVotesSoFar}`,
            action: { kind: 'link', href: stopVoteHash, label: 'See the vote', tone: 'quiet' },
          };
  const roundNextStep: CircleNextStep = (() => {
    if (!circle) return { sentence: '' };
    if (circleEnded) {
      const depositHref = '#your-deposit';
      if (endedDeposit?.kind === 'held' && showClaimOwnRefund) {
        return {
          sentence: 'This circle has ended. Your security deposit has not come back yet, and you can get it back now.',
          action: { kind: 'link', href: depositHref, label: 'Get my security deposit back', tone: 'gold' },
          secondary: manageLink,
        };
      }
      return {
        sentence:
          endedDeposit?.kind === 'returned'
            ? 'This circle has ended. Your security deposit was sent back to you.'
            : endedDeposit?.kind === 'held'
              ? 'This circle has ended. Your security deposit has not come back yet.'
              : endedDeposit?.kind === 'none'
                ? 'This circle has ended. You had no security deposit in it.'
                : recoveryStatus?.rawState === 3
                  ? 'This circle has ended, and the security deposits were returned.'
                  : 'This circle has ended. See below whether your security deposit has come back.',
        action: {
          kind: 'link',
          href: endedDeposit?.kind === 'returned' || endedDeposit?.kind === 'none' ? '#what-happened' : depositHref,
          label: endedDeposit?.kind === 'returned' || endedDeposit?.kind === 'none' ? 'See what happened' : 'Your security deposit',
          tone: 'quiet',
        },
        secondary: manageLink,
      };
    }
    if (circle.isActive === null) {
      return {
        sentence: "We couldn't read this circle's status, so we can't say what is due. Nothing has changed in your circle.",
        action: { kind: 'retry', label: 'Try again', onClick: () => void fetchCircleDetails() },
        secondary: manageLink,
      };
    }
    if (!circle.isActive) {
      if (circle.started === 'never-started') {
        return isAdmin
          ? {
              sentence:
                'Your circle has not started. Approve members, check that every security deposit is in, then start it.',
              action: { kind: 'link', href: manageHref, label: 'Set up and start the circle', tone: 'gold' },
              secondary: { href: contributeHref, label: 'Your security deposit' },
            }
          : {
              sentence:
                'Each member pays a security deposit before the organizer can start the circle. Check that yours is in.',
              action: { kind: 'link', href: contributeHref, label: 'Your security deposit', tone: 'gold' },
            };
      }
      return {
        sentence: isAdmin
          ? "This circle isn't running. See what it needs on the manage page."
          : "Nothing to do: this circle isn't running.",
        action: isAdmin ? { kind: 'link', href: manageHref, label: 'Manage circle', tone: 'gold' } : undefined,
      };
    }
    if (lapDone) {
      return isAdmin
        ? {
            sentence: 'The lap is complete. Start the next lap when your members are ready, then open its first round.',
            action: { kind: 'link', href: manageHref, label: 'Start the next lap', tone: 'gold' },
          }
        : { sentence: 'Nothing to do: the organizer starts the next lap.' };
    }
    const organizerOpens = (sentence: string, label: string): CircleNextStep =>
      isAdmin
        ? { sentence, action: { kind: 'link', href: manageHref, label, tone: 'gold' } }
        : { sentence: 'Nothing to do: the organizer opens the next round.' };
    switch (viewerRoundStatus) {
      case 'checking':
        return { sentence: 'Checking this round…', secondary: manageLink };
      case 'unknown':
        return {
          sentence: "We couldn't check this round, so we can't say whether anything is due. Nothing has changed in your circle.",
          action: { kind: 'retry', label: 'Try again', onClick: circleRound.reload },
          secondary: manageLink,
        };
      case 'no-round':
        return organizerOpens('No round is open. Open the next round so members can pay in.', 'Open the next round');
      case 'due':
        return {
          sentence: `Your share${shareText ? ` of ${shareText}` : ''} is due. It goes into ${
            recipientName ? `${recipientName === 'The organizer' ? "the organizer's" : `${recipientName}'s`} payout` : "this round's pot"
          }.`,
          action: {
            kind: 'link',
            href: contributeHref,
            label: shareText ? `Pay your share · ${shareText}` : 'Pay your share',
            tone: 'gold',
          },
          secondary: manageLink,
        };
      case 'recipient':
        return roundStage === 'full-waiting-for-claim'
          ? {
              sentence: `It's your turn, and everyone has paid. Your payout${potNowText ? ` of ${potNowText}` : ''} is ready.`,
              action: {
                kind: 'link',
                href: `${contributeHref}#${COLLECT_ANCHOR}`,
                label: potNowText ? `Collect your payout · ${potNowText}` : 'Collect your payout',
                tone: 'gold',
              },
              secondary: manageLink,
            }
          : {
              sentence:
                "It's your turn this round, so you pay nothing. You can collect the pot as soon as everyone else has paid.",
              secondary: manageLink,
            };
      case 'paid':
        return {
          sentence:
            roundStage === 'full-waiting-for-claim'
              ? `Nothing to do: everyone has paid, and ${recipientName ?? 'the recipient'} can collect.`
              : `Nothing to do: your share is in. ${recipientName ?? 'The recipient'} collects once everyone has paid.`,
          secondary: manageLink,
        };
      case 'not-in-round':
        return {
          sentence: `Nothing to do: ${recipientName ?? 'another member'} collects this round, and it doesn't include you.`,
          secondary: manageLink,
        };
      case 'nothing-due':
        if (roundStage === 'claim-expired') {
          return {
            sentence:
              "This round's payout wasn't collected in time. Any member of the round can send the shares back to the members who paid.",
            action: { kind: 'link', href: contributeHref, label: 'Open this round', tone: 'gold' },
            secondary: manageLink,
          };
        }
        if (roundStage === 'refunded') {
          return organizerOpens(
            'This round closed without a payout, and its shares went back. Open the round again when members are ready.',
            'Open the round again',
          );
        }
        return organizerOpens(
          `${recipientName === 'You' ? 'You have' : `${recipientName ?? 'The recipient'} has`} collected. Open the next round so members can pay in.`,
          'Open the next round',
        );
    }
  })();
  // A share that is due, or a payout that is ready, keeps first place during
  // a stop vote: neither paying nor collecting checks for one
  // (njangi_cycle_escrow.move reads only that the circle is running), and a
  // share paid into a round that never fills comes back when that round is
  // cancelled. In every other state the vote is the next step.
  const moneyStepFirst =
    circle?.isActive === true
    && !lapDone
    && (viewerRoundStatus === 'due'
      || (viewerRoundStatus === 'recipient' && roundStage === 'full-waiting-for-claim'));
  const nextStep: CircleNextStep = !stopVoteStep
    ? roundNextStep
    : moneyStepFirst
      ? {
          ...roundNextStep,
          also: {
            sentence: stopVotePassed
              ? 'The vote to stop this circle has passed. Anyone in the circle can now stop it.'
              : canVoteOnRecoveryProposal
                ? 'A vote to stop this circle is also open, and your vote is needed.'
                : 'A vote to stop this circle is also open.',
            href: stopVoteHash,
            label: stopVotePassed ? 'See how to stop the circle' : canVoteOnRecoveryProposal ? 'Read and vote' : 'See the vote',
          },
        }
      : { ...stopVoteStep, secondary: manageLink };
  // ── The safety blocks. One refresh, one vote block and one stop card,
  // placed by state: first on the page while a vote is live, in the safety
  // section otherwise, and under "Details of the stop" once the circle has
  // ended.
  const refreshSafety = () => {
    void fetchRecoveryStatus();
    void fetchRecoveryExecutionState();
    void fetchRecoveryLivenessState();
  };
  const safetyRefreshing = loadingRecoveryStatus || loadingRecoveryExecution || loadingRecoveryLiveness;
  const refreshSafetyButton = (
    <Button
      size="sm"
      tone="quiet"
      onClick={refreshSafety}
      disabled={safetyRefreshing}
      icon={<RefreshCw aria-hidden className={`h-4 w-4 ${safetyRefreshing ? 'animate-spin motion-reduce:animate-none' : ''}`} />}
    >
      Refresh
    </Button>
  );
  // `titled` is false where the section around it already names the vote.
  const renderVoteBlock = (titled: boolean) =>
    recoveryProposal && recoveryProposalUi ? (
      <RecoveryProposalCard
        title={titled ? `Stop vote ${recoveryProposalUi.titleLabel === 'failed' ? 'ran out' : recoveryProposalUi.titleLabel}` : undefined}
        description={
          circleEnded
            ? recoveryProposalPassed
              ? 'The members voted to stop this circle.'
              : recoveryProposalFailed
                ? 'This stop vote ran out before enough members voted yes.'
                : 'A stop vote was open when the circle was stopped.'
            : recoveryProposalPassed
              ? 'The stop vote passed. Any member, not only the organizer, can stop the circle below.'
              : recoveryProposalFailed
                ? 'This stop vote closed before enough members voted yes.'
                : "Each member who was active when the vote was called can vote once, yes or no, on stopping this circle. A vote can't be changed."
        }
        proposal={recoveryProposal}
        proposalUi={recoveryProposalUi}
        now={Date.now()}
        formatDate={formatDate}
        formatRelativeDuration={formatRelativeDuration}
        circleStopped={circleEnded}
        onRefresh={circleEnded ? undefined : refreshSafety}
        loading={safetyRefreshing}
        footerTags={
          currentUserVote ? (
            <Status tone="done">You voted {currentUserVote.approved ? 'yes' : 'no'}</Status>
          ) : !circleEnded && recoveryProposalUi.isPending && currentUserEligibleToVote ? (
            <Status tone="attention">Your vote is still needed</Status>
          ) : null
        }
        actionArea={
          circleEnded ? null : canVoteOnRecoveryProposal ? (
            <div className={`${detailCardClass} p-5`}>
              <p className="text-[17px] font-semibold text-soot">Cast your vote</p>
              <p className="mt-2 text-base leading-relaxed text-soot-2">
                Each member votes for themselves. Once you confirm, your vote can&apos;t be changed.
              </p>
              <div className="mt-4 flex flex-col gap-3 sm:flex-row">
                <Button
                  tone="ink"
                  onClick={() => handleVoteEmergencyStop(true)}
                  disabled={isSubmittingRecoveryVote}
                  icon={<CheckCircle2 aria-hidden className="h-5 w-5" />}
                >
                  Vote yes
                </Button>
                <Button
                  tone="quiet"
                  onClick={() => handleVoteEmergencyStop(false)}
                  disabled={isSubmittingRecoveryVote}
                  icon={<CircleDot aria-hidden className="h-5 w-5" />}
                >
                  Vote no
                </Button>
              </div>
            </div>
          ) : recoveryProposalUi.isPending ? (
            <p className="max-w-prose text-base leading-relaxed text-soot-2">
              {currentUserVote
                ? `Your vote is in: ${currentUserVote.approved ? 'yes' : 'no'}. It can't be changed.`
                : "You can't vote in this one. Only members who were active when the vote was called can."}
            </p>
          ) : null
        }
      />
    ) : null;
  // execute_recovery: open to anyone once the vote has passed.
  const stopCircleCard =
    recoveryProposal && recoveryProposalPassed && (recoveryStatus?.rawState ?? 1) < 2 ? (
      <div className="mt-6 rounded-2xl bg-camwood-50 p-5">
        <h3 className="text-xl font-semibold text-camwood-700">
          Stop the circle
        </h3>
        <p className="mt-2 text-base leading-relaxed text-soot-2">
          The stop vote passed, so any member can do this. It doesn&apos;t wait for the
          organizer. {STOP_REFUND_LINE}
        </p>
        <div className="mt-4">
          <Button
            tone="danger"
            onClick={() => void handleExecuteRecoveryAsMember()}
            disabled={isExecutingRecovery || !circle?.custody?.walletId}
            icon={<AlertTriangle aria-hidden className="h-5 w-5" />}
          >
            {isExecutingRecovery ? 'Stopping…' : 'Stop the circle'}
          </Button>
        </div>
        {!circle?.custody?.walletId && (
          <p className="mt-2 text-[15px] text-camwood-700">
            Still finding the circle&rsquo;s wallet, which the stop needs. Refresh if
            this persists.
          </p>
        )}
      </div>
    ) : null;
  // The record of a stop: when, by whom, how, and what went back. Amounts are
  // shown in the circle's own coin; the other coin shows only when something
  // was sent back in it (or the circle's coin could not be read).
  const circlePaysInSui = coinTerms.status === 'pinned' ? coinTerms.symbol === 'SUI' : null;
  const showSuiRefunds =
    circlePaysInSui !== false
    || (recoveryExecution
      ? recoveryExecution.totalSuiRefundRaw > 0n || recoveryExecution.memberRefunds.some((refund) => refund.suiRefundRaw > 0n)
      : false);
  const showStablecoinRefunds =
    circlePaysInSui !== true
    || (recoveryExecution
      ? recoveryExecution.totalStablecoinRefundRaw > 0n
        || recoveryExecution.memberRefunds.some((refund) => refund.stablecoinRefundRaw > 0n)
      : false);
  const stopRecord = recoveryExecution ? (
    <>
      <Facts
        items={[
          {
            label: 'Stopped on',
            value: formatDate(recoveryExecution.startedAt, true),
          },
          {
            label: 'Stopped by',
            value: <ShortAddress address={recoveryExecution.executor} whose="account that stopped the circle" />,
          },
          {
            label: 'How',
            value: stopPathLabel(recoveryExecution),
            note: <>{recoveryExecutionCompleted ? 'Finished' : 'Still in progress'}</>,
          },
          {
            label: 'Members sent money back',
            value: `${recoveryExecution.refundedMembers} of ${recoveryExecution.totalMembers}`,
            note: 'Members who had something to come back',
          },
          {
            label: 'All sent back on',
            value: recoveryExecution.completedAt ? formatDate(recoveryExecution.completedAt, true) : 'Not finished yet',
          },
          ...(showSuiRefunds
            ? [
                {
                  label: 'Total sent back in SUI',
                  value: formatRecoveryAssetAmount(recoveryExecution.totalSuiRefundRaw, 9, 'SUI'),
                },
              ]
            : []),
          ...(showStablecoinRefunds
            ? [
                {
                  label: `Total sent back in ${recoveryStablecoinMeta.label}`,
                  value: formatRecoveryAssetAmount(
                    recoveryExecution.totalStablecoinRefundRaw,
                    recoveryStablecoinMeta.decimals,
                    recoveryStablecoinMeta.label,
                  ),
                },
              ]
            : []),
        ]}
      />
      <RecoveryRefundTable
        refunds={recoveryExecution.memberRefunds}
        formatDate={(timestamp) => formatDate(timestamp, true)}
        formatSuiAmount={(rawAmount) => formatRecoveryAssetAmount(rawAmount, 9, 'SUI')}
        formatStablecoinAmount={(rawAmount) =>
          formatRecoveryAssetAmount(
            rawAmount,
            recoveryStablecoinMeta.decimals,
            recoveryStablecoinMeta.label,
          )
        }
        showSui={showSuiRefunds}
        showStablecoin={showStablecoinRefunds}
        stablecoinLabel={recoveryStablecoinMeta.label}
        title="Sent back to members"
        emptyMessage="Nothing sent back to a member is recorded yet."
        maxItems={6}
        className="mt-6"
      />
    </>
  ) : (
    <p className="max-w-prose text-base leading-relaxed text-soot-2">
      {recoveryExecutionReadFailed
        ? 'We couldn’t read the record of this stop just now. Use Refresh to try again.'
        : loadingRecoveryExecution
          ? 'Reading the record of this stop…'
          : 'The record of this stop has not been read yet. Use Refresh to try again.'}
    </p>
  );
  // How the circle came to stop, in one sentence, from what was read.
  const stoppedHow: string = completionRecord
    ? `The organizer closed this circle on ${new Date(completionRecord.completedAtMs).toLocaleDateString()} after lap ${completionRecord.cycleNo}.`
    : !recoveryExecution
      ? recoveryProposalPassed
        ? 'The members voted to stop this circle, and it was stopped.'
        : 'This circle was stopped.'
      : (() => {
          const on = formatDate(recoveryExecution.startedAt, true);
          switch (recoveryExecution.triggerRole) {
            case 'admin_completion':
              return `The organizer closed this circle on ${on}.`;
            case 'delegate':
              return `The organizer was away for longer than this circle allows, and the delegate stopped it on ${on}.`;
            case 'member_fallback':
              return `The organizer was away for longer than this circle allows, and a member stopped it on ${on}.`;
            case 'vote_execution':
              return `The members voted to stop this circle, and it was stopped on ${on}.`;
            default:
              return recoveryExecution.usedAutoRelease
                ? `The organizer was away for longer than this circle allows, and the circle was stopped on ${on}.`
                : `The members voted to stop this circle, and it was stopped on ${on}.`;
          }
        })();
  const awayRoleLabel =
    autoReleaseUi.viewerRole === 'admin'
      ? 'Organizer'
      : autoReleaseUi.viewerRole === 'delegate'
        ? 'Delegate'
        : autoReleaseUi.viewerRole === 'member_fallback' || autoReleaseUi.viewerRole === 'member_waiting_delegate'
          ? 'Member'
          : 'Not a member who could use it';
  return (
    <>
      <Screen
        stage={
          <>
            <StageHeader
              back={{ href: '/dashboard', label: 'Back to dashboard' }}
              title={circle ? circle.name : loading ? 'Your circle' : 'Circle'}
              status={
                !loading && circle && headerStatus ? (
                  <Status onNight tone={STATUS_DOT[headerStatus.tone]}>
                    {headerStatus.label}
                  </Status>
                ) : null
              }
            >
              {!loading && circle ? (
                <>
                  {isAdmin ? 'You organize this circle.' : 'You are a member of this circle.'}{' '}
                  {circle.currentMembers === null
                    ? 'Member count unavailable.'
                    : `${circle.currentMembers} of ${circle.maxMembers} members.`}
                  {coinTerms.status === 'pinned' && coinTerms.symbol ? (
                    <> {`Paid in ${coinTerms.symbol}`}.</>
                  ) : null}
                </>
              ) : null}
            </StageHeader>

            {loading ? (
              <div className="mt-7 grid items-center gap-7 md:grid-cols-[minmax(0,1fr)_300px]" aria-busy="true">
                <div className="order-2 space-y-3 md:order-1">
                  <Skeleton onNight className="h-6 w-3/4" />
                  <Skeleton onNight className="h-5 w-full" />
                  <Skeleton onNight className="h-[52px] w-full rounded-full sm:w-64" />
                  <span className="sr-only">Loading circle details</span>
                </div>
                <div className="order-1 mx-auto aspect-square w-full max-w-[300px] rounded-full border border-dashed border-white/15 md:order-2" />
              </div>
            ) : circle ? (
              <div className="mt-7 grid items-center gap-7 md:grid-cols-[minmax(0,1fr)_300px]">
                <div className="order-1 mx-auto w-full max-w-[300px] md:order-2">
                  <RotationRing seats={ringSeats} label={ringLabel}>
                    {roundIsOpen && potNowText ? (
                      <RingAmount
                        amount={potNowText}
                        note={
                          roundStage === 'full-waiting-for-claim'
                            ? 'The pot is full'
                            : potFullText
                              ? `in the pot, of ${potFullText}`
                              : 'in the pot'
                        }
                      />
                    ) : ringCount ? (
                      <RingAmount amount={ringCount.amount} note={ringCount.note} />
                    ) : null}
                  </RotationRing>
                </div>
                <div className="order-2 md:order-1">
                  {nextStep.headline ? (
                    <>
                      <p className="text-[19px] font-semibold leading-snug text-mist">{nextStep.headline.title}</p>
                      {nextStep.headline.detail ? (
                        <p className="mt-1.5 text-base leading-relaxed text-mist-2">{nextStep.headline.detail}</p>
                      ) : null}
                    </>
                  ) : (
                    <>
                      <p className="text-[19px] font-semibold leading-snug text-mist">{nextPayout?.headline}</p>
                      {nextPayout?.detail ? (
                        <p className="mt-1.5 text-base leading-relaxed text-mist-2">
                          {isAdmin && lapDone ? 'The next round opens once you start the next lap.' : nextPayout.detail}
                        </p>
                      ) : null}
                    </>
                  )}
                  <div className="mt-5 border-t border-white/10 pt-5" data-testid="circle-next-step">
                    <p className="text-[17px] leading-relaxed text-mist">{nextStep.sentence}</p>
                    {nextStep.action ? (
                      <div className="mt-4">
                        {nextStep.action.kind === 'link' ? (
                          <ButtonLink
                            href={nextStep.action.href}
                            tone={nextStep.action.tone}
                            onNight
                            full
                            className="sm:w-auto"
                            icon={nextStep.action.tone === 'gold' ? undefined : <ArrowUpRight aria-hidden className="h-4 w-4 rtl:-scale-x-100" />}
                          >
                            {nextStep.action.label}
                          </ButtonLink>
                        ) : (
                          <Button
                            tone="quiet"
                            onNight
                            full
                            className="sm:w-auto"
                            onClick={nextStep.action.onClick}
                            icon={<RefreshCw aria-hidden className="h-4 w-4" />}
                          >
                            {nextStep.action.label}
                          </Button>
                        )}
                      </div>
                    ) : null}
                    {nextStep.secondary ? (
                      <div className="mt-2">
                        <ButtonLink href={nextStep.secondary.href} tone="text" onNight size="sm">
                          {nextStep.secondary.label}
                        </ButtonLink>
                      </div>
                    ) : null}
                    {nextStep.also ? (
                      <p className="mt-4 text-base leading-relaxed text-mist-2" data-testid="circle-next-step-vote">
                        {nextStep.also.sentence}{' '}
                        <ButtonLink href={nextStep.also.href} tone="text" onNight size="sm">
                          {nextStep.also.label}
                        </ButtonLink>
                      </p>
                    ) : null}
                    {/* The round's page and the organizer's page stay one tap
                        away in every state, also when nothing is due. */}
                    <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1">
                      {[
                        { href: contributeHref, label: 'This round and payments' },
                        ...(isAdmin ? [{ href: manageHref, label: 'Manage circle' }] : []),
                      ]
                        .filter(
                          (link) =>
                            !(nextStep.action?.kind === 'link' && nextStep.action.href === link.href) &&
                            nextStep.secondary?.href !== link.href,
                        )
                        .map((link) => (
                          <ButtonLink key={link.href} href={link.href} tone="text" onNight>
                            {link.label}
                          </ButtonLink>
                        ))}
                    </div>
                  </div>
                </div>
              </div>
            ) : null}
          </>
        }
      >
        {loading ? (
          <div className="space-y-4" aria-hidden>
            <Skeleton className="h-7 w-40" />
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
        ) : circle ? (
          <>
            {stopVoteLive ? (
              <Section
                id={STOP_VOTE_ANCHOR}
                title={stopVotePassed ? 'The stop vote passed' : 'Vote to stop this circle'}
              >
                {stopVoteOpen ? (
                  <div className="mb-6 max-w-prose">
                    <p className="text-[17px] font-semibold text-soot">What stopping means</p>
                    <p className="mt-1.5 text-base leading-relaxed text-soot-2">
                      The circle ends for good and no new round can be opened. {STOP_REFUND_LINE}
                    </p>
                    <p className="mt-3 text-base leading-relaxed text-soot-2">
                      The vote passes when more than half of the members who can vote say yes. After that, anyone in
                      the circle can stop it.
                    </p>
                  </div>
                ) : null}
                {renderVoteBlock(false)}
                {stopCircleCard}
              </Section>
            ) : null}

            {circleEnded ? (
              <>
                <Section id="your-deposit" title="Your security deposit">
                  {endedDepositView.status === 'loading' ? (
                    <div aria-busy="true">
                      <Skeleton className="h-[76px] w-full rounded-2xl" />
                      <span className="sr-only">Checking your security deposit</span>
                    </div>
                  ) : endedDeposit?.kind === 'returned' ? (
                    <Notice tone="done" title="Your security deposit is back">
                      {endedDepositCopy?.deposit}
                    </Notice>
                  ) : endedDeposit?.kind === 'held' ? (
                    <Notice tone="attention" title="Your security deposit has not come back yet">
                      {`Your ${
                        formatEndedDepositAmount(endedDeposit.amountRaw, null)
                          ? `${formatEndedDepositAmount(endedDeposit.amountRaw, null)} `
                          : ''
                      }security deposit is still held for you in this circle.`}
                      {showClaimOwnRefund ? ' Use the button below to send it back to you.' : ''}
                    </Notice>
                  ) : endedDeposit?.kind === 'none' ? (
                    <Notice tone="info">{endedDepositCopy?.deposit}</Notice>
                  ) : (
                    <Notice
                      tone="attention"
                      action={
                        endedDepositCopy?.retry ? (
                          <Button
                            size="sm"
                            tone="quiet"
                            onClick={() => setEndedDepositAttempt((attempt) => attempt + 1)}
                            icon={<RefreshCw aria-hidden className="h-4 w-4" />}
                          >
                            Try again
                          </Button>
                        ) : undefined
                      }
                    >
                      {endedDepositCopy?.deposit}
                    </Notice>
                  )}
                  {showClaimOwnRefund && (
                    <div className="mt-5">
                      <Button
                        tone={endedDeposit?.kind === 'returned' || endedDeposit?.kind === 'none' ? 'quiet' : 'ink'}
                        full
                        className="sm:w-auto"
                        onClick={() => void handleClaimOwnRefund()}
                        disabled={isClaimingOwnRefund}
                      >
                        {isClaimingOwnRefund ? 'Sending...' : 'Get my security deposit back'}
                      </Button>
                      <p className="mt-2 max-w-prose text-[15px] leading-relaxed text-soot-2">
                        Only your own recorded deposit, paid to you. Nothing happens if it has already come back.
                      </p>
                    </div>
                  )}
                </Section>

                <Section id="what-happened" title="What happened">
                  <div className="max-w-prose space-y-3 text-base leading-relaxed text-soot-2">
                    <p>
                      {stoppedHow}{' '}
                      {recoveryStatus?.rawState === 3
                        ? 'Every security deposit was sent back to the member who paid it.'
                        : 'Security deposits go back to the members who paid them.'}{' '}
                      No new round can be opened.
                      {completionReadFailed
                        ? ' We could not check whether the organizer closed it; refresh to try again.'
                        : ''}
                    </p>
                    <p>
                      Shares in a round that was open but not yet full come back when that round is cancelled, which
                      any member of that round can do. A round that was already full can still be collected by the
                      member whose turn it was.
                    </p>
                  </div>
                  <div className="mt-4">
                    <ButtonLink href={contributeHref} tone="quiet" size="sm">
                      This round and payments
                    </ButtonLink>
                  </div>
                </Section>
              </>
            ) : null}

            <Section
              title="Payout order"
              intro={
                orderRows.length > 0
                  ? circle.pausedAfterCycle === true
                    ? 'Everyone has collected once this lap. The same order starts again with the next lap.'
                    : 'Each round, everyone except the member whose turn it is pays a share, and that member collects the pot.'
                  : undefined
              }
            >
              {orderRows.length > 0 ? (
                <PayoutOrderList rows={orderRows} words={ORDER_WORDS} />
              ) : roundRead.status === 'loading' ? (
                <div className="space-y-3" aria-hidden>
                  <Skeleton className="h-12 w-full" />
                  <Skeleton className="h-12 w-full" />
                </div>
              ) : roundRead.status === 'unknown' ? (
                <Notice
                  tone="attention"
                  title="We couldn't check the payout order just now"
                  action={
                    <Button size="sm" tone="quiet" onClick={circleRound.reload} icon={<RefreshCw aria-hidden className="h-4 w-4" />}>
                      Try again
                    </Button>
                  }
                >
                  The network did not answer. Nothing here has changed in your circle.
                </Notice>
              ) : (
                <p className="max-w-prose text-base leading-relaxed text-soot-2">
                  The payout order shows here once the first round opens.
                  {isAdmin ? ' You set it on the manage page before you start the circle.' : ' The organizer sets it before the circle starts.'}
                </p>
              )}
            </Section>

            <Section title="What you pay" intro={<>{schedule?.sentence}</>}>
              <Facts
                items={[
                  {
                    label: 'Share each round',
                    value: renderCircleAmount('contribution', ''),
                    note: 'Nothing in the round you collect',
                  },
                  {
                    label: 'Security deposit',
                    value: renderCircleAmount('deposit', ''),
                    note: 'Paid once, before the circle starts',
                  },
                  {
                    label: 'Rounds due',
                    value: schedule?.roundsDue,
                    note: schedule?.fullTurn ?? undefined,
                  },
                  {
                    label: 'Members',
                    value:
                      circle.currentMembers === null
                        ? 'Unknown'
                        : `${circle.currentMembers} of ${circle.maxMembers}`,
                  },
                ]}
              />
              <p className="mt-5 max-w-prose text-[15px] leading-relaxed text-soot-2">
                About the security deposit: you get it back when the organizer closes the circle after everyone has
                had their turn. It also comes back if the organizer removes you before the circle starts, or if the
                circle is stopped or recovered.
              </p>
            </Section>
            {isGoalCircle && (
              <Section title="Shared goal">
                <div className="flex flex-col items-center gap-7 sm:flex-row sm:items-center sm:justify-between">
                  <div className="max-w-xl text-center sm:text-start">
                    <p className={`${goalDisplayFont.className} text-2xl font-semibold text-soot`}>
                      {goalIsAchieved ? 'Goal reached together 🎉' : 'Watch the pot grow'}
                    </p>
                    <p className="mt-2 text-base leading-relaxed text-soot-2">
                      Everyone chips in toward one shared goal. Progress is read straight from
                      settled rounds on chain — nothing here moves funds.
                    </p>
                    <p className="mt-3 flex items-center justify-center gap-2 text-base font-semibold text-soot sm:justify-start">
                      {goalCtx?.goalKind === 'date' ? (
                        <>
                          <CalendarDays aria-hidden className="h-4 w-4" />
                          {goalCtx?.targetDateRaw
                            ? `By ${new Date(Number(goalCtx.targetDateRaw) * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`
                            : 'Target date'}
                        </>
                      ) : (
                        <>
                          <Wallet aria-hidden className="h-4 w-4" />
                          {goalCtx?.targetAmountLocalCents
                            ? `Goal ${(Number(goalCtx.targetAmountLocalCents) / 100).toLocaleString()} ${circle.currencyType || 'USD'}`
                            : 'Shared savings goal'}
                        </>
                      )}
                    </p>
                    <div className="mt-4">
                      <ButtonLink href={`/circle/${goalCircleId}/goals`} tone="ink" size="sm">
                        View goal &amp; milestones
                      </ButtonLink>
                    </div>
                  </div>

                  <GoalPotProgress
                    percent={goalOverallPercent}
                    size={170}
                    achieved={goalIsAchieved}
                    goalKind={goalCtx?.goalKind === 'date' ? 'date' : 'amount'}
                    title={circle.name}
                    primaryLabel={
                      goalCtx?.goalKind === 'date'
                        ? (goalCtx?.targetDateRaw
                            ? new Date(Number(goalCtx.targetDateRaw) * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
                            : 'Target date')
                        : (goalCtx?.targetAmountLocalCents
                            ? `Goal: ${(Number(goalCtx.targetAmountLocalCents) / 100).toLocaleString()} ${circle.currencyType || 'USD'}`
                            : 'Shared savings goal')
                    }
                    secondaryLabel={
                      goalIsAchieved
                        ? 'Goal reached!'
                        : !goalHasMilestones
                          ? 'Set milestones to track the pot'
                          : goalOverallPercent > 0
                            ? `${goalOverallPercent}% pooled so far`
                            : 'Just getting started'
                    }
                  />
                </div>
              </Section>
            )}
            {circleEnded ? (
              <div id="safety" className="scroll-mt-24">
                <More summary="Details of the stop">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <RecoveryStateBadge
                      rawState={recoveryStatus?.rawState}
                      stateLabel={recoveryStatus?.rawState === 3 ? 'Stopped, deposits returned' : 'Stopped'}
                    />
                    {refreshSafetyButton}
                  </div>
                  <p className="mt-3 max-w-prose text-base leading-relaxed text-soot-2">
                    {recoveryStatus?.rawState === 3
                      ? 'The circle has stopped, and the security deposits were returned.'
                      : 'The circle has stopped. What has been sent back so far is listed below.'}
                  </p>

                  <h3 className="mb-3 mt-7 text-[19px] font-semibold tracking-tight text-soot">How it was stopped</h3>
                  {stopRecord}

                  {recoveryProposal ? (
                    <div id={STOP_VOTE_ANCHOR} className="mt-8 scroll-mt-24">
                      {renderVoteBlock(true)}
                    </div>
                  ) : (
                    <>
                      <h3 className="mb-2 mt-8 text-[19px] font-semibold tracking-tight text-soot">Stop vote</h3>
                      <p className="max-w-prose text-base leading-relaxed text-soot-2">
                        {completionRecord
                          ? 'This circle was closed by the organizer, not by a vote.'
                          : 'No stop vote is recorded for this circle.'}{' '}
                        The circle has stopped, so there is nothing left to vote on.
                      </p>
                    </>
                  )}

                  <h3 className="mb-3 mt-8 text-[19px] font-semibold tracking-tight text-soot">
                    If the organizer was away
                  </h3>
                  {recoveryStatus?.autoReleaseEnabled ? (
                    <Facts
                      items={[
                        {
                          label: 'Away period last started',
                          value: formatDate(recoveryStatus.lastAdminHeartbeatAt, true),
                        },
                        {
                          label: 'Members could act from',
                          value: autoReleaseUi.memberFallbackUnlockTime
                            ? formatDate(autoReleaseUi.memberFallbackUnlockTime, true)
                            : 'Not set up',
                        },
                        {
                          label: 'Delegate',
                          value: autoReleaseUi.configuredDelegate ? (
                            <ShortAddress address={autoReleaseUi.configuredDelegate} whose="delegate's account" />
                          ) : (
                            'None set'
                          ),
                        },
                        { label: 'Your role', value: awayRoleLabel },
                      ]}
                    />
                  ) : (
                    <p className="max-w-prose text-base leading-relaxed text-soot-2">
                      This circle was set up without a delegate and without an away period.
                    </p>
                  )}
                  <p className="mt-3 max-w-prose text-base leading-relaxed text-soot-2">
                    This circle has already been stopped, so the away period no longer applies.
                  </p>
                </More>
              </div>
            ) : (
            <Section id="safety">
              {(circleSafetyView.kind !== 'full' || shouldShowRecoverySection) && (
                <div>
                  {circleSafetyView.kind !== 'full' ? (
                    <div className={safetyCardsOpen ? 'mb-6 border-b border-paper-line pb-6' : undefined}>
                      <SafetySummary
                        view={circleSafetyView}
                        expanded={safetyCardsOpen}
                        onToggle={() => setSafetyExpanded(!safetyCardsOpen)}
                        onRetry={refreshSafety}
                        retrying={safetyRefreshing}
                        detailsId="circle-safety-cards"
                      />
                    </div>
                  ) : null}
                  {safetyCardsOpen ? (
                  <div id="circle-safety-cards">
                  <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
                    <div className="max-w-2xl">
                      <span className={detailLabelClass}>Stopping the circle</span>
                      <h2 className="mt-3 text-2xl font-semibold text-soot">
                        {recoveryProposal
                          ? `Stop vote ${recoveryProposalUi?.titleLabel === 'failed' ? 'ran out' : recoveryProposalUi?.titleLabel || 'in progress'}`
                          : recoveryStatus?.autoReleaseEnabled
                            ? ORGANIZER_AWAY_EYEBROW
                            : 'How this circle can be stopped'}
                      </h2>
                      <p className="mt-3 text-base leading-relaxed text-soot-2">
                        {recoveryProposalPassed
                          ? 'The stop vote passed. Any member can now stop the circle and start the refunds.'
                          : recoveryProposalFailed
                            ? 'The stop vote closed without a majority, so it no longer applies.'
                            : recoveryProposal
                              ? 'A stop vote is open in this circle. Each member who was active when it was called can vote yes or no, once.'
                              : !recoveryStatus
                                ? AWAY_SETTINGS_LOADING
                                : !recoveryStatus.autoReleaseEnabled
                                  ? NO_AWAY_PERIOD_INTRO
                                  : organizerAwayIntro(recoveryStatus.autoReleaseDelayMs, awayDelegate)}
                      </p>
                    </div>

                    <div className={`${detailCardClass} w-full max-w-sm p-5`}>
                      <div className="flex items-center justify-between gap-3">
                        <p className={detailLabelClass}>Stop status</p>
                        {refreshSafetyButton}
                      </div>

                      <div className="mt-4">
                        <RecoveryStateBadge
                          rawState={recoveryStatus?.rawState}
                          stateLabel={recoveryStateCardLabel(recoveryStatus?.rawState, loadingRecoveryStatus)}
                        />
                      </div>

                      <p className="mt-3 text-[15px] leading-relaxed text-soot-2">
                        {recoveryProposal
                          ? `${recoveryProposalUi?.isPending ? 'Voting closes' : 'Voting was open until'}: ${formatDate(recoveryProposal.deadline, true)}`
                          : recoveryStatus?.autoReleaseEnabled
                              ? `Away period runs out: ${recoveryStatus.autoReleaseTriggerTime ? formatDate(recoveryStatus.autoReleaseTriggerTime, true) : 'Not set up'}`
                              : 'No stop vote is open right now.'}
                      </p>
                      <p className="mt-1 text-[15px] leading-relaxed text-soot-2">
                        {recoveryProposalPassed
                          ? 'Enough members voted yes.'
                          : recoveryProposalFailed
                            ? 'It ran out before enough members voted yes.'
                            : recoveryProposal && !recoveryDeadlinePassed
                              ? `${formatRelativeDuration(recoveryProposal.deadline - Date.now())} left to vote`
                              : recoveryStatus?.autoReleaseEnabled
                                ? autoReleaseUi.ready
                                  ? 'The away period has run out, so the circle can be stopped.'
                                  : `${formatRelativeDuration(autoReleaseUi.remainingMs)} left in the away period.`
                                : 'Refresh this card to see the latest.'}
                      </p>
                    </div>
                  </div>


                  {canCallStopVote && (
                    <div className={`${detailCardClass} mt-6 p-5`}>
                      <p className={detailLabelClass}>Stop vote</p>
                      <p className="mt-3 text-[15px] leading-relaxed text-soot-2">{CALL_STOP_VOTE_LINE}</p>
                      <p className="mt-1 text-[15px] leading-relaxed text-soot-2">{CALL_STOP_VOTE_LIMITS}</p>
                      <div className="mt-4">
                        <Button
                          size="sm"
                          tone="quiet"
                          onClick={handleCallStopVote}
                          disabled={isSubmittingRecoveryVote || loadingRecoveryStatus}
                          icon={<AlertTriangle aria-hidden className="h-4 w-4" />}
                        >
                          Call a stop vote
                        </Button>
                      </div>
                    </div>
                  )}


                  {stopVoteLive ? (
                    <p className="mt-6 text-base leading-relaxed text-soot-2">
                      The vote is at the top of this page.{' '}
                      <ButtonLink href={stopVoteHash} tone="text" size="sm">
                        {stopVotePassed ? 'See how to stop the circle' : 'See the vote'}
                      </ButtonLink>
                    </p>
                  ) : recoveryProposal ? (
                    <div id={STOP_VOTE_ANCHOR} className={`${detailCardClass} mt-6 scroll-mt-24 p-5`}>
                      {renderVoteBlock(true)}
                    </div>
                  ) : null}

                  <div className={`${detailCardClass} mt-6 p-5`}>
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                      <div>
                        <p className={detailLabelClass}>{ORGANIZER_AWAY_EYEBROW}</p>
                        <h3 className="mt-2 text-xl font-semibold text-soot">
                          {recoveryStatus?.autoReleaseEnabled ? 'Delegate first, then members' : 'No delegate for this circle'}
                        </h3>
                        <p className="mt-2 text-[15px] leading-relaxed text-soot-2">
                          {recoveryStatus?.autoReleaseEnabled
                            ? 'When the away period runs out, the delegate gets the first 24 hours to stop the circle. If the delegate is no longer a member by then, or doesn’t act within 24 hours, any other member can.'
                            : 'This circle was set up without a delegate, so stopping it needs a stop vote and a majority of members to vote yes.'}
                        </p>
                      </div>
                      {canTriggerAutoRelease && (
                        <Button
                          size="sm"
                          tone="ink"
                          onClick={handleTriggerAutoRelease}
                          disabled={isSubmittingAutoRelease || loadingRecoveryExecution}
                          icon={<AlertTriangle aria-hidden className="h-4 w-4" />}
                        >
                          {isSubmittingAutoRelease ? 'Stopping…' : 'Stop the circle'}
                        </Button>
                      )}
                    </div>

                    <div className="mt-5 grid gap-3 sm:grid-cols-2">
                      <div className={`${detailCardClass} border-transparent bg-white p-4 shadow-none`}>
                        <p className={detailLabelClass}>Away period last started</p>
                        <p className="mt-2 text-[15px] font-semibold text-soot">
                          {recoveryStatus?.autoReleaseEnabled
                            ? formatDate(recoveryStatus.lastAdminHeartbeatAt, true)
                            : 'Not set up'}
                        </p>
                        <p className="mt-1 text-[15px] leading-relaxed text-soot-2">
                          {recoveryStatus?.autoReleaseEnabled
                            ? autoReleaseUi.ready
                              ? 'The away period has run out.'
                              : 'The away period counts from this date.'
                            : 'This circle has no away period.'}
                        </p>
                      </div>
                      <div className={`${detailCardClass} border-transparent bg-white p-4 shadow-none`}>
                        <p className={detailLabelClass}>Members can act from</p>
                        <p className="mt-2 text-[15px] font-semibold text-soot">
                          {recoveryStatus?.autoReleaseEnabled && awayDelegate === 'unknown'
                            ? 'Checking…'
                            : autoReleaseUi.memberFallbackUnlockTime
                              ? formatDate(autoReleaseUi.memberFallbackUnlockTime, true)
                              : 'Not set up'}
                        </p>
                        <p className="mt-1 text-[15px] leading-relaxed text-soot-2">
                          {recoveryStatus?.autoReleaseEnabled
                            ? awayDelegate === 'unknown'
                              ? 'Checking whether the delegate is still a member.'
                              : autoReleaseUi.memberFallbackReady
                                ? 'Members can stop the circle now.'
                                : awayDelegate === 'valid'
                                  ? 'Members can act only after the delegate’s 24 hours.'
                                  : awayDelegate === 'to-choose'
                                    ? 'If no delegate has been chosen by then, members can act as soon as the away period runs out.'
                                    : 'With no delegate, members can act as soon as the away period runs out.'
                            : 'This circle has no away period.'}
                        </p>
                      </div>
                      <div className={`${detailCardClass} border-transparent bg-white p-4 shadow-none`}>
                        <p className={detailLabelClass}>Delegate</p>
                        <p className="mt-1 text-[15px] font-semibold text-soot">
                          {autoReleaseUi.configuredDelegate ? (
                            <ShortAddress address={autoReleaseUi.configuredDelegate} whose="delegate's account" />
                          ) : awayDelegate === 'to-choose' ? (
                            'Not chosen yet'
                          ) : (
                            'None set'
                          )}
                        </p>
                        <p className="mt-1 text-[15px] leading-relaxed text-soot-2">
                          {awayDelegate === 'valid'
                            ? 'Gets the first 24 hours to act once the away period runs out.'
                            : awayDelegate === 'unknown'
                              ? 'Checking whether they’re still a member.'
                              : awayDelegate === 'to-choose'
                                ? autoReleaseUi.delegateStatus === 'invalid'
                                  ? 'This person is no longer a member. The organizer chooses another before the circle starts.'
                                  : 'The organizer chooses one before the circle starts.'
                                : awayDelegate === 'invalid'
                                  ? 'This person is no longer a member of the circle.'
                                  : 'This circle needs a delegate, and none is set.'}
                        </p>
                      </div>
                      <div className={`${detailCardClass} border-transparent bg-white p-4 shadow-none`}>
                        <p className={detailLabelClass}>Your role</p>
                        <p className="mt-2 text-[15px] font-semibold text-soot">
                          {autoReleaseUi.viewerRole === 'admin'
                            ? 'Organizer'
                            : autoReleaseUi.viewerRole === 'delegate'
                              ? 'Delegate'
                              : autoReleaseUi.viewerRole === 'member_fallback'
                                ? 'Member'
                                : autoReleaseUi.viewerRole === 'member_waiting_delegate'
                                  ? 'Member, after the delegate'
                                  : 'Can’t use this'}
                        </p>
                        <p className="mt-1 text-[15px] leading-relaxed text-soot-2">
                          {autoReleaseUi.viewerRole === 'admin'
                            ? recoveryStatus?.autoReleaseEnabled
                              ? 'Starting the circle, a new round or a new lap starts the away period again. You can’t use this stop yourself.'
                              : 'This circle has no away period, so there’s nothing to keep up here.'
                            : autoReleaseUi.viewerRole === 'delegate'
                              ? autoReleaseUi.ready
                                ? autoReleaseUi.memberFallbackReady
                                  ? 'Your 24 hours are over, but you can still stop the circle as a member.'
                                  : 'Your 24 hours have started. Only you can stop the circle right now.'
                                : 'You go first, for 24 hours, once the away period runs out.'
                              : autoReleaseUi.viewerRole === 'member_fallback'
                                ? autoReleaseUi.ready
                                  ? autoReleaseUi.delegateStatus === 'valid'
                                    ? 'The delegate’s 24 hours are over, so you can stop the circle now.'
                                    : 'There’s no delegate, so you can stop the circle now.'
                                  : autoReleaseUi.delegateStatus === 'valid'
                                    ? 'If the delegate doesn’t act within 24 hours after the away period runs out, you can stop the circle.'
                                    : awayDelegate === 'to-choose'
                                      ? 'If no delegate has been chosen by then, you can stop the circle as soon as the away period runs out.'
                                      : 'With no delegate, you can stop the circle as soon as the away period runs out.'
                                : autoReleaseUi.viewerRole === 'member_waiting_delegate'
                                  ? 'The delegate goes first, for 24 hours. Members can act after that, or sooner if the delegate leaves the circle.'
                                  : 'Only members of the circle can use this.'}
                        </p>
                      </div>
                    </div>

                    <div className={`mt-5 rounded-2xl border p-4 text-[15px] leading-relaxed ${
                      canTriggerAutoRelease
                        ? 'border-transparent bg-amber-50 text-amber-800'
                        : autoReleaseUi.ready
                          ? 'border-transparent bg-white text-soot-2'
                          : 'border-transparent bg-white text-soot-2'
                    }`}>
                      {!recoveryStatus?.autoReleaseEnabled ? (
                        'This circle has no delegate and no away period.'
                      ) : canTriggerAutoRelease ? (
                        'You can stop the circle now and give everyone their security deposit back.'
                      ) : autoReleaseUi.viewerRole === 'admin' ? (
                        'As the organizer, you can’t use this stop. If the members’ vote to stop the circle has passed, stop it from the vote instead.'
                      ) : autoReleaseUi.viewerRole === 'member_waiting_delegate' ? (
                        'When the away period runs out, the delegate goes first for 24 hours, as long as they’re still a member.'
                      ) : autoReleaseUi.ready ? (
                        'The away period has run out, but this account can’t stop the circle.'
                      ) : (
                        'The away period is still running. A stop button shows here if it runs out and it’s your turn.'
                      )}
                    </div>
                  </div>


                  {recoveryExecutionStarted && (
                    <div className={`${detailCardClass} mt-6 p-5`}>
                      <h3 className="mb-3 text-xl font-semibold text-soot">How it was stopped</h3>
                      {stopRecord}
                    </div>
                  )}
                  </div>
                  ) : null}
                </div>
              )}
            </Section>
            )}

            <div className="mt-2">
              <More summary="More about this circle">
                <Facts
                  items={[
                    {
                      label: 'Circle number',
                      value: (
                        <span className="inline-flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
                          <span className="font-mono text-[15px]">{shortenId(circle.id)}</span>
                          <Button size="sm" tone="quiet" onClick={() => copyToClipboard(circle.id, 'id')} icon={<Copy aria-hidden className="h-4 w-4" />}>
                            {copiedId ? 'Copied' : 'Copy'}
                          </Button>
                        </span>
                      ),
                    },
                    {
                      label: <>Organizer&apos;s account</>,
                      value: <span className="font-mono text-[15px]">{shortenId(circle.admin)}</span>,
                    },
                  ]}
                />
                {isAdmin && (
                  <div className="mt-5">
                    <Button tone="quiet" onClick={() => copyToClipboard(circle.id, 'link')} icon={<Link2 aria-hidden className="h-4 w-4" />}>
                      Copy invite link
                    </Button>
                  </div>
                )}
              </More>
            </div>
          </>
        ) : loadError ? (
          <EmptyState
            title={<>Couldn&apos;t load this circle just now</>}
            action={
              <>
                <Button
                  tone="ink"
                  onClick={() => {
                    void fetchCircleDetails();
                  }}
                  icon={<RefreshCw aria-hidden className="h-4 w-4" />}
                >
                  Try again
                </Button>
                <ButtonLink href="/dashboard" tone="quiet">
                  Back to dashboard
                </ButtonLink>
              </>
            }
          >
            The network did not answer when we read this circle. That is not
            the same as the circle being gone, so try again in a moment.
          </EmptyState>
        ) : (
          <EmptyState
            title="Circle not found"
            action={
              <ButtonLink href="/dashboard" tone="quiet" icon={<ArrowLeft aria-hidden className="h-4 w-4 rtl:rotate-180" />}>
                Back to dashboard
              </ButtonLink>
            }
          >
            This circle is unavailable or you no longer have access to view it.
          </EmptyState>
        )}
      </Screen>

      <ConfirmationModal
        isOpen={recoveryConfirmation !== null}
        onClose={() => setRecoveryConfirmation(null)}
        onConfirm={() => {
          // Close first, then run: the order the manage page settled on
          // (confirmation-modal-order.test.ts), so the transaction never
          // starts under a dialog that is still open.
          const pending = recoveryConfirmation;
          setRecoveryConfirmation(null);
          void pending?.onConfirm();
        }}
        title={recoveryConfirmation?.title ?? ''}
        message={recoveryConfirmation?.message ?? ''}
        confirmText={recoveryConfirmation?.confirmText}
        confirmButtonVariant={recoveryConfirmation?.confirmButtonVariant}
      />
    </>
  );
}
