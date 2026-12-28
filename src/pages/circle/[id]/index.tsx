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
  Shield,
  Users,
  Wallet,
} from 'lucide-react';
import * as Tooltip from '@radix-ui/react-tooltip';
import { RecoveryProposalCard } from '@/components/recovery/RecoveryProposalCard';
import { RecoveryRefundTable } from '@/components/recovery/RecoveryRefundTable';
import { RecoveryStateBadge } from '@/components/recovery/RecoveryStateBadge';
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
  STOP_PATH_LABEL,
  awayDelegateState,
  circlePageDelegateState,
  organizerAwayIntro,
} from '@/lib/organizer-away-copy';
import { circleScheduleSummary, scheduleMemberCount } from '@/lib/circle-schedule-summary';
import { resolveStablecoinMetadata } from '@/lib/stablecoin-metadata';
import { UNSUPPORTED_COIN_LABEL } from '@/lib/supported-coins';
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
import { circleStatusBadge, recoveryStateCardLabel, type CircleStatusTone } from '@/lib/circle-status-badge';
import { circleStartedFromFields } from '@/lib/cycle-escrow-discovery';
import { nextPayoutView } from '@/lib/next-payout';
import { useCurrentRounds } from '@/hooks/useCurrentRounds';
import { logSuiReadError } from '@/services/sui-rpc-failover';
import { ZkLoginClient, ZkLoginError } from '../../../services/zkLoginClient';
import { getCurrentCoinTypes, getCurrentNetwork, getCurrentRpcUrl } from '../../../services/network-config';
import { waitForTxIndexed } from '@/lib/wait-for-tx-indexed';
import { humanizeErrorMessage, moveAbortUserMessage } from '@/lib/user-error-messages';
import { isMemberStopVoteEnabled } from '@/config/feature-flags';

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

/** The header badge's colours, by the tone circleStatusBadge gives. */
const STATUS_TONE_CLASS: Record<CircleStatusTone, string> = {
  active: 'border-[#cfe2d5] bg-[#eef7f0] text-[#24553a]',
  waiting: 'border-[#e5dac9] bg-[#fcf7ef] text-[#8a5a21]',
  warning: 'border-[#e5dac9] bg-[#fcf7ef] text-[#8a5a21]',
  stopped: 'border-[#f0d0cc] bg-[#fdf1ef] text-[#9b2c1f]',
  neutral: 'border-[#dde5ef] bg-white text-[#51627b]',
  unknown: 'border-[#dde5ef] bg-white text-[#51627b]',
};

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
          <span className="text-[#667085]">{"Couldn't read the circle's coin terms"}</span>
          <button
            type="button"
            onClick={reloadCoinTerms}
            className="ml-2 text-sm font-medium text-[#1d4ed8] underline"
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
              className="rounded-xl border border-[#d9d0c4] bg-[#1d2533] px-3 py-2 text-sm text-white shadow-[0_18px_48px_-24px_rgba(15,23,42,0.55)]"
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
              <Tooltip.Arrow className="fill-[#1d2533]" />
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
  const recoveryExecutionProgress = recoveryExecution
    ? Math.min(100, (recoveryExecution.refundedMembers / Math.max(recoveryExecution.totalMembers, 1)) * 100)
    : recoveryStatus?.rawState === 3
      ? 100
      : 0;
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
  const pageSurfaceClass =
    'rounded-[30px] border border-[#ddd5c9] bg-white/88 shadow-[0_30px_90px_-62px_rgba(15,23,42,0.42)] backdrop-blur';
  const detailCardClass =
    'rounded-[24px] border border-[#e9e1d6] bg-[#fbfaf7] shadow-[0_24px_60px_-56px_rgba(15,23,42,0.42)]';
  const detailLabelClass =
    'text-[11px] font-semibold uppercase tracking-[0.22em] text-[#7a818e]';
  const pillBaseClass =
    'inline-flex items-center gap-2 rounded-full border px-3 py-2 text-sm font-medium';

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

  return (
    <div className="min-h-screen bg-[#f6f3ee] text-[#171923]">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[420px] bg-[radial-gradient(circle_at_top_left,_rgba(108,122,147,0.16),_transparent_34%),radial-gradient(circle_at_85%_8%,_rgba(218,204,178,0.28),_transparent_24%),linear-gradient(180deg,_rgba(255,255,255,0.58)_0%,_rgba(246,243,238,0)_72%)]" />

      <main className="relative mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
        <div className="mb-6 flex flex-wrap items-center gap-3">
          <button
            onClick={() => router.push('/dashboard')}
            className="inline-flex items-center gap-2 rounded-full border border-[#d7cec1] bg-white px-4 py-2.5 text-sm font-semibold text-[#334155] shadow-[0_18px_36px_-30px_rgba(15,23,42,0.42)] transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#fbfaf7]"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to dashboard
          </button>

          {!loading && circle && headerStatus && (
            <span className={`${pillBaseClass} ${STATUS_TONE_CLASS[headerStatus.tone]}`}>
              {headerStatus.tone === 'active' ? (
                <CheckCircle2 className="h-4 w-4" />
              ) : headerStatus.tone === 'stopped' ? (
                <AlertTriangle className="h-4 w-4" />
              ) : (
                <CircleDot className="h-4 w-4" />
              )}
              {headerStatus.label}
            </span>
          )}
        </div>

        {loading ? (
          <div className={`${pageSurfaceClass} p-12 text-center`}>
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-[#d9d0c4] bg-white">
              <svg
                className="h-7 w-7 animate-spin text-[#6b7b92]"
                xmlns="http://www.w3.org/2000/svg"
                fill="none"
                viewBox="0 0 24 24"
              >
                <circle
                  className="opacity-25"
                  cx="12"
                  cy="12"
                  r="10"
                  stroke="currentColor"
                  strokeWidth="4"
                />
                <path
                  className="opacity-75"
                  fill="currentColor"
                  d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                />
              </svg>
            </div>
            <h2 className="mt-5 text-2xl font-semibold tracking-[-0.04em] text-[#171923]">
              Loading circle details
            </h2>
            <p className="mt-2 text-sm leading-6 text-[#667085] sm:text-base">
              Fetching membership, configuration, and payout timing from the
              selected network.
            </p>
          </div>
        ) : circle ? (
          <div className="grid gap-6 xl:grid-cols-[minmax(0,1.45fr)_360px]">
            <section className="space-y-6">
              <div className={`${pageSurfaceClass} overflow-hidden`}>
                <div className="border-b border-[#e7dfd4] bg-[linear-gradient(135deg,rgba(243,246,251,0.95),rgba(251,250,247,0.9))] px-6 py-6 sm:px-8 sm:py-8">
                  <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
                    <div className="max-w-2xl">
                      <span className={detailLabelClass}>Your circle</span>
                      <h1 className="mt-4 text-3xl font-semibold tracking-[-0.04em] text-[#171923] sm:text-[2.4rem]">
                        {circle.name}
                      </h1>
                      <p className="mt-3 max-w-xl text-sm leading-7 text-[#5f6674] sm:text-base">
                        {isAdmin
                          ? 'You manage this circle.'
                          : 'You are a member of this circle.'}{' '}
                        {schedule?.sentence}
                      </p>

                      <div className="mt-5 flex flex-wrap gap-3">
                        <span className={`${pillBaseClass} border-[#dde5ef] bg-white text-[#51627b]`}>
                          <Users className="h-4 w-4" />
                          {circle.currentMembers === null
                            ? 'Member count unavailable'
                            : `${circle.currentMembers}/${circle.maxMembers} members`}
                        </span>
                        <span className={`${pillBaseClass} border-[#dde5ef] bg-white text-[#51627b]`}>
                          <CalendarDays className="h-4 w-4" />
                          {`Rounds due ${schedule?.roundsDue.toLowerCase() ?? ''}`}
                        </span>
                        {coinTerms.status === 'pinned' && coinTerms.symbol ? (
                          <span className={`${pillBaseClass} border-[#dde5ef] bg-white text-[#51627b]`}>
                            <Wallet className="h-4 w-4" />
                            {`Paid in ${coinTerms.symbol}`}
                          </span>
                        ) : null}
                      </div>
                    </div>

                    <div className={`${detailCardClass} w-full max-w-sm p-5`}>
                      <p className={detailLabelClass}>Next payout</p>
                      <div className="mt-4 flex items-start gap-3">
                        <CalendarDays className="mt-1 h-5 w-5 text-[#70819a]" />
                        <div>
                          <p className="text-lg font-semibold tracking-[-0.03em] text-[#171923]">
                            {nextPayout?.headline}
                          </p>
                          {nextPayout?.detail ? (
                            <p className="mt-2 text-sm leading-6 text-[#5f6674]">{nextPayout.detail}</p>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* On a phone the side column lands below everything else, so
                      the two things a member comes here to do sit right here. */}
                  <div className="mt-6 flex flex-col gap-3 sm:flex-row xl:hidden">
                    <button
                      onClick={() => router.push(`/circle/${circle.id}/contribute`)}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-[#1d2533] px-4 py-3.5 text-sm font-semibold text-white transition-colors duration-200 hover:bg-[#101723]"
                    >
                      Pay or collect
                      <ArrowUpRight className="h-4 w-4" />
                    </button>
                    {isAdmin && (
                      <button
                        onClick={() => router.push(`/circle/${circle.id}/manage`)}
                        className="inline-flex w-full items-center justify-center gap-2 rounded-2xl border border-[#d7cec1] bg-white px-4 py-3.5 text-sm font-semibold text-[#334155] transition-colors duration-200 hover:bg-[#fbfaf7]"
                      >
                        Manage circle
                        <ArrowUpRight className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="p-6 sm:p-8">
                  <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                    <div className={`${detailCardClass} p-5`}>
                      <div className="flex h-10 w-10 items-center justify-center rounded-2xl border border-[#e3dbcf] bg-white text-[#6b7b92]">
                        <Wallet className="h-4 w-4" />
                      </div>
                      <p className={`mt-5 ${detailLabelClass}`}>Contribution amount</p>
                      {renderCircleAmount('contribution', 'mt-3 text-lg font-semibold text-[#171923]')}
                    </div>

                    <div className={`${detailCardClass} p-5`}>
                      <div className="flex h-10 w-10 items-center justify-center rounded-2xl border border-[#e3dbcf] bg-white text-[#6b7b92]">
                        <Shield className="h-4 w-4" />
                      </div>
                      <p className={`mt-5 ${detailLabelClass}`}>Security deposit</p>
                      {renderCircleAmount('deposit', 'mt-3 text-lg font-semibold text-[#171923]')}
                    </div>

                    <div className={`${detailCardClass} p-5`}>
                      <div className="flex h-10 w-10 items-center justify-center rounded-2xl border border-[#e3dbcf] bg-white text-[#6b7b92]">
                        <Users className="h-4 w-4" />
                      </div>
                      <p className={`mt-5 ${detailLabelClass}`}>Members</p>
                      <p className="mt-3 text-lg font-semibold text-[#171923]">
                        {circle.currentMembers === null
                          ? 'Unknown'
                          : `${circle.currentMembers} / ${circle.maxMembers}`}
                      </p>
                    </div>

                    <div className={`${detailCardClass} p-5`}>
                      <div className="flex h-10 w-10 items-center justify-center rounded-2xl border border-[#e3dbcf] bg-white text-[#6b7b92]">
                        <CalendarDays className="h-4 w-4" />
                      </div>
                      <p className={`mt-5 ${detailLabelClass}`}>Rounds due</p>
                      <p className="mt-3 text-lg font-semibold text-[#171923]">
                        {schedule?.roundsDue}
                      </p>
                      {schedule?.fullTurn ? (
                        <p className="mt-1 text-sm leading-6 text-[#5f6674]">{schedule.fullTurn}</p>
                      ) : null}
                    </div>
                  </div>
                </div>
              </div>

              {isGoalCircle && (
                <div className={`${pageSurfaceClass} p-6 sm:p-8`}>
                  <div className="flex flex-col items-center gap-8 sm:flex-row sm:items-center sm:justify-between">
                    <div className="max-w-xl text-center sm:text-left">
                      <span className={detailLabelClass}>Shared goal</span>
                      <h2 className={`${goalDisplayFont.className} mt-3 text-2xl font-semibold tracking-[-0.02em] text-[#171923]`}>
                        {goalIsAchieved ? 'Goal reached together 🎉' : 'Watch the pot grow'}
                      </h2>
                      <p className="mt-3 text-sm leading-7 text-[#5f6674]">
                        Everyone chips in toward one shared goal. Progress is read straight from
                        settled rounds on chain — nothing here moves funds.
                      </p>
                      <div className="mt-5 flex flex-wrap justify-center gap-3 sm:justify-start">
                        <span className={`${pillBaseClass} border-[#dde5ef] bg-white text-[#51627b]`}>
                          {goalCtx?.goalKind === 'date' ? (
                            <>
                              <CalendarDays className="h-4 w-4" />
                              {goalCtx?.targetDateRaw
                                ? `By ${new Date(Number(goalCtx.targetDateRaw) * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`
                                : 'Target date'}
                            </>
                          ) : (
                            <>
                              <Wallet className="h-4 w-4" />
                              {goalCtx?.targetAmountLocalCents
                                ? `Goal ${(Number(goalCtx.targetAmountLocalCents) / 100).toLocaleString()} ${circle.currencyType || 'USD'}`
                                : 'Shared savings goal'}
                            </>
                          )}
                        </span>
                        <button
                          type="button"
                          onClick={() => router.push(`/circle/${goalCircleId}/goals`)}
                          className="inline-flex items-center gap-2 rounded-full bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-700"
                        >
                          View goal &amp; milestones
                        </button>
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
                </div>
              )}

              {(circleSafetyView.kind !== 'full' || shouldShowRecoverySection) && (
                <div className={`${pageSurfaceClass} p-6 sm:p-8`}>
                  {circleSafetyView.kind !== 'full' ? (
                    <div className={safetyCardsOpen ? 'mb-6 border-b border-[#e8e1d6] pb-6' : undefined}>
                      <SafetySummary
                        view={circleSafetyView}
                        expanded={safetyCardsOpen}
                        onToggle={() => setSafetyExpanded(!safetyCardsOpen)}
                        onRetry={() => {
                          void fetchRecoveryStatus();
                          void fetchRecoveryExecutionState();
                          void fetchRecoveryLivenessState();
                        }}
                        retrying={loadingRecoveryStatus || loadingRecoveryExecution || loadingRecoveryLiveness}
                        detailsId="circle-safety-cards"
                      />
                    </div>
                  ) : null}
                  {safetyCardsOpen ? (
                  <div id="circle-safety-cards">
                  <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
                    <div className="max-w-2xl">
                      <span className={detailLabelClass}>Stopping the circle</span>
                      <h2 className="mt-3 text-2xl font-semibold tracking-[-0.04em] text-[#171923]">
                        {recoveryStatus?.rawState === 3
                          ? 'Recovery completed'
                          : recoveryStatus?.rawState === 2
                            ? 'Recovery execution in progress'
                            : recoveryProposal
                              ? `Member vote ${recoveryProposalUi?.titleLabel || 'in progress'}`
                              : recoveryStatus?.autoReleaseEnabled
                                ? ORGANIZER_AWAY_EYEBROW
                                : 'How this circle can be stopped'}
                      </h2>
                      <p className="mt-3 text-sm leading-7 text-[#5f6674]">
                        {recoveryStatus?.rawState === 3
                          ? 'The circle has stopped, and the security deposits were returned.'
                          : recoveryStatus?.rawState === 2
                            ? 'The circle has been stopped. Refund progress is below.'
                            : recoveryProposalPassed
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
                        <button
                          type="button"
                          onClick={() => {
                            void fetchRecoveryStatus();
                            void fetchRecoveryExecutionState();
                            void fetchRecoveryLivenessState();
                          }}
                          disabled={loadingRecoveryStatus || loadingRecoveryExecution || loadingRecoveryLiveness}
                          className="inline-flex items-center gap-2 rounded-full border border-[#d7cec1] bg-white px-3 py-2 text-xs font-semibold text-[#334155] transition-colors hover:bg-[#fbfaf7] disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <RefreshCw className={`h-3.5 w-3.5 ${(loadingRecoveryStatus || loadingRecoveryExecution || loadingRecoveryLiveness) ? 'animate-spin' : ''}`} />
                          Refresh
                        </button>
                      </div>

                      <div className="mt-4">
                        <RecoveryStateBadge
                          rawState={recoveryStatus?.rawState}
                          stateLabel={recoveryStateCardLabel(recoveryStatus?.rawState, loadingRecoveryStatus)}
                        />
                      </div>

                      <p className="mt-3 text-sm leading-6 text-[#5f6674]">
                        {recoveryProposal
                          ? `Proposal deadline: ${formatDate(recoveryProposal.deadline, true)}`
                          : recoveryExecution?.startedAt
                            ? `Execution started: ${formatDate(recoveryExecution.startedAt, true)}`
                            : recoveryStatus?.autoReleaseEnabled
                              ? `Away period runs out: ${recoveryStatus.autoReleaseTriggerTime ? formatDate(recoveryStatus.autoReleaseTriggerTime, true) : 'Not set up'}`
                              : 'No stop vote is open right now.'}
                      </p>
                      <p className="mt-1 text-sm leading-6 text-[#5f6674]">
                        {recoveryProposalUi?.deadlineSummary
                          ? recoveryProposalUi.deadlineSummary
                          : recoveryProposal && !recoveryDeadlinePassed
                            ? `${formatRelativeDuration(recoveryProposal.deadline - Date.now())} remaining`
                            : recoveryExecutionCompleted
                              ? 'Recovery has finished.'
                              : recoveryExecutionStarted
                                ? 'Refund execution is still in progress.'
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
                      <p className="mt-3 text-sm leading-6 text-[#5f6674]">{CALL_STOP_VOTE_LINE}</p>
                      <p className="mt-1 text-sm leading-6 text-[#5f6674]">{CALL_STOP_VOTE_LIMITS}</p>
                      <button
                        type="button"
                        onClick={handleCallStopVote}
                        disabled={isSubmittingRecoveryVote || loadingRecoveryStatus}
                        className="mt-4 inline-flex items-center gap-2 rounded-2xl border border-[#d7cec1] bg-white px-4 py-3 text-sm font-semibold text-[#8f3f34] transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#fbfaf7] disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <AlertTriangle className="h-4 w-4" />
                        Call a stop vote
                      </button>
                    </div>
                  )}

                  {recoveryProposal && recoveryProposalUi && (
                    <RecoveryProposalCard
                      eyebrow="Member vote"
                      title={`Emergency stop ${recoveryProposalUi.titleLabel}`}
                      description={
                        recoveryProposalPassed
                          ? 'The stop vote passed. Any member, not only the organizer, can stop the circle below.'
                          : recoveryProposalFailed
                            ? 'This proposal closed without meeting the majority threshold.'
                            : "Each member who was active when the vote was called can vote once, yes or no, on stopping this circle. A vote can't be changed."
                      }
                      stateLabel={recoveryStatus?.stateLabel || 'Proposal Pending'}
                      rawState={recoveryStatus?.rawState ?? 1}
                      proposal={recoveryProposal}
                      proposalUi={recoveryProposalUi}
                      now={Date.now()}
                      formatDate={formatDate}
                      formatRelativeDuration={formatRelativeDuration}
                      onRefresh={() => {
                        void fetchRecoveryStatus();
                        void fetchRecoveryExecutionState();
                        void fetchRecoveryLivenessState();
                      }}
                      loading={loadingRecoveryStatus || loadingRecoveryExecution || loadingRecoveryLiveness}
                      className="mt-6 border-[#e9e1d6] bg-[#fbfaf7]"
                      footerTags={
                        <>
                          {currentUserVote && (
                            <span className="inline-flex items-center rounded-full bg-[#eef7f0] px-3 py-1 text-xs font-medium text-[#24553a]">
                              You voted {currentUserVote.approved ? 'yes' : 'no'}
                            </span>
                          )}
                          {!currentUserVote && currentUserEligibleToVote && (
                            <span className="inline-flex items-center rounded-full bg-[#fff5e7] px-3 py-1 text-xs font-medium text-[#8a5a21]">
                              Your vote is still required
                            </span>
                          )}
                        </>
                      }
                      actionArea={
                        canVoteOnRecoveryProposal ? (
                          <div className="rounded-[24px] border border-[#e9e1d6] bg-white p-5">
                            <p className={detailLabelClass}>Cast your vote</p>
                            <p className="mt-3 text-sm leading-7 text-[#5f6674]">
                              Each member votes for themselves. Once you confirm, your vote can&apos;t be changed.
                            </p>
                            <div className="mt-5 flex flex-wrap gap-3">
                              <button
                                type="button"
                                onClick={() => handleVoteEmergencyStop(true)}
                                disabled={isSubmittingRecoveryVote}
                                className="inline-flex items-center gap-2 rounded-2xl bg-[#d28a2d] px-4 py-3 text-sm font-semibold text-white transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#b97721] disabled:cursor-not-allowed disabled:opacity-50"
                              >
                                <CheckCircle2 className="h-4 w-4" />
                                Vote yes
                              </button>
                              <button
                                type="button"
                                onClick={() => handleVoteEmergencyStop(false)}
                                disabled={isSubmittingRecoveryVote}
                                className="inline-flex items-center gap-2 rounded-2xl border border-[#d7cec1] bg-white px-4 py-3 text-sm font-semibold text-[#334155] transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#fbfaf7] disabled:cursor-not-allowed disabled:opacity-50"
                              >
                                <CircleDot className="h-4 w-4" />
                                Vote no
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className={`rounded-[18px] border p-4 text-sm leading-6 ${
                            recoveryProposalUi.closedVoteTone === 'success'
                              ? 'border-[#cfe2d5] bg-[#eef7f0] text-[#24553a]'
                              : recoveryProposalUi.closedVoteTone === 'danger'
                                ? 'border-[#ead6d0] bg-[#fdf2f1] text-[#8f3f34]'
                                : 'border-[#e9e1d6] bg-white text-[#5f6674]'
                          }`}>
                            {recoveryProposalUi.closedVoteMessage}
                          </div>
                        )
                      }
                    />
                  )}

                  {recoveryProposal && recoveryProposalPassed && (recoveryStatus?.rawState ?? 1) < 2 && (
                    <div className={`${detailCardClass} mt-6 border-[#ead6d0] bg-[#fdf2f1] p-5`}>
                      <p className={detailLabelClass}>Execute</p>
                      <h3 className="mt-2 text-xl font-semibold tracking-[-0.03em] text-[#8f3f34]">
                        Stop the circle
                      </h3>
                      <p className="mt-2 text-sm leading-6 text-[#5f6674]">
                        The stop vote passed, so any member can do this. It doesn&apos;t wait for the
                        organizer. {STOP_REFUND_LINE}
                      </p>
                      <button
                        type="button"
                        onClick={() => void handleExecuteRecoveryAsMember()}
                        disabled={isExecutingRecovery || !circle?.custody?.walletId}
                        className="mt-4 inline-flex items-center gap-2 rounded-2xl bg-[#a5443a] px-4 py-3 text-sm font-semibold text-white transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#8f3f34] disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <AlertTriangle className="h-4 w-4" />
                        {isExecutingRecovery ? 'Stopping…' : 'Stop the circle'}
                      </button>
                      {!circle?.custody?.walletId && (
                        <p className="mt-2 text-xs text-[#8f3f34]/80">
                          Still finding the circle&rsquo;s wallet, which the stop needs. Refresh if
                          this persists.
                        </p>
                      )}
                    </div>
                  )}

                  {!recoveryProposal && (recoveryStatus?.rawState === 2 || recoveryStatus?.rawState === 3) && (
                    <div className={`${detailCardClass} mt-6 p-5`}>
                      {completionRecord ? (
                        <>
                          <p className={detailLabelClass}>Circle closed</p>
                          <h3 className="mt-3 text-xl font-semibold tracking-[-0.03em] text-[#171923]">
                            Closed by the organizer
                          </h3>
                          <p className="mt-3 text-sm leading-7 text-[#5f6674]">
                            The organizer closed this circle on{' '}
                            {new Date(completionRecord.completedAtMs).toLocaleDateString()} after lap{' '}
                            {completionRecord.cycleNo}. Every security deposit goes back to the member who paid it, and
                            no new round can be opened.
                          </p>
                        </>
                      ) : (
                        <>
                          <p className={detailLabelClass}>Proposal</p>
                          <h3 className="mt-3 text-xl font-semibold tracking-[-0.03em] text-[#171923]">
                            Vote window closed
                          </h3>
                          <p className="mt-3 text-sm leading-7 text-[#5f6674]">
                            The circle has stopped, so there is nothing left to vote on.
                            {completionReadFailed
                              ? ' We could not check whether the organizer closed it; refresh to try again.'
                              : ''}
                          </p>
                        </>
                      )}
                      {account && recoveryStatus?.rawState === 2 && (
                        <div className="mt-4">
                          <button
                            type="button"
                            onClick={() => void handleClaimOwnRefund()}
                            disabled={isClaimingOwnRefund}
                            className="inline-flex items-center gap-2 rounded-2xl bg-[#171923] px-4 py-3 text-sm font-semibold text-white transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#2b2f3a] disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {isClaimingOwnRefund ? 'Sending...' : 'Get my security deposit back'}
                          </button>
                          <p className="mt-2 text-xs leading-5 text-[#7a818e]">
                            Only your own recorded deposit, paid to you. Nothing happens if it has already come back.
                          </p>
                        </div>
                      )}
                    </div>
                  )}

                  <div className={`${detailCardClass} mt-6 p-5`}>
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                      <div>
                        <p className={detailLabelClass}>{ORGANIZER_AWAY_EYEBROW}</p>
                        <h3 className="mt-2 text-xl font-semibold tracking-[-0.03em] text-[#171923]">
                          {recoveryStatus?.autoReleaseEnabled ? 'Delegate first, then members' : 'No delegate for this circle'}
                        </h3>
                        <p className="mt-2 text-sm leading-6 text-[#5f6674]">
                          {recoveryStatus?.autoReleaseEnabled
                            ? 'When the away period runs out, the delegate gets the first 24 hours to stop the circle. If the delegate is no longer a member by then, or doesn’t act within 24 hours, any other member can.'
                            : 'This circle was set up without a delegate, so stopping it needs a stop vote and a majority of members to vote yes.'}
                        </p>
                      </div>
                      {canTriggerAutoRelease && (
                        <button
                          type="button"
                          onClick={handleTriggerAutoRelease}
                          disabled={isSubmittingAutoRelease || loadingRecoveryExecution}
                          className="inline-flex items-center gap-2 rounded-2xl bg-[#d28a2d] px-4 py-3 text-sm font-semibold text-white transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#b97721] disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <AlertTriangle className="h-4 w-4" />
                          {isSubmittingAutoRelease ? 'Stopping…' : 'Stop the circle'}
                        </button>
                      )}
                    </div>

                    <div className="mt-5 grid gap-3 sm:grid-cols-2">
                      <div className={`${detailCardClass} border-[#e9e1d6] bg-white p-4 shadow-none`}>
                        <p className={detailLabelClass}>Away period last started</p>
                        <p className="mt-2 text-sm font-semibold text-[#171923]">
                          {recoveryStatus?.autoReleaseEnabled
                            ? formatDate(recoveryStatus.lastAdminHeartbeatAt, true)
                            : 'Not set up'}
                        </p>
                        <p className="mt-1 text-xs text-[#5f6674]">
                          {recoveryStatus?.autoReleaseEnabled
                            ? autoReleaseUi.ready
                              ? 'The away period has run out.'
                              : 'The away period counts from this date.'
                            : 'This circle has no away period.'}
                        </p>
                      </div>
                      <div className={`${detailCardClass} border-[#e9e1d6] bg-white p-4 shadow-none`}>
                        <p className={detailLabelClass}>Members can act from</p>
                        <p className="mt-2 text-sm font-semibold text-[#171923]">
                          {recoveryStatus?.autoReleaseEnabled && awayDelegate === 'unknown'
                            ? 'Checking…'
                            : autoReleaseUi.memberFallbackUnlockTime
                              ? formatDate(autoReleaseUi.memberFallbackUnlockTime, true)
                              : 'Not set up'}
                        </p>
                        <p className="mt-1 text-xs text-[#5f6674]">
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
                      <div className={`${detailCardClass} border-[#e9e1d6] bg-white p-4 shadow-none`}>
                        <p className={detailLabelClass}>Delegate</p>
                        <p className="mt-2 break-all font-mono text-sm font-semibold text-[#171923]">
                          {autoReleaseUi.configuredDelegate
                            ? autoReleaseUi.configuredDelegate
                            : awayDelegate === 'to-choose'
                              ? 'Not chosen yet'
                              : 'None set'}
                        </p>
                        <p className="mt-1 text-xs text-[#5f6674]">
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
                      <div className={`${detailCardClass} border-[#e9e1d6] bg-white p-4 shadow-none`}>
                        <p className={detailLabelClass}>Your role</p>
                        <p className="mt-2 text-sm font-semibold text-[#171923]">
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
                        <p className="mt-1 text-xs text-[#5f6674]">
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

                    <div className={`mt-5 rounded-[18px] border p-4 text-sm leading-6 ${
                      canTriggerAutoRelease
                        ? 'border-[#e6c28f] bg-[#fff5e7] text-[#8a5a21]'
                        : autoReleaseUi.ready
                          ? 'border-[#e9e1d6] bg-white text-[#5f6674]'
                          : 'border-[#e9e1d6] bg-white text-[#5f6674]'
                    }`}>
                      {recoveryStatus?.rawState === 2 || recoveryStatus?.rawState === 3 ? (
                        'This circle has already been stopped.'
                      ) : !recoveryStatus?.autoReleaseEnabled ? (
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

                  {(recoveryExecutionStarted || recoveryStatus?.rawState === 2 || recoveryStatus?.rawState === 3) && (
                    <div className={`${detailCardClass} mt-6 p-5`}>
                      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                        <div>
                          <p className={detailLabelClass}>Execution</p>
                          <h3 className="mt-2 text-xl font-semibold tracking-[-0.03em] text-[#171923]">Refund progress</h3>
                          <p className="mt-2 text-sm leading-6 text-[#5f6674]">
                            Each refund shows here as it goes through, with a summary when they&apos;re done.
                          </p>
                        </div>
                        <span className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-medium ${
                          recoveryExecutionCompleted
                            ? 'bg-[#eef7f0] text-[#24553a]'
                            : 'bg-[#fff5e7] text-[#8a5a21]'
                        }`}>
                          {loadingRecoveryExecution
                            ? 'Refreshing execution...'
                            : recoveryExecutionCompleted
                              ? 'Completed'
                              : 'In progress'}
                        </span>
                      </div>

                      {recoveryExecution ? (
                        <>
                          <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                            <div className={`${detailCardClass} p-5`}>
                              <p className={detailLabelClass}>Started</p>
                              <p className="mt-3 text-sm font-semibold text-[#171923]">
                                {formatDate(recoveryExecution.startedAt, true)}
                              </p>
                              <p className="mt-1 text-sm text-[#5f6674]">
                                by {recoveryExecution.executor.slice(0, 6)}...{recoveryExecution.executor.slice(-4)}
                              </p>
                            </div>
                            <div className={`${detailCardClass} p-5`}>
                              <p className={detailLabelClass}>Path</p>
                              <p className="mt-3 text-sm font-semibold text-[#171923]">
                                {recoveryExecution.usedAutoRelease ? STOP_PATH_LABEL.organizerAway : STOP_PATH_LABEL.memberVote}
                              </p>
                              <p className="mt-1 text-sm text-[#5f6674]">
                                {recoveryExecutionCompleted ? 'Finished' : 'Still in progress'}
                              </p>
                            </div>
                            <div className={`${detailCardClass} p-5`}>
                              <p className={detailLabelClass}>Members refunded</p>
                              <p className="mt-3 text-2xl font-semibold text-[#171923]">
                                {recoveryExecution.refundedMembers} / {recoveryExecution.totalMembers}
                              </p>
                              <p className="mt-1 text-sm text-[#5f6674]">Members with non-zero refunds processed</p>
                            </div>
                            <div className={`${detailCardClass} p-5`}>
                              <p className={detailLabelClass}>Completed</p>
                              <p className="mt-3 text-sm font-semibold text-[#171923]">
                                {recoveryExecution.completedAt ? formatDate(recoveryExecution.completedAt, true) : 'Pending'}
                              </p>
                              <p className="mt-1 text-sm text-[#5f6674]">
                                {recoveryStatus?.stateLabel || 'Recovery state unavailable'}
                              </p>
                            </div>
                          </div>

                          <div className="mt-6">
                            <div className="mb-2 flex items-center justify-between gap-3">
                              <p className="text-sm font-medium text-[#334155]">Execution progress</p>
                              <p className="text-xs text-[#7a818e]">
                                {recoveryExecution.refundedMembers} / {Math.max(recoveryExecution.totalMembers, 1)} members
                              </p>
                            </div>
                            <div className="h-3 rounded-full bg-[#e8e0d3]">
                              <div
                                className={`h-3 rounded-full transition-all duration-500 ${
                                  recoveryExecutionCompleted ? 'bg-[#2f7a51]' : 'bg-[#d28a2d]'
                                }`}
                                style={{ width: `${recoveryExecutionProgress}%` }}
                              />
                            </div>
                          </div>

                          <div className="mt-6 grid gap-4 sm:grid-cols-2">
                            <div className={`${detailCardClass} p-5`}>
                              <p className={detailLabelClass}>Total SUI refund</p>
                              <p className="mt-3 text-sm font-semibold text-[#171923]">
                                {formatRecoveryAssetAmount(recoveryExecution.totalSuiRefundRaw, 9, 'SUI')}
                              </p>
                            </div>
                            <div className={`${detailCardClass} p-5`}>
                              <p className={detailLabelClass}>Total stablecoin refund</p>
                              <p className="mt-3 text-sm font-semibold text-[#171923]">
                                {formatRecoveryAssetAmount(
                                  recoveryExecution.totalStablecoinRefundRaw,
                                  recoveryStablecoinMeta.decimals,
                                  recoveryStablecoinMeta.label,
                                )}
                              </p>
                            </div>
                          </div>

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
                            title="Recent refund events"
                            emptyMessage="No member refund events have been emitted yet."
                            maxItems={6}
                            className="mt-6 border-[#e9e1d6] bg-[#fbfaf7]"
                          />
                        </>
                      ) : (
                        <div className="mt-6 rounded-[18px] border border-[#e9e1d6] bg-white p-4 text-sm leading-6 text-[#5f6674]">
                          {recoveryExecutionReadFailed
                            ? 'We couldn’t read the recovery execution events just now. Use Refresh to try again.'
                            : 'The circle is in a recovery lifecycle state, but the current RPC response has not returned execution events yet.'}
                        </div>
                      )}
                    </div>
                  )}
                  </div>
                  ) : null}
                </div>
              )}
            </section>

            <aside className="space-y-6">
              <div className={`${pageSurfaceClass} p-6`}>
                <p className={detailLabelClass}>What you can do</p>
                <h2 className="mt-3 text-xl font-semibold tracking-[-0.03em] text-[#171923]">
                  {isAdmin ? 'Run this circle' : 'Pay in and collect'}
                </h2>
                <p className="mt-3 text-sm leading-6 text-[#5f6674]">
                  {isAdmin
                    ? 'Pay your share or collect your payout. As the organizer you also approve members and open each round.'
                    : 'Pay your share, see who has paid, and collect the pot when it is your turn.'}
                </p>

                <div className="mt-6 space-y-3">
                  <button
                    onClick={() => router.push(`/circle/${circle.id}/contribute`)}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-[#1d2533] px-4 py-3.5 text-sm font-semibold text-white transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#101723]"
                  >
                    Pay or collect
                    <ArrowUpRight className="h-4 w-4" />
                  </button>

                  {isAdmin && (
                    <button
                      onClick={() => router.push(`/circle/${circle.id}/manage`)}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-2xl border border-[#d7cec1] bg-white px-4 py-3.5 text-sm font-semibold text-[#334155] transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#fbfaf7]"
                    >
                      Manage circle
                      <ArrowUpRight className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
              <div className={`${pageSurfaceClass} p-6`}>
                <p className={detailLabelClass}>Circle details</p>
                <div className="mt-5 space-y-4">
                  <div className={`${detailCardClass} p-4`}>
                    <p className={detailLabelClass}>Circle number</p>
                    <div className="mt-3 flex items-center justify-between gap-3">
                      <p className="text-sm font-semibold text-[#171923]">
                        {shortenId(circle.id)}
                      </p>
                      <button
                        onClick={() => copyToClipboard(circle.id, 'id')}
                        className={`inline-flex items-center gap-2 rounded-full border px-3 py-2 text-xs font-semibold transition-colors duration-200 ${
                          copiedId
                            ? 'border-[#cfe2d5] bg-[#eef7f0] text-[#24553a]'
                            : 'border-[#d7cec1] bg-white text-[#334155] hover:bg-[#fbfaf7]'
                        }`}
                      >
                        <Copy className="h-3.5 w-3.5" />
                        {copiedId ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                  </div>

                  <div className={`${detailCardClass} p-4`}>
                    <p className={detailLabelClass}>Organizer&apos;s account</p>
                    <p className="mt-3 break-all text-sm font-medium leading-6 text-[#334155]">
                      {shortenId(circle.admin)}
                    </p>
                  </div>

                  {isAdmin && (
                    <button
                      onClick={() => copyToClipboard(circle.id, 'link')}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-2xl border border-[#d7cec1] bg-white px-4 py-3 text-sm font-semibold text-[#334155] transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#fbfaf7]"
                    >
                      <Link2 className="h-4 w-4" />
                      Copy invite link
                    </button>
                  )}
                </div>
              </div>

            </aside>
          </div>
        ) : loadError ? (
          <div className={`${pageSurfaceClass} p-12 text-center`}>
            <AlertTriangle className="mx-auto h-8 w-8 text-[#b45309]" />
            <h2 className="mt-4 text-2xl font-semibold tracking-[-0.04em] text-[#171923]">
              Couldn&apos;t load this circle just now
            </h2>
            <p className="mt-3 text-sm leading-6 text-[#667085] sm:text-base">
              The network did not answer when we read this circle. That is not
              the same as the circle being gone, so try again in a moment.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <button
                onClick={() => {
                  void fetchCircleDetails();
                }}
                className="inline-flex items-center gap-2 rounded-full bg-[#171923] px-4 py-2.5 text-sm font-semibold text-white transition-all duration-200 hover:-translate-y-0.5"
              >
                <RefreshCw className="h-4 w-4" />
                Try again
              </button>
              <button
                onClick={() => router.push('/dashboard')}
                className="inline-flex items-center gap-2 rounded-full border border-[#d7cec1] bg-white px-4 py-2.5 text-sm font-semibold text-[#334155] transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#fbfaf7]"
              >
                <ArrowLeft className="h-4 w-4" />
                Back to dashboard
              </button>
            </div>
          </div>
        ) : (
          <div className={`${pageSurfaceClass} p-12 text-center`}>
            <h2 className="text-2xl font-semibold tracking-[-0.04em] text-[#171923]">
              Circle not found
            </h2>
            <p className="mt-3 text-sm leading-6 text-[#667085] sm:text-base">
              This circle is unavailable or you no longer have access to view it.
            </p>
            <button
              onClick={() => router.push('/dashboard')}
              className="mt-6 inline-flex items-center gap-2 rounded-full border border-[#d7cec1] bg-white px-4 py-2.5 text-sm font-semibold text-[#334155] transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#fbfaf7]"
            >
              <ArrowLeft className="h-4 w-4" />
              Back to dashboard
            </button>
          </div>
        )}
      </main>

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
    </div>
  );
}
