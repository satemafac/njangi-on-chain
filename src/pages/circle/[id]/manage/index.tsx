import React, { useEffect, useState, useMemo, useCallback, useRef } from 'react';
import { useRouter } from 'next/router';
import { useAuth } from '@/contexts/AuthContext';
import { SuiEvent } from '@mysten/sui/client';
import { toast } from 'react-hot-toast';
import { copyToClipboard as copyTextToClipboard, manualCopyMessage } from '@/lib/copy-to-clipboard';
import { Copy, Check, X, ListOrdered, CheckCircle, AlertTriangle, Edit3, Users, RefreshCw, Clock, Loader2, MoreHorizontal } from 'lucide-react';
import * as Tooltip from '@radix-ui/react-tooltip';
import { RecoveryRefundTable } from '@/components/recovery/RecoveryRefundTable';
import { RecoveryStateBadge } from '@/components/recovery/RecoveryStateBadge';
import { getCircleConfigFieldsFromDynamicFields } from '@/lib/circle-config';
import { isRecoveryStopped, parseRecoveryStateValue } from '@/lib/circle-recovery-state';
import { isResolvedSuiObjectId } from '@/lib/sui-object-id';
import {
  getMigrationLedgerFromDynamicFields,
  resolveMigrationRatification,
  type MigrationLedger,
} from '@/lib/circle-migration';
import {
  getRecoveryAutoReleaseUiState,
  parseRecoveryStatus,
  type RecoveryStatusSnapshot,
} from '@/lib/recovery-liveness';
import {
  getRecoveryDelegateValidationError,
  normalizeRecoveryDelegateAddress,
} from '@/lib/recovery-delegate';
import {
  loadRecoveryExecutionDetail,
  membersWithDepositReturned,
  type RecoveryExecutionStatus,
  type RecoveryMemberDepositRefund,
} from '@/lib/recovery-execution';
import { getRecoveryProposalUiState, getRecoveryDelegateCardCopy } from '@/lib/recovery-ui';
import { startDelegateStep, type StartDelegateStep } from '@/lib/start-delegate-step';
import { DELEGATE_SETTINGS_UNREAD, startDelegateGate } from '@/lib/start-delegate-step';
import { resolveCustodyWalletId } from '@/lib/custody-wallet-discovery';
import { recoveryCoinTypeErrorMessage, resolveRecoveryCoinType } from '@/lib/recovery-coin-type';
import { resolveStablecoinMetadata } from '@/lib/stablecoin-metadata';
import { readCustodyBalances, splitUsdcCustody, type CustodyBalances } from '@/lib/custody-wallet-balance';
import { useCircleCoinTerms } from '@/lib/circle-coin-terms';
import { isCircleWindDownEnabled } from '@/config/feature-flags';
import { waitForTxIndexed } from '@/lib/wait-for-tx-indexed';
import { lookupMemberNames } from '@/lib/member-name-lookup';
import { supportedCoinBySymbol, UNSUPPORTED_COIN_LABEL } from '@/lib/supported-coins';
import { priceService } from '../../../../services/price-service';
import { JoinRequest } from '../../../../services/database-service';
import { circleMoveTypes, readCirclePackageId } from '../../../../services/circle-service';
import {
  getCurrentCoinTypes,
  getCurrentNetwork,
} from '../../../../services/network-config';
import RotationOrderList from '../../../../components/RotationOrderList';
import CircleMigrationPanel from '../../../../components/CircleMigrationPanel';
import ConfirmationModal from '../../../../components/ConfirmationModal';
import BillingUpsellModal, {
  parseUpgradeRequired,
  type UpgradeRequiredDetails,
} from '@/components/BillingUpsellModal';
import { humanizeErrorMessage, moveAbortUserMessage } from '@/lib/user-error-messages';
import { JOIN_REQUESTS_LOAD_FAILED, joinRequestAccessMessage } from '@/lib/join-request-access-copy';
import { JOIN_REQUEST_TIME_UNKNOWN, formatJoinRequestTime } from '@/lib/join-request-time';
import {
  ADVANCED_TILE,
  MANAGE_PAGE_INTRO,
  circleNotStarted,
  safetyTile,
  unreadMemberStatus,
} from '@/lib/manage-page-copy';
import { circleLifecycleLabel } from '@/lib/circle-lifecycle-label';
import { recoveryStateCardLabel } from '@/lib/circle-status-badge';
import {
  ORGANIZER_AWAY_EYEBROW_FOR_ORGANIZER,
  awayDelegateState,
  organizerAwayIntroForOrganizer,
  organizerAwayTitleForOrganizer,
  plainDelegateProblem,
  stopPathLabel,
} from '@/lib/organizer-away-copy';
import { isSuiCoinType, readCircleCompletion, type CircleCompletionRecord } from '@/lib/v11-circle-tx';
import { memberListLabel, memberListText, organizerTagShown } from '@/lib/member-list-label';
import { seatName } from '@/lib/seat-name';
import {
  ZkLoginClient,
  ZkLoginError,
} from '../../../../services/zkLoginClient';
import WhatsAppCircleIntegration from '../../../../components/WhatsAppCircleIntegration';
import CycleEscrowPanel from '@/components/CycleEscrowPanel';
import type { EscrowStage } from '@/lib/cycle-escrow-collect';
import MilestonesManageCard from '@/components/milestones/MilestonesManageCard';
import { resolveCircleSettlementCoin } from '@/lib/circle-settlement';
import {
  readRoundOpen,
  settlementModeLock,
  settlementModeLockMessage,
  type RoundOpenRead,
} from '@/lib/settlement-mode-lock';
import {
  readObject,
  readAllEvents,
  readDynamicFieldObject,
  listDynamicFields,
  isGoneObjectResponse,
  queryEventsCached,
  invalidateObject,
  invalidateSuiRead,
} from '@/lib/sui-read';
import { getReadingSuiClient } from '@/lib/reading-sui-client';
import { withCircleReadRetries } from '@/lib/circle-read-retry';
import { allDepositsHeldForRounds, depositsHeldButFlagsCleared } from '@/lib/deposit-status';
import { logSuiReadError } from '@/services/sui-rpc-failover';
import type { NetworkType } from '@/services/whatsapp-registry-service';
import { circleStartedFromFields } from '@/lib/cycle-escrow-discovery';
import { nextPayoutView } from '@/lib/next-payout';
import { useCurrentRounds } from '@/hooks/useCurrentRounds';
import { safetyView } from '@/lib/safety-disclosure';
import { SafetySummary } from '@/components/recovery/SafetySummary';
import { startBlockedReason } from '@/lib/start-blocked-reason';
import { organizerPlan, type OrganizerActionTarget } from '@/lib/organizer-next-step';
import { OrganizerNextStepCard } from '@/components/manage/OrganizerNextStepCard';
import { JumpChip, MemberState, PayoutPosition, SectionHead } from '@/components/manage/parts';
import {
  Screen,
  StageHeader,
  Facts,
  Notice,
  Status,
  EmptyState,
  Skeleton,
  More,
  Sheet,
  ButtonLink,
  buttonClass,
  RotationRing,
  RingAmount,
  type RingSeat,
} from '@/components/njangi';
import { useTranslation } from '@/hooks/useTranslation';
import { pinnedAmountText } from '@/lib/circle-amount-display';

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
  currentMembers: number;
  currentCycle: number; // Add currentCycle property
  isActive: boolean;
  autoSwapEnabled: boolean;
  paused: boolean; // Added paused state flag
  custody?: {
    walletId: string;
    stablecoinEnabled: boolean;
    stablecoinType: string;
    stablecoinCoinType?: string;
    stablecoinBalance: number;
    suiBalance: number;
    securityDeposits?: number;
  };
}

// Assuming we'll need a Member type as well
interface Member {
  address: string;
  memberObjectId?: string;
  joinDate?: number;
  status: 'active' | 'suspended' | 'exited';
  position?: number; // Add position field
  depositPaid?: boolean; // Add depositPaid field
  depositBalanceRaw?: bigint;
  lastContributionRaw?: bigint;
}

type ManageSectionKey = 'overview' | 'recovery' | 'members' | 'approvals' | 'invite' | 'actions' | 'tools' | 'rounds' | 'lap';

// Debug logging utility
const DEBUG = process.env.NODE_ENV === 'development';
const debugLog = (message: string, data?: unknown) => {
  if (DEBUG) {
    console.log(`[CircleManage] ${message}`, data || '');
  }
};

// Utility function to get shortened address for logs
const shortenAddress = (address: string) => {
  if (!address) return '';
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
};

const normalizeAddress = (value: string | null | undefined): string | null =>
  typeof value === 'string' && value.length > 0 ? value.toLowerCase() : null;

const parseU64Like = (value: unknown): bigint => {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return BigInt(Math.max(0, Math.trunc(value)));
  if (typeof value === 'string' && /^\d+$/.test(value)) return BigInt(value);
  return 0n;
};

const toDisplayAmount = (value: bigint, decimals: number): number => {
  if (value <= 0n) return 0;
  return Number(value) / 10 ** decimals;
};

const formatTokenAmount = (value: number, maxFractionDigits: number): string => {
  if (!Number.isFinite(value)) return '0';
  const fixed = value.toFixed(maxFractionDigits);
  return fixed.replace(/\.?0+$/, '');
};

// Utility function to extract configuration from transaction inputs
const extractConfigFromTransactionInputs = (inputs: { type?: string; value?: unknown }[]): Record<string, unknown> => {
  const transactionInput: Record<string, unknown> = {};
  
  if (inputs.length > 1 && inputs[1]?.type === 'pure') transactionInput.contribution_amount = inputs[1].value;
  if (inputs.length > 2 && inputs[2]?.type === 'pure') transactionInput.currency_type = inputs[2].value;
  if (inputs.length > 3 && inputs[3]?.type === 'pure') transactionInput.contribution_amount_local = inputs[3].value;
  if (inputs.length > 4 && inputs[4]?.type === 'pure') transactionInput.security_deposit = inputs[4].value;
  if (inputs.length > 5 && inputs[5]?.type === 'pure') transactionInput.security_deposit_local = inputs[5].value;
  if (inputs.length > 6 && inputs[6]?.type === 'pure') transactionInput.cycle_day = inputs[6].value;
  
  return transactionInput;
};

// Utility function to process configuration values
const processConfigValues = (
  transactionInput: Record<string, unknown> | undefined,
  circleCreationEventData: CircleCreatedEvent | undefined
) => {
  const configValues = {
    contributionAmount: 0,
    contributionAmountUsd: 0,
    securityDeposit: 0,
    securityDepositUsd: 0,
    cycleLength: 0,
    cycleDay: 1,
    maxMembers: 3,
    autoSwapEnabled: false,
  };

  // Use values from transaction/event first (most reliable for creation)
  if (transactionInput) {
    if (transactionInput.contribution_amount) configValues.contributionAmount = Number(transactionInput.contribution_amount) / 1e9;
    if (transactionInput.security_deposit) configValues.securityDeposit = Number(transactionInput.security_deposit) / 1e9;
    if (transactionInput.cycle_day) configValues.cycleDay = Number(transactionInput.cycle_day);
    
    // Handle local currency amounts (new format)
    if (transactionInput.contribution_amount_local) {
      configValues.contributionAmountUsd = Number(transactionInput.contribution_amount_local) / 100;
    } else if (transactionInput.contribution_amount_usd) {
      configValues.contributionAmountUsd = Number(transactionInput.contribution_amount_usd) / 100;
    }
    
    if (transactionInput.security_deposit_local) {
      configValues.securityDepositUsd = Number(transactionInput.security_deposit_local) / 100;
    } else if (transactionInput.security_deposit_usd) {
      configValues.securityDepositUsd = Number(transactionInput.security_deposit_usd) / 100;
    }
  }
  
  if (circleCreationEventData) {
    if (circleCreationEventData.cycle_length) configValues.cycleLength = Number(circleCreationEventData.cycle_length);
    if (circleCreationEventData.max_members) configValues.maxMembers = Number(circleCreationEventData.max_members);
    
    // Use local currency amounts if available (new format)
    if (circleCreationEventData.contribution_amount_local) {
      configValues.contributionAmountUsd = Number(circleCreationEventData.contribution_amount_local) / 100;
    }
    if (circleCreationEventData.security_deposit_local) {
      configValues.securityDepositUsd = Number(circleCreationEventData.security_deposit_local) / 100;
    }
  }
  
  return configValues;
};

/** The event lists only the deposit fallback needs (a member without a readable record). */
interface DepositFallbackEvents {
  memberActivatedEvents: SuiEvent[];
  custodyEvents: SuiEvent[];
  securityReturnedEvents: SuiEvent[];
}

// Utility function to check member deposit status using multiple methods
const checkMemberDepositStatus = async (
  circleId: string,
  membersTableId: string | undefined,
  address: string,
  // Read only when a member's own record cannot say (package-wide scans).
  loadFallbackEvents: () => Promise<DepositFallbackEvents>,
): Promise<{ hasPaid: boolean; position?: number; depositBalanceRaw: bigint; lastContributionRaw: bigint; memberObjectId: string | null }> => {
  let hasPaid = false;
  let position: number | undefined = undefined;
  let depositBalanceRaw = 0n;
  let lastContributionRaw = 0n;
  let memberObjectId: string | null = null;
  let resolvedFromStruct = false;

  // Method 1: the Member struct's deposit_paid flag. A read that fails throws
  // (sui-read) and is not an unpaid deposit, so the events below never stand
  // in for it; only a confirmed missing record falls through to them.
  const memberField = membersTableId
    ? await readDynamicFieldObject(membersTableId, { type: 'address', value: address })
    : null;

  try {
    if (memberField) {
      const candidateObjectId = (memberField.data as { objectId?: string } | undefined)?.objectId;
      if (typeof candidateObjectId === 'string' && candidateObjectId.length > 0) {
        memberObjectId = candidateObjectId;
      }
      
      if (memberField.data?.content && 'fields' in memberField.data.content) {
        const memberFields = memberField.data.content.fields as {
          value?: {
            fields?: {
              deposit_paid?: boolean,
              deposit_balance?: string | number,
              last_contribution?: string | number,
              payout_position?: { fields?: { vec?: string[] } }
            }
          }
        };
        
        if (memberFields.value?.fields?.deposit_paid !== undefined) {
          resolvedFromStruct = true;
          hasPaid = Boolean(memberFields.value.fields.deposit_paid);
          depositBalanceRaw = parseU64Like(memberFields.value.fields.deposit_balance);
          lastContributionRaw = parseU64Like(memberFields.value.fields.last_contribution);
          debugLog(`Deposit status from Member struct`, { address: shortenAddress(address), hasPaid });
          
          // Also try to get position if available
          if (memberFields.value.fields.payout_position?.fields?.vec?.length) {
            try {
               position = parseInt(memberFields.value.fields.payout_position.fields.vec[0], 10);
            } catch (parseErr) { 
              debugLog('Failed to parse position from struct', parseErr);
            }
          }
        }
      }
    }
  } catch {
    debugLog(`Could not parse the Member struct for ${shortenAddress(address)}, using events`, null);
  }
  
  // The Member record answered: no event scan is needed.
  if (resolvedFromStruct) {
    return { hasPaid, position, depositBalanceRaw, lastContributionRaw, memberObjectId };
  }
  const { memberActivatedEvents, custodyEvents, securityReturnedEvents } = await loadFallbackEvents();

  // Method 2: Fallback to MemberActivated Event (using pre-fetched data)
  if (!resolvedFromStruct && !hasPaid) {
     hasPaid = memberActivatedEvents.some(event => {
       const parsed = event.parsedJson as { circle_id?: string; member?: string };
       return parsed?.circle_id === circleId && parsed?.member === address;
     });
     if(hasPaid) debugLog(`Deposit status from MemberActivated event`, { address: shortenAddress(address), hasPaid });
  }

  // Method 3: Fallback to CustodyDeposited Event (Type 3, using pre-fetched data)
  if (!resolvedFromStruct && !hasPaid) {
    hasPaid = custodyEvents.some(e => {
       const p = e.parsedJson as { circle_id?: string; member?: string; operation_type?: number | string };
       return p?.circle_id === circleId && p?.member === address && (p?.operation_type === 3 || p?.operation_type === "3");
    });
    if(hasPaid) debugLog(`Deposit status from CustodyDeposited event`, { address: shortenAddress(address), hasPaid });
  }

  // Check SecurityDepositReturned Event to override hasPaid (using pre-fetched data)
  try {
    if (resolvedFromStruct) {
      return { hasPaid, position, depositBalanceRaw, lastContributionRaw, memberObjectId };
    }

    const hasReturnedEvent = securityReturnedEvents.some(event => {
      const parsed = event.parsedJson as { circle_id?: string; member?: string; };
      return parsed?.circle_id === circleId && parsed?.member?.toLowerCase() === address.toLowerCase();
    });

    if (hasReturnedEvent) {
      hasPaid = false; // Override: if a deposit was returned, it's no longer considered paid
      depositBalanceRaw = 0n;
      debugLog(`Deposit marked as UNPAID due to SecurityDepositReturned event`, { address: shortenAddress(address) });
    }
  } catch (eventError) {
    debugLog(`Error checking SecurityDepositReturned events`, { address: shortenAddress(address), error: eventError });
  }
  
  return { hasPaid, position, depositBalanceRaw, lastContributionRaw, memberObjectId };
};

// Constants for time calculations
const MS_PER_DAY = 86400000; // 24 * 60 * 60 * 1000

/** What the Start area says for a circle that is stopped or closed. */
const START_STOPPED_LINE = "This circle is no longer running, so it can't be started again.";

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
// Define types for SUI object field values
type SuiFieldValue = string | number | boolean | null | undefined | SuiFieldValue[] | Record<string, unknown>;

// Refine the parseMoveError function with a new regex and more logging
const parseMoveError = (error: string): { code: number; message: string } => {
  // **Revised Regex:** Try a simpler pattern to capture the code after MoveAbort
  const moveAbortMatch = error.match(/MoveAbort\(MoveLocation \{ module: ModuleId \{ address: [0-9a-fA-Fx]+, name: Identifier\("([^\"]+)"\) \}, function: \d+, instruction: \d+, function_name: Some\("([^\"]+)"\) \}, (\d+)\)/);

  if (moveAbortMatch && moveAbortMatch[1] && moveAbortMatch[2] && moveAbortMatch[3]) { 
    const moduleName = moveAbortMatch[1];
    const functionName = moveAbortMatch[2];
    const codeString = moveAbortMatch[3];
    console.log(`[parseMoveError] MoveAbort matched. Module: ${moduleName}, Function: ${functionName}, Raw code string: "${codeString}"`); 
    try {
      const code = parseInt(codeString, 10);
      console.log(`[parseMoveError] Parsed code: ${code}`); 

      if (isNaN(code)) {
         console.error("[parseMoveError] Failed to parse code number.");
         // Fall through to generic error if parsing fails
      } else {
        // Refusals with copy shared across the app (user-error-messages.ts):
        // the v11 round guard, pinned coin terms, retired actions.
        const sharedRefusal = moveAbortUserMessage(error);
        if (sharedRefusal) return { code, message: sharedRefusal };

        // Specific error mapping based on module/function and code
        if (moduleName === 'njangi_circles' && (functionName === 'admin_approve_member' || functionName === 'admin_approve_members')) {
            switch (code) {
                case 7: return { code, message: 'Only the organizer can perform this action.' };
                case 5: // ECircleFull in the context of approve_member means already a member
                    return { code, message: 'Member approval failed: This user is already a member of the circle.' };
                case 29: // ECircleCapacityReached
                    return { code, message: 'Cannot add more members: Circle has reached its maximum member limit.' };
                case 58: // ECircleNotPausedForConfigChange
                    return { code, message: 'New members can only be added before the circle starts, or while it is paused between rounds. A member added mid-round has no place in the payout order and could never be paid.' };
                default:
                    return { code, message: `Circle Error ${code}: Member approval failed.` };
            }
        }
        
        if (moduleName === 'njangi_circles' && functionName === 'activate_circle') {
            switch (code) {
                case 7: return { code, message: 'Only the organizer can perform this action.' };
                case 21: return { code, message: 'The circle could not start: some members have not paid their security deposit yet.' };
                case 22: return { code, message: 'The circle could not start: it needs at least 3 members.' }; // Updated based on Move code
                case 54: return { code, message: 'This circle has already started.' }; // ECircleNotActive
                case 55: return { code, message: 'This circle has already started.' }; // ECircleIsActive
                case 71: return { code, message: 'The circle could not start: your delegate must be a member of the circle other than you.' };
                case 79: return { code, message: 'The circle could not start: every member must confirm where this circle currently stands first.' };
                // E_RECOVERY_NOT_ACTIVE: stopped, refunded, or a stop proposal pending.
                case 96: return { code, message: "This circle can't be started: it has been stopped, or a stop has been proposed." };
                default: return { code, message: `The circle could not start (error ${code}).` };
            }
        }
        
        if (
          moduleName === 'njangi_circles'
          && (
            functionName === 'declare_migration_state'
            || functionName === 'acknowledge_migration_state'
            || functionName === 'clear_migration_state'
          )
        ) {
            switch (code) {
                case 7: return { code, message: "Only the organizer can record where the circle stands" };
                case 8: return { code, message: "Only members in the payout order can confirm this" };
                case 29: return { code, message: "That position is outside this circle's payout order" };
                case 55: return { code, message: "The circle has already started, so its history can no longer be changed" };
                case 76: return { code, message: "This circle has no recorded history to confirm" };
                case 77: return { code, message: "The details changed since you opened this page. Reload and confirm again." };
                case 78: return { code, message: "You have already confirmed this" };
                case 80: return { code, message: "Give every member a place in the payout order first" };
                case 81: return { code, message: "There is nothing to record — this is an ordinary new circle" };
                default: return { code, message: `Migration Error ${code}: Operation failed.` };
            }
        }

        if (moduleName === 'njangi_circles' && (functionName === 'set_rotation_position' || functionName === 'reorder_rotation_positions')) {
            switch(code) {
                case 7: return { code, message: "Only the organizer can set rotation positions" };
                case 8: return { code, message: "Member is not part of this circle" };
                case 29: // EInvalidRotationPosition or EInvalidRotationLength depending on function
                    return { code, message: "Position/Order Error: Invalid position or order length provided." }; 
                case 30: return { code, message: "Position is already taken by another member" };
                default: return { code, message: `Rotation Error ${code}: Operation failed.` };
            }
        }

        if (
          moduleName === 'njangi_circles' &&
          (
            functionName === 'propose_emergency_stop'
            || functionName === 'vote_emergency_stop'
            || functionName === 'execute_recovery'
            || functionName === 'trigger_auto_release'
            || functionName === 'stop_for_recovery'
            || functionName === 'stop_for_auto_release'
            || functionName === 'execute_recovery_asset'
            || functionName === 'trigger_auto_release_asset'
          )
        ) {
          switch (code) {
            case 7: return { code, message: 'Only the organizer can call a stop vote.' };
            case 62: return { code, message: "No member can vote right now, so a stop vote can't be called." };
            case 63: return { code, message: "This account can't vote in this stop vote. Only members who were active when it was called can vote." };
            case 64: return { code, message: "You've already voted in this stop vote, and a vote can't be changed." };
            case 65: return { code, message: 'This stop vote ran out of time. The organizer can call a new one.' };
            case 66: return { code, message: 'This stop vote has already passed, so voting is closed.' };
            case 67: return { code, message: 'No stop vote is open in this circle.' };
            case 68: return { code, message: 'The circle can’t be stopped yet. Wait for the members’ vote to pass or for the away period to run out.' };
            case 69: return { code, message: "The circle wallet doesn't hold enough to send every refund." };
            case 70: return { code, message: "The circle's member list changed. Refresh and try again." };
            case 71: return { code, message: 'Your delegate must be someone other than you.' };
            case 72: return { code, message: 'The delegate can’t be changed while a stop vote is open or after the circle has stopped.' };
            case 73: return { code, message: 'This account can’t stop the circle right now. When the away period runs out, the delegate goes first for 24 hours; then other members can.' };
            default: return { code, message: `Stop error ${code}: it didn't go through.` };
          }
        }

        if (moduleName === 'njangi_circle_config') {
          switch (code) {
            case 64: return { code, message: 'A stop vote is already open in this circle.' };
            case 65: return { code, message: "This circle's stop vote couldn't be found." };
            case 66: return { code, message: "The stop vote's deadline isn't valid." };
            case 67: return { code, message: "The circle can't move to that stage from where it is." };
            case 68: return { code, message: 'This circle needs a delegate before it starts and for as long as it runs.' };
            default:
              break;
          }
        }
        
        // Fallback for other known codes (adjust module/function if needed)
        switch (code) {
          case 1: return { code, message: 'Invalid contribution amount.' };
          case 2: return { code, message: 'Incorrect security deposit amount.' };
          case 100: return { code, message: 'Switching to stablecoin payout. SUI balance insufficient but stablecoins are available.' };
          // Add more generic mappings if needed
          default:
             return { code, message: `Error code ${code}: Operation failed. Please check details or contact support.` };
        }
      }
    } catch (parseError) {
       console.error("[parseMoveError] Error during code parsing:", parseError);
       // Fall through if parsing throws error
    }
  } else {
     console.log("[parseMoveError] MoveAbort pattern did not match."); 
  }

  // --- Fallback Logic --- (keep as is)
  if (error.includes('authentication') || error.includes('expired') ||
      error.includes('session') || error.includes('login')) {
    console.log("[parseMoveError] Matched authentication error."); 
    return { code: 401, message: 'Your session has expired. Please log in again to continue.' };
  }

  // Final fallback: never surface machine codes (UPGRADE_REQUIRED, raw
  // MoveAbort dumps) to the user — humanizeErrorMessage maps known codes
  // and collapses unknown ones to a generic message. The raw string is
  // already in the console via the call sites' console.error.
  const cleanedMessage = error.replace('zkLogin signature error: ', '').split(' in command')[0] || 'An unknown error occurred.';
  console.log("[parseMoveError] Using final fallback message:", cleanedMessage);
  return { code: 0, message: humanizeErrorMessage(cleanedMessage) };
};

// Define an error code mapping for rotation position errors
const rotationErrorCodes: Record<number, string> = {
  7: "Only the organizer can set rotation positions",
  8: "Member is not part of this circle",
  29: "Position is outside of maximum members range",
  30: "Position is already taken by another member"
};

// Define CircleCreatedEvent interface
interface CircleCreatedEvent {
  circle_id: string;
  admin: string;
  name: string;
  contribution_amount: string;
  currency_type?: string;                  // Currency code (e.g., "USD", "XAF", "NGN")
  contribution_amount_local?: string;      // Amount in local currency
  security_deposit_local?: string;         // Amount in local currency
  contribution_amount_usd: string;
  security_deposit_usd: string;
  max_members: string;
  cycle_length: string;
}

// Skeleton component for loading state
const ManageCircleSkeleton = () => (
  <div aria-busy="true" aria-label="Loading this circle">
    <div className="flex gap-2 pb-6">
      {Array.from({ length: 3 }).map((_, index) => (
        <Skeleton key={index} className="h-11 w-28 rounded-full" />
      ))}
    </div>
    <Skeleton className="h-7 w-32" />
    <div className="mt-4 divide-y divide-paper-line">
      {Array.from({ length: 3 }).map((_, index) => (
        <div key={index} className="flex items-center gap-3 py-3.5">
          <Skeleton className="h-10 w-10 rounded-full" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-4 w-28" />
          </div>
        </div>
      ))}
    </div>
    <div className="mt-8 border-t border-paper-line pt-8">
      <Skeleton className="h-7 w-24" />
      <Skeleton className="mt-4 h-14 w-full rounded-2xl" />
    </div>
    <div className="mt-8 border-t border-paper-line pt-8">
      <Skeleton className="h-7 w-36" />
      <Skeleton className="mt-4 h-40 w-full rounded-2xl" />
    </div>
  </div>
);

/**
 * Runs a client-signed transaction and shapes the outcome like the
 * `fetch` + `response.json()` pair these call sites were written against.
 *
 * These actions used to POST to /api/zkLogin and be signed with the
 * server-held ephemeral key. That key is gone, so they began returning 409
 * and the whole manage page stopped working. Preserving the response/result
 * shape keeps the surrounding error handling — including the 401 re-login
 * branch — untouched, so this migration cannot quietly change how failures
 * surface to the admin.
 *
 * It resolves only once the node this page reads from has indexed the
 * transaction. Every caller re-reads the circle next, and a read that beats
 * the indexer shows the state from before the action. After Activate Circle
 * that put "Inactive" back, so the first round never opened by itself; after
 * an approval or a removal the member list snapped back.
 */
async function runSignedTx(
  fn: () => Promise<{ digest: string }>,
): Promise<{
  response: { ok: boolean; status: number };
  // `status` and `details` appear on some server error bodies these sites
  // already destructure; kept so their handling still compiles and reads.
  result: { digest?: string; error?: string; status?: string; details?: string };
}> {
  try {
    const r = await fn();
    await waitForTxIndexed(getReadingSuiClient(), r.digest);
    return { response: { ok: true, status: 200 }, result: { digest: r.digest } };
  } catch (err) {
    const requireRelogin = err instanceof ZkLoginError && err.requireRelogin;
    return {
      response: { ok: false, status: requireRelogin ? 401 : 500 },
      result: {
        error: err instanceof Error ? err.message : 'Transaction failed',
      },
    };
  }
}

export default function ManageCircle() {
  const router = useRouter();
  const { id } = router.query;
  const { isAuthenticated, isLoading: authLoading, userAddress, account } = useAuth();
  // The circle's pinned coin and amounts (v11). A pinned circle's coin cannot
  // be switched, and its amounts are shown in that coin.
  const { terms: coinTerms, reload: reloadCoinTerms } = useCircleCoinTerms(
    typeof id === 'string' ? id : null,
    getCurrentNetwork() as NetworkType,
    () => getReadingSuiClient(),
  );
  const [loading, setLoading] = useState(true);
  const { t: tr } = useTranslation();
  const [circle, setCircle] = useState<Circle | null>(null);
  // The last circle read failed (as opposed to the chain saying there is no
  // such circle): the page offers a retry instead of "Circle not found".
  const [loadError, setLoadError] = useState(false);
  const [circlePackageId, setCirclePackageId] = useState<string | null>(null);
  const [recoveryStatus, setRecoveryStatus] = useState<RecoveryStatusSnapshot | null>(null);
  // Starts true. A null snapshot is indistinguishable from "auto-release is
  // disabled" once it reaches getRecoveryAutoReleaseUiState, so treating the
  // pre-fetch frame as loaded made the page announce a settled state it had
  // not read yet — and after the delegate-copy fix that would have been a
  // false all-clear on a safety control rather than a harmless over-warning.
  const [loadingRecoveryStatus, setLoadingRecoveryStatus] = useState(true);
  // Distinguishes "read failed" from "still loading"; the catch below used to
  // leave both looking identical to a successfully-loaded disabled circle.
  const [recoveryStatusError, setRecoveryStatusError] = useState(false);
  // Stopped or refunded (recovery_state 2 or 3, read with
  // circle-recovery-state.ts). Null until a read gives a state: an unread
  // state holds Start, it never reads as running.
  const [recoveryStopped, setRecoveryStopped] = useState<boolean | null>(null);
  // The organizer's close record, read once the circle is stopped, as the
  // circle page reads it: a planned close is said as one, never as an
  // emergency stop. Null while unread or when the circle carries none.
  const [completionRecord, setCompletionRecord] = useState<CircleCompletionRecord | null>(null);
  const [recoveryExecution, setRecoveryExecution] = useState<RecoveryExecutionStatus | null>(null);
  // Each member's deposit-only refund in that stop (contributions left out).
  const [recoveryDepositRefunds, setRecoveryDepositRefunds] = useState<RecoveryMemberDepositRefund[]>([]);
  const [loadingRecoveryExecution, setLoadingRecoveryExecution] = useState(false);
  const [isSubmittingRecoveryAction, setIsSubmittingRecoveryAction] = useState(false);
  const [isEditingRecoveryDelegate, setIsEditingRecoveryDelegate] = useState(false);
  // The safety cards fold into one line while nothing about them needs
  // anyone (safety-disclosure.ts); this opens them on request.
  const [safetyExpanded, setSafetyExpanded] = useState(false);
  const [recoveryDelegateDraft, setRecoveryDelegateDraft] = useState('');
  const [isUpdatingRecoveryDelegate, setIsUpdatingRecoveryDelegate] = useState(false);
  const [members, setMembers] = useState<Member[]>([]);
  const [pendingRequests, setPendingRequests] = useState<JoinRequest[]>([]);
  // Why the pending list didn't load (null when it did): a refused or failed
  // read is shown as such, never as "No pending requests".
  const [pendingRequestsError, setPendingRequestsError] = useState<string | null>(null);
  // The queue answered at least once (a list or a failure): before that,
  // "What's next" says it is checking, not that nobody is waiting.
  const [pendingRequestsChecked, setPendingRequestsChecked] = useState(false);
  const [suiPrice, setSuiPrice] = useState(1.25);
  const [copiedId, setCopiedId] = useState(false);
  const [isApproving, setIsApproving] = useState(false);
  const [isEditingRotation, setIsEditingRotation] = useState(false);
  // Mid-cycle migration: where a circle that was already running elsewhere
  // stands, and who has confirmed it. Null for an ordinary new circle.
  const [migrationLedger, setMigrationLedger] = useState<MigrationLedger | null>(null);
  const [isMigrationBusy, setIsMigrationBusy] = useState(false);
  const [confirmationModal, setConfirmationModal] = useState({
    isOpen: false,
    title: '',
    message: '' as string | React.ReactNode,
    onConfirm: () => {},
    confirmText: 'Confirm',
    cancelText: 'Cancel',
    confirmButtonVariant: 'primary' as 'primary' | 'danger' | 'warning',
  });
  const [allDepositsPaid, setAllDepositsPaid] = useState(false);
  // Round-open gate only. A resumed circle (resume_cycle) has every
  // deposit_paid flag cleared while the deposit balances stay held, so the
  // flag-based allDepositsPaid is false for the rest of the circle's life
  // even though open_cycle* never checks deposits. Activation keeps using
  // allDepositsPaid; see src/lib/deposit-status.ts.
  const [depositsHeldForRounds, setDepositsHeldForRounds] = useState(false);
  const [suiSecurityDepositBalance, setSuiSecurityDepositBalance] = useState<number | null>(null);
  const [suiContributionBalance, setSuiContributionBalance] = useState<number | null>(null);
  const [usdcSecurityDepositBalance, setUsdcSecurityDepositBalance] = useState<number | null>(null);
  const [usdcContributionBalance, setUsdcContributionBalance] = useState<number | null>(null);
  const [fetchingUsdcBalance, setFetchingUsdcBalance] = useState(false);
  const [fetchingSuiBalance, setFetchingSuiBalance] = useState(false);
  // Whether a round is still open, for the SUI/USDC mode switch: an open
  // round keeps running in its own coin, so the switch waits for it. Null
  // until checked; see src/lib/settlement-mode-lock.ts.
  const [settlementRound, setSettlementRound] = useState<RoundOpenRead | null>(null);
  // The last custody balance read failed: the card says so instead of
  // "No balances available".
  const [custodyBalancesUnreadable, setCustodyBalancesUnreadable] = useState(false);

  // The network's USDC: the only stablecoin a custody wallet settles in.
  // (CustodyWallet has no `stablecoin_config` field to name another one.)
  // Throws when USDC is not configured: both callers keep the balances they
  // showed, rather than reading a wallet without its USDC as holding none.
  const manageUsdcCoinType = (): string => {
    const usdc = supportedCoinBySymbol('USDC', getCurrentNetwork() as NetworkType);
    if (!usdc) throw new Error('USDC is not configured for this network');
    return usdc.coinType;
  };

  // Both the first load and the refresh buttons read the wallet with
  // readCustodyBalances and show it through here, so they cannot disagree.
  // USDC deposits are the wallet's v11 deposit records (deposits only, by
  // construction) plus, for USDC held the older way, the paid members'
  // recorded deposits capped at what is left. v11 circles keep no deposit in
  // the member records, so without the records every deposit read as a
  // contribution. The rest of the USDC is contributions from the retired rail.
  const applyCustodyBalances = (
    walletId: string,
    balances: CustodyBalances,
    outstandingDepositRaw: bigint,
    usdcCoinType: string,
  ) => {
    const suiDeposits = toDisplayAmount(balances.suiDeposits, 9);
    const suiContributions = toDisplayAmount(balances.suiMain, 9);
    // One split for this page and the contribute page (splitUsdcCustody).
    const usdcSplit = splitUsdcCustody(balances, outstandingDepositRaw);
    const usdcTotal = toDisplayAmount(usdcSplit.total, 6);
    const usdcDeposits = toDisplayAmount(usdcSplit.deposits, 6);
    const usdcContributions = toDisplayAmount(usdcSplit.contributions, 6);

    setCustodyBalancesUnreadable(false);
    setSuiSecurityDepositBalance(suiDeposits);
    setSuiContributionBalance(suiContributions);
    setUsdcSecurityDepositBalance(usdcDeposits);
    setUsdcContributionBalance(usdcContributions);
    setCircle(prev => prev ? {
      ...prev,
      custody: {
        walletId,
        stablecoinEnabled: false,
        stablecoinType: 'USDC',
        stablecoinCoinType: usdcCoinType,
        stablecoinBalance: usdcTotal,
        suiBalance: suiContributions + suiDeposits,
        securityDeposits: suiDeposits > 0 ? suiDeposits : usdcDeposits,
      },
    } : prev);
    debugLog('Custody wallet balances', {
      walletId: shortenAddress(walletId),
      suiContributions,
      suiDeposits,
      usdcTotal,
      usdcDeposits,
      usdcContributions,
    });
  };

  // State for local currency display of custody USDC balances in manage page
  const [manageCustodyUsdcTotalLocalDisplay, setManageCustodyUsdcTotalLocalDisplay] = useState<string | null>(null);
  const [manageCustodyUsdcSecurityDepositLocalDisplay, setManageCustodyUsdcSecurityDepositLocalDisplay] = useState<string | null>(null);
  const [manageCustodyUsdcContributionLocalDisplay, setManageCustodyUsdcContributionLocalDisplay] = useState<string | null>(null);

  // State for contribution tracking
  const [contributionStatus, setContributionStatus] = useState<{
    contributedMembers: Set<string>;
    activeMembersInRotation: string[];
    currentCycle: number;
    totalActiveInRotation: number;
    currentPosition?: number | null;
  }>({
    contributedMembers: new Set<string>(),
    activeMembersInRotation: [],
    currentCycle: 0,
    totalActiveInRotation: 0,
  });
  const [loadingContributions, setLoadingContributions] = useState(false);
  // The last contribution-status read failed: the progress card says so
  // instead of showing cycle 0 with no contributions.
  const [contributionStatusError, setContributionStatusError] = useState(false);

  // Phase 12 UX chain: when the admin successfully activates the circle,
  // we set this flag so the CycleEscrowPanel automatically opens the
  // first contribution round once it sees `isActive=true`. Cleared by
  // the panel's `onAutoOpenFired` callback after firing once.
  const [autoOpenFirstRound, setAutoOpenFirstRound] = useState(false);
  // The round panel's stage and recipient, as it read them off the escrow
  // (onRoundStageChange). A recipient whose collect window closed reads
  // "Payout expired" in the member list, not "Receiving payout".
  const [panelRound, setPanelRound] = useState<{ stage: EscrowStage; recipient: string | null } | null>(null);
  const [panelRoundNo, setPanelRoundNo] = useState<number | null>(null);
  // Who has paid into the round the panel shows; null until it has read one.
  const [panelRoundPaid, setPanelRoundPaid] = useState<string[] | null>(null);
  const payoutExpiredFor = useCallback(
    (address: string): boolean =>
      panelRound?.stage === 'claim-expired' &&
      !!panelRound.recipient &&
      panelRound.recipient.toLowerCase() === address.toLowerCase(),
    [panelRound],
  );
  // Display names for the round and migration panels: the names members
  // gave in their join requests (member-name-lookup.ts), as on the
  // contribute page. The creator files none; the round panel labels the
  // admin's address "The organizer". A missing or failed lookup leaves the
  // short address.
  const [memberNameMap, setMemberNameMap] = useState<Record<string, string>>({});
  const memberAddressKey = useMemo(
    () => members.map((member) => member.address).sort().join(','),
    [members],
  );
  useEffect(() => {
    if (typeof id !== 'string' || !memberAddressKey) return;
    let cancelled = false;
    lookupMemberNames(id, memberAddressKey.split(','))
      .then((names) => {
        if (!cancelled) setMemberNameMap(names);
      })
      .catch((err) => console.warn('[manage] Failed to resolve member names', err));
    return () => {
      cancelled = true;
    };
  }, [id, memberAddressKey]);

  // Add state variables for max members editing
  const [isEditingMaxMembers, setIsEditingMaxMembers] = useState(false);
  const [newMaxMembersValue, setNewMaxMembersValue] = useState<number | string>('');
  const [isSavingMaxMembers, setIsSavingMaxMembers] = useState(false);
  // Entitlement 402s (e.g. member cap above the free plan) render the
  // upsell modal instead of a raw error toast.
  const [upsell, setUpsell] = useState<UpgradeRequiredDetails | null>(null);

  // Add state for member count visual animation
  const [animateMembers, setAnimateMembers] = useState(false);
  const recommendedRanges = {
    small: { min: 3, max: 5, label: 'Small circle (3-5 members)', description: 'Faster payout cycles, easier to manage' },
    medium: { min: 6, max: 10, label: 'Medium circle (6-10 members)', description: 'Balanced payout frequency and total pool size' },
    large: { min: 11, max: 20, label: 'Large circle (11-20 members)', description: 'Larger pool, longer wait for payouts' }
  };

  const [selectedMobileMember, setSelectedMobileMember] = useState<Member | null>(null);
  const manageSectionRefs = useRef<Record<ManageSectionKey, HTMLElement | null>>({
    overview: null,
    recovery: null,
    members: null,
    approvals: null,
    invite: null,
    actions: null,
    tools: null,
    rounds: null,
    lap: null,
  });

  useEffect(() => {
    if (authLoading) {
      return;
    }

    if (!isAuthenticated) {
      router.replace('/');
      return;
    }
  }, [authLoading, isAuthenticated, router]);

  useEffect(() => {
    setLoading(true);
    if (id && userAddress) {
      fetchCircleDetails();
    }
    // `fetchCircleDetails` closes over id/userAddress already.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, userAddress]);

  useEffect(() => {
    const fetchPrice = async () => {
      try {
        const price = await priceService.getSUIPrice();
        if (price !== null) {
          setSuiPrice(price);
        }
      } catch (error) {
        console.error('Error fetching SUI price:', error);
      }
    };
    fetchPrice();
  }, []);

  useEffect(() => {
    if (id && userAddress) {
      fetchPendingRequests();
    }
    // `fetchPendingRequests` closes over id/userAddress already.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, userAddress]);

  // Initialize newMaxMembersValue when circle data is loaded
  useEffect(() => {
    if (circle) {
      setNewMaxMembersValue(circle.maxMembers);
    }
  }, [circle]);

  // Add request deduplication
  const [isFetching, setIsFetching] = useState(false);
  // Moves on when the page is left or shows another circle: a load still
  // waiting to try again then stops, and never reports a failure here.
  const circleLoadGeneration = useRef(0);
  useEffect(() => () => {
    circleLoadGeneration.current += 1;
  }, [id]);
  
  // `quiet` re-reads without the page's loading state, which swaps the
  // page for a skeleton and unmounts the CycleEscrowPanel (and its payout
  // celebration). Used after the panel's own transactions.
  const fetchCircleDetails = async ({ quiet = false }: { quiet?: boolean } = {}) => {
    if (!id || !userAddress || isFetching) return;
    
    debugLog('Fetching circle details', { circleId: id });
    setIsFetching(true);
    if (!quiet) setLoading(true);

    // This is the single refresh entry point (also called after every admin
    // write), so drop cached reads for this circle first — a refetch must
    // reflect the latest chain state. Same-mount dedup still works: the first
    // read below repopulates the cache for the rest of the burst.
    invalidateObject(id as string);
    invalidateSuiRead('events:');
    setLoadError(false);
    const generation = circleLoadGeneration.current;

    // One attempt at reading the circle and filling the page. Right after
    // sign-in the dashboard's reads can still hold the connection's rate
    // limit, and a refused read throws here; the attempt then runs again
    // (below) before the page says it couldn't load the circle. Reads that
    // answered come from the read cache.
    const readAndShowCircle = async (): Promise<void> => {
      // Read-only: off JSON-RPC (Sui gRPC, then GraphQL). Nothing here signs.
      const client = getReadingSuiClient();

      // The package that defines this circle's type (its events carry it),
      // read from the circle itself: a failed read throws to the load error.
      const determinedPackageId = await readCirclePackageId(id as string);
      if (determinedPackageId === null) {
        console.warn('Manage - the chain says this circle does not exist', { circleId: id });
        setCircle(null);
        return;
      }
      setCirclePackageId(determinedPackageId);
      debugLog('Using package ID', determinedPackageId);

      // Parallel fetch: Get circle object and dynamic fields simultaneously.
      // A read that fails throws (the page then offers a retry); only the
      // chain answering that the circle is gone is "Circle not found".
      const [objectRead, dynamicFieldsRead] = await Promise.allSettled([
        readObject(id as string, { showContent: true, showType: true }, { expectType: circleMoveTypes() }),
        listDynamicFields(id as string),
      ]);
      if (objectRead.status === 'rejected') throw objectRead.reason;
      const objectData = objectRead.value;
      if (isGoneObjectResponse(objectData)) {
        console.warn('Manage - the chain says this circle does not exist', { circleId: id });
        setCircle(null);
        return;
      }

      debugLog('Circle object loaded', { hasContent: !!objectData.data?.content });

      if (!objectData.data?.content || !('fields' in objectData.data.content)) {
        throw new Error('The circle was read without its fields');
      }

      const fields = objectData.data.content.fields as Record<string, SuiFieldValue>;

      if (fields.admin !== userAddress) {
          toast.error('Only the organizer can manage this circle');
          router.push(`/circle/${id}`);
          return;
        }

      if (dynamicFieldsRead.status === 'rejected') throw dynamicFieldsRead.reason;
      const dynamicFields = dynamicFieldsRead.value;

      debugLog('Dynamic fields loaded', { count: dynamicFields.length });

      let transactionInput: Record<string, unknown> | undefined;
      let creationTimestamp: number | null = fields.created_at ? Number(fields.created_at) : null;
      let circleCreationEventData: CircleCreatedEvent | undefined;

      // Every page of CircleCreated, or the load fails: a list that could not
      // be read is not "no creation event", and the circle's currency comes
      // from this event.
      const circleEvents = await readAllEvents({
        MoveEventType: `${determinedPackageId}::njangi_circles::CircleCreated`,
      });
      const createEvent = circleEvents.find(event =>
        (event.parsedJson as { circle_id?: string })?.circle_id === id
      );

      debugLog('Creation event found', !!createEvent);

      if (createEvent?.parsedJson) {
        circleCreationEventData = createEvent.parsedJson as CircleCreatedEvent;
        creationTimestamp = Number(createEvent.timestampMs);

        // Extract initial amounts from event data
        transactionInput = {
          contribution_amount: circleCreationEventData.contribution_amount,
          contribution_amount_usd: circleCreationEventData.contribution_amount_usd,
          security_deposit_usd: circleCreationEventData.security_deposit_usd,
        };

        // Try to get local currency amounts if available (new format)
        if (circleCreationEventData.contribution_amount_local) {
          transactionInput.contribution_amount_local = circleCreationEventData.contribution_amount_local;
        }
        if (circleCreationEventData.security_deposit_local) {
          transactionInput.security_deposit_local = circleCreationEventData.security_deposit_local;
        }

        debugLog('Creation event data extracted', {
          hasContribution: !!circleCreationEventData.contribution_amount,
          hasLocalCurrency: !!circleCreationEventData.contribution_amount_local,
          currencyType: circleCreationEventData.currency_type
        });
      }

      try {
        // The creation transaction's inputs, best effort: getTransactionBlock
        // is still JSON-RPC (not served off it), so this usually fails, and
        // then the event above and the CircleConfig below supply the values.
        if (createEvent?.id?.txDigest) {
          const txData = await client.getTransactionBlock({
            digest: createEvent.id.txDigest,
            options: { showInput: true }
          });
          
          debugLog('Transaction data fetched', !!txData);
          
          if (txData?.transaction?.data?.transaction?.kind === 'ProgrammableTransaction') {
            const tx = txData.transaction.data.transaction;
            const inputs = tx.inputs || [];

            // Ensure transactionInput is initialized
            if (!transactionInput) transactionInput = {};

            // Extract transaction inputs using utility function
            const extractedInputs = extractConfigFromTransactionInputs(inputs);
            Object.assign(transactionInput, extractedInputs);
            
            debugLog('Transaction inputs extracted', { inputCount: inputs.length });
          }
        }
      } catch (error) {
        debugLog('Error fetching transaction data', error);
      }
      
      // Process configuration values using utility function
      const configValues = processConfigValues(transactionInput, circleCreationEventData);
      debugLog('Config after transaction/event processing', configValues);
        
      let foundInDynamicField = false;
      try {
        const configFields = await getCircleConfigFieldsFromDynamicFields(
          client,
          dynamicFields,
        );

        if (configFields) {
          const resolvedConfigFields = configFields as Record<string, SuiFieldValue>;
          console.log('Manage - CircleConfig fields:', resolvedConfigFields);
          setRecoveryStatus(parseRecoveryStatus(resolvedConfigFields as Record<string, unknown>));
          // A read that succeeded ends an earlier failure, so Start is not
          // held until the next Retry or poll.
          setRecoveryStatusError(false);
          setRecoveryStopped(isRecoveryStopped(parseRecoveryStateValue(resolvedConfigFields)));
          setMigrationLedger(await getMigrationLedgerFromDynamicFields(client, dynamicFields));

          if (resolvedConfigFields.contribution_amount) {
            configValues.contributionAmount = Number(resolvedConfigFields.contribution_amount) / 1e9;
          }
          if (resolvedConfigFields.contribution_amount_usd) {
            configValues.contributionAmountUsd = Number(resolvedConfigFields.contribution_amount_usd) / 100;
          }
          if (resolvedConfigFields.security_deposit) {
            configValues.securityDeposit = Number(resolvedConfigFields.security_deposit) / 1e9;
          }
          if (resolvedConfigFields.security_deposit_usd) {
            configValues.securityDepositUsd = Number(resolvedConfigFields.security_deposit_usd) / 100;
          }
          if (resolvedConfigFields.cycle_length !== undefined) {
            configValues.cycleLength = Number(resolvedConfigFields.cycle_length);
          }
          if (resolvedConfigFields.cycle_day !== undefined) {
            configValues.cycleDay = Number(resolvedConfigFields.cycle_day);
          }
          if (resolvedConfigFields.max_members !== undefined) {
            configValues.maxMembers = Number(resolvedConfigFields.max_members);
          }
          if (resolvedConfigFields.auto_swap_enabled !== undefined) {
            const dynamicValue = Boolean(resolvedConfigFields.auto_swap_enabled);
            console.log(`[fetchCircleDetails] Found auto_swap_enabled (${dynamicValue}) in CircleConfig`);
            configValues.autoSwapEnabled = dynamicValue;
          }

          foundInDynamicField = true;
        } else {
          setRecoveryStatus(null);
          setRecoveryStatusError(false);
          setRecoveryStopped(null);
        }
      } catch (error) {
        // A failed read is not a circle without a config: the amounts, cycle
        // and member cap would show placeholders. The load fails instead and
        // the page offers a retry.
        logSuiReadError('Manage - Error fetching CircleConfig fields:', error);
        throw error;
      }
      debugLog('Config after dynamic fields', { foundInDynamicField, configValues });

      // 3. Use direct fields from the circle object as a final fallback (less reliable for config)
      // Keep fallbacks for other fields if needed
      if (configValues.contributionAmount === 0 && fields.contribution_amount) configValues.contributionAmount = Number(fields.contribution_amount) / 1e9;
      if (configValues.contributionAmountUsd === 0 && fields.contribution_amount_usd) configValues.contributionAmountUsd = Number(fields.contribution_amount_usd) / 100;
      if (configValues.securityDeposit === 0 && fields.security_deposit) configValues.securityDeposit = Number(fields.security_deposit) / 1e9;
      if (configValues.securityDepositUsd === 0 && fields.security_deposit_usd) configValues.securityDepositUsd = Number(fields.security_deposit_usd) / 100;
      // Cycle info is usually more reliable from event/tx/dynamic fields

      debugLog('Final config values', configValues);
      
      debugLog('Currency configuration', {
        currencyType: circleCreationEventData?.currency_type,
        hasLocalAmounts: !!(circleCreationEventData?.contribution_amount_local || circleCreationEventData?.security_deposit_local),
        finalCurrencyType: (typeof transactionInput?.currency_type === 'string' ? transactionInput.currency_type : undefined) || circleCreationEventData?.currency_type || 'USD'
      });
      
      // Check for circle activation status
      let isActive = false;
      if (typeof fields.is_active === 'boolean') {
        isActive = fields.is_active;
      } else if (typeof fields.is_active === 'string') {
        isActive = fields.is_active.toLowerCase() === 'true';
      } else {
        // Every page, or the load fails: an unread list is not "never activated".
        const activationEvents = await readAllEvents({
          MoveEventType: `${determinedPackageId}::njangi_circles::CircleActivated`,
        });
        isActive = activationEvents.some(event =>
          (event.parsedJson as { circle_id?: string })?.circle_id === id
        );
        debugLog('Circle activation status', isActive);
      }

      // Check for paused status - safely get the boolean value
      let isPaused = false;
      if (typeof fields.paused_after_cycle === 'boolean') {
        isPaused = fields.paused_after_cycle;
      } else if (fields.paused_after_cycle) {
        // Handle the case where it might be any other truthy value
        isPaused = true;
      }
      debugLog('Circle paused status', isPaused);

      // Fetch members and their addresses
      // Get member count from blockchain first (primary source)
      const blockchainMemberCount = Number(fields.current_members || 0);
      
      // Get members table ID for member discovery
      const membersTableId = fields.members && typeof fields.members === 'object' && fields.members !== null && 
        'fields' in fields.members && fields.members.fields && typeof fields.members.fields === 'object' &&
        fields.members.fields !== null && 'id' in fields.members.fields &&
        fields.members.fields.id && typeof fields.members.fields.id === 'object' &&
        fields.members.fields.id !== null && 'id' in fields.members.fields.id
        ? (fields.members.fields.id as { id: string }).id : undefined;
      
      // Get member addresses directly from blockchain members table (primary method)
      let memberAddresses = new Set<string>();
      let blockchainMemberList: string[] = [];
      const memberObjectIds = new Map<string, string>();
      
      if (membersTableId) {
        try {
          debugLog('Fetching all members from blockchain members table', membersTableId);
          // The whole table (every page). A refetch follows writes, so the
          // table's cached listing is dropped first.
          invalidateObject(membersTableId);
          const allMemberFields = await listDynamicFields(membersTableId);

          blockchainMemberList = allMemberFields
            .filter((field) => field.name?.type === 'address' && typeof field.name.value === 'string')
            .map((field) => {
              const memberAddress = field.name.value as string;
              if (field.objectId && memberAddress && memberAddress !== '0x0') {
                memberObjectIds.set(memberAddress, field.objectId);
              }
              return memberAddress;
            })
            .filter((addr) => addr && addr !== '0x0');
          
          memberAddresses = new Set(blockchainMemberList);
          debugLog('Members from blockchain table', { 
            count: blockchainMemberList.length, 
            addresses: blockchainMemberList.map(addr => `${addr.slice(0, 6)}...${addr.slice(-4)}`)
          });
        } catch (error) {
          // A list that could not be read is not an empty roster, and events
          // would only guess at it: the load fails and the page offers a retry.
          logSuiReadError('Error fetching members from blockchain table:', error);
          throw error;
        }
      }

      // Event history: join dates, and (with no members in the table) the
      // roster. Every page, or the load fails: an unread list is not "no such
      // event", which would read as a missing member. These scans are
      // package-wide (Sui GraphQL cannot filter events by circle), so the
      // deposit-fallback lists below are read only for a member whose own
      // record cannot say, and once per load.
      const memberEvents = {
        data: await readAllEvents({ MoveEventType: `${determinedPackageId}::njangi_circles::MemberJoined` }),
      };
      let fallbackEvents: Promise<DepositFallbackEvents> | null = null;
      const loadFallbackEvents = () => {
        fallbackEvents ??= Promise.all([
          readAllEvents({ MoveEventType: `${determinedPackageId}::njangi_members::MemberActivated` }),
          readAllEvents({ MoveEventType: `${determinedPackageId}::njangi_custody::CustodyDeposited` }),
          readAllEvents({ MoveEventType: `${determinedPackageId}::njangi_circles::SecurityDepositReturned` }),
        ]).then(([memberActivatedEvents, custodyEvents, securityReturnedEvents]) => ({
          memberActivatedEvents,
          custodyEvents,
          securityReturnedEvents,
        }));
        return fallbackEvents;
      };

      // Fallback: Build event-based member list if the members table has none
      let eventBasedMemberCount = 1; // Start with admin

      if (memberAddresses.size === 0) {
        debugLog('Falling back to event-based member discovery');
        if (typeof fields.admin === 'string') memberAddresses.add(fields.admin);

        const circleMemberEvents = memberEvents.data.filter((event: SuiEvent) =>
          (event.parsedJson as { circle_id?: string })?.circle_id === id
        );
        circleMemberEvents.forEach((event: SuiEvent) => {
          const memberAddr = (event.parsedJson as { member?: string })?.member;
          if (memberAddr) memberAddresses.add(memberAddr);
        });

        eventBasedMemberCount = memberAddresses.size;
        debugLog('Event-based member discovery', {
          count: eventBasedMemberCount,
          addresses: Array.from(memberAddresses).map(addr => `${addr.slice(0, 6)}...${addr.slice(-4)}`)
        });
      }
      
      // Use blockchain count as primary, event-based as fallback
      const actualMemberCount = blockchainMemberCount > 0 ? blockchainMemberCount : eventBasedMemberCount;
      
      debugLog('Member count decision for circle management', {
        blockchainMemberCount,
        eventBasedMemberCount, 
        actualMemberCount,
        source: blockchainMemberCount > 0 ? 'blockchain' : 'events'
      });
      
      // --- Fetch Members and Deposit Status (Updated Logic) ---
      const membersList: Member[] = [];
      
      debugLog('Building member list from addresses', {
        addressCount: memberAddresses.size,
        source: blockchainMemberList.length > 0 ? 'blockchain' : 'events'
      });
      
      const depositStatusPromises = Array.from(memberAddresses).map(async (address) => {
        let joinTimestamp = creationTimestamp ?? Date.now(); // Default join time
        
        try {
          // Use utility function to check deposit status
          const { hasPaid, position, depositBalanceRaw, lastContributionRaw, memberObjectId } = await checkMemberDepositStatus(
            id as string,
            membersTableId,
            address,
            loadFallbackEvents,
          );

          // Find join date from MemberJoined event if possible
          const joinEvent = memberEvents.data.find((e: SuiEvent) => 
              (e.parsedJson as { member?: string })?.member === address && 
              (e.parsedJson as { circle_id?: string })?.circle_id === id
          );
          if (joinEvent?.timestampMs) {
             joinTimestamp = Number(joinEvent.timestampMs);
          }
          
          // If position wasn't found in struct, try from event (less reliable)
          const finalPosition = position ?? (
            memberEvents.data.find((e: SuiEvent) => 
              (e.parsedJson as { member?: string })?.member === address && 
              (e.parsedJson as { circle_id?: string })?.circle_id === id
            )?.parsedJson as { position?: number }
          )?.position;

          membersList.push({
            address, 
            memberObjectId: memberObjectIds.get(address) ?? memberObjectId ?? undefined,
            depositPaid: hasPaid,
            depositBalanceRaw,
            lastContributionRaw,
            status: 'active', 
            joinDate: joinTimestamp,
            position: finalPosition
          });
        } catch (error) {
          // A member record that could not be read is not an unpaid deposit
          // or a zero balance: the load fails and the page offers a retry.
          logSuiReadError(`Manage - Error fetching deposit status for ${address}:`, error);
          throw error;
        }
      });
      await Promise.all(depositStatusPromises);
      // --- End of Member Fetch --- 

      // Fetch rotation order from fields
      const rotationOrder: string[] = [];
      if (fields.rotation_order && Array.isArray(fields.rotation_order)) {
        (fields.rotation_order as string[]).forEach((addr: string) => {
          if (addr !== '0x0') rotationOrder.push(addr);
        });
      }

      // Set positions based on rotation order if available
      if (rotationOrder.length > 0) {
        membersList.forEach(member => { member.position = undefined; }); // Reset first
        rotationOrder.forEach((address, index) => {
          const memberIndex = membersList.findIndex(m => m.address === address);
          if (memberIndex > -1) membersList[memberIndex].position = index;
        });
      }
          
      // Sort members by position
      const sortedMembers = [...membersList].sort((a, b) => {
        if (a.position === undefined && b.position === undefined) return 0;
        if (a.position === undefined) return 1;
        if (b.position === undefined) return -1;
        return a.position - b.position;
      });
      const outstandingSecurityDepositRaw = sortedMembers.reduce((total, member) => {
        if (!member.depositPaid) return total;
        return total + (member.depositBalanceRaw || 0n);
      }, 0n);
      setMembers(sortedMembers);
          
      // Correctly calculate allDepositsPaid based on the fetched flag
      const allPaid = sortedMembers.length > 0 && sortedMembers.every(m => m.depositPaid);
      setAllDepositsPaid(allPaid);
      console.log('Manage - All deposits paid status (based on depositPaid flag): ', allPaid);
      // Held-or-flagged variant for the round-open gate (resumed circles keep
      // their balances in custody with the flag cleared).
      const heldForRounds = allDepositsHeldForRounds(sortedMembers);
      setDepositsHeldForRounds(heldForRounds);
      if (heldForRounds !== allPaid) {
        console.log('Manage - Deposits held in custody for round opening (deposit_paid flags cleared by resume_cycle): ', heldForRounds);
      }
          
      // Set final circle state
      const finalAutoSwapValue = configValues.autoSwapEnabled;
      console.log(`[fetchCircleDetails] Setting circle state with autoSwapEnabled: ${finalAutoSwapValue}`);
      setCircle({
        id: id as string,
        name: typeof fields.name === 'string' ? fields.name : '',
        admin: typeof fields.admin === 'string' ? fields.admin : '',
        contributionAmount: configValues.contributionAmount,
        contributionAmountUsd: configValues.contributionAmountUsd,
        currencyType: (typeof transactionInput?.currency_type === 'string' ? transactionInput.currency_type : undefined) || circleCreationEventData?.currency_type || 'USD', // Get currency type from transaction input or creation event
        securityDeposit: configValues.securityDeposit,
        securityDepositUsd: configValues.securityDepositUsd,
        cycleLength: configValues.cycleLength,
        cycleDay: configValues.cycleDay,
        maxMembers: configValues.maxMembers,
        currentMembers: actualMemberCount, // Use calculated count
        currentCycle: Number(fields.current_cycle || 0), // Add current cycle
        isActive: isActive,
        autoSwapEnabled: finalAutoSwapValue,
        paused: isPaused, // Set the paused state
        custody: undefined // Reset custody, will be set later if found
      });

      // Fetch custody wallet info in parallel with other operations
        try {
          // Three-tier discovery (dynamic field -> events -> own tx history).
          // The event-only lookup this replaces broke the moment the
          // wallet-created event aged out of RPC retention — with a PASSED
          // emergency stop waiting on exactly this id to execute.
          const custodyResolution = await resolveCustodyWalletId({
            client,
            circleId: id as string,
            packageId: determinedPackageId,
            userAddress,
            queryEvents: (params) => queryEventsCached(params),
          });
          const walletId = custodyResolution?.walletId;

          // Store the id the moment it resolves, BEFORE reading balances.
          //
          // These were coupled: custody was only set inside the balance-parse
          // branch below, so a rate-limited wallet read threw away an id we had
          // already resolved. Everything gated on custody.walletId then failed —
          // most visibly member removal, which needs the id and nothing else,
          // and which reported no error because the id it was handed was ''.
          //
          // Balances are presentation; the id is capability. Losing the former
          // must not cost the latter.
          if (walletId) {
            setCircle(prev => prev ? {
              ...prev,
              custody: {
                stablecoinEnabled: false,
                stablecoinType: '',
                stablecoinBalance: 0,
                suiBalance: 0,
                ...(prev.custody ?? {}),
                walletId,
              },
            } : prev);
          }

          if (walletId) {
            // The same reader as the refresh buttons. This path read the main
            // balance only in its nested form, so it showed 0 whenever the RPC
            // returned the plain string, and it counted SUI deposits only as
            // legacy Coin<SUI> objects. A failed read keeps what was shown.
            const usdcCoinType = manageUsdcCoinType();
            const balances = await readCustodyBalances(client, walletId, usdcCoinType);
            applyCustodyBalances(walletId, balances, outstandingSecurityDepositRaw, usdcCoinType);
          }
        } catch (error) {
          setCustodyBalancesUnreadable(true);
          logSuiReadError('Error fetching custody wallet info:', error);
        }

    };

    try {
      // A read no source answered, rate limited or failed in transit is
      // tried again after 1 s, 3 s and 6 s (circle-read-retry.ts), with the
      // page on its loading state.
      await withCircleReadRetries(readAndShowCircle, {
        keepTrying: () => generation === circleLoadGeneration.current,
      });
    } catch (error) {
      // The page moved on: this load's failure is not this page's.
      if (generation !== circleLoadGeneration.current) return;
      // A failed read is not a gone circle: the page says so and offers a
      // retry instead of "Circle not found" (a circle already shown stays).
      setLoadError(true);
      // Transient cooldowns log quietly and skip the toast (self-heals on
      // refresh); only genuine failures surface to the user.
      if (!logSuiReadError('Manage - Error fetching circle details:', error)) {
        toast.error('Could not load circle information');
      }
    } finally {
      if (!quiet) setLoading(false);
      setIsFetching(false);
    }
  };

  const fetchPendingRequests = useCallback(async () => {
    if (!id) return;
    
    try {
      // setLoading(true); // Removed
      debugLog('Fetching pending join requests', { circleId: id });
      
      // The dashboard's join-request prompt reads the queue with this same
      // reader (pending-join-requests.ts): only a 2xx carrying a request
      // list is an answer, and a failed read is never an empty queue.
      const { readPendingJoinRequests } = await import('@/lib/pending-join-requests');
      const reading = await readPendingJoinRequests(String(id));

      setPendingRequestsChecked(true);
      if (!reading.ok) {
        debugLog('Pending requests unreadable', { failure: reading.failure, status: reading.status });
        setPendingRequests([]);
        setPendingRequestsError(
          reading.status === null
            ? JOIN_REQUESTS_LOAD_FAILED
            : joinRequestAccessMessage(reading.status),
        );
        return;
      }

      console.log(`[ManagePage] Received ${reading.requests.length} pending requests`);
      setPendingRequests(reading.requests as Parameters<typeof setPendingRequests>[0]);
      setPendingRequestsError(null);
    } catch (error) {
      console.error('[ManagePage] Failed to fetch pending requests:', error);
      setPendingRequestsChecked(true);
      setPendingRequests([]);
      setPendingRequestsError(JOIN_REQUESTS_LOAD_FAILED);
    }
    // finally { // Removed
    //   setLoading(false);
    // }
  }, [id]);

  // Approving writes each request's status through an admin-only route.
  // Check that access BEFORE the on-chain approval, so a lapsed sign-in
  // can't leave a member approved on chain while their request stays
  // pending here.
  const confirmJoinRequestAccess = async (toastId: string): Promise<boolean> => {
    const failed = "Couldn't confirm you can approve requests. Refresh and try again.";
    try {
      const response = await fetch(`/api/join-requests/pending/${id}`);
      if (response.ok) {
        return true;
      }
      toast.error(joinRequestAccessMessage(response.status, failed), { id: toastId });
    } catch {
      toast.error(failed, { id: toastId });
    }
    return false;
  };

  // Call the admin_approve_member function on the blockchain
  const callAdminApproveMember = async (circleId: string, memberAddress: string): Promise<boolean> => {
    try {
      setIsApproving(true);
      
      // Show a toast notification that we're working on a blockchain transaction
      toast.loading('Preparing blockchain transaction...', { id: 'blockchain-tx' });
      
      if (!account) {
        toast.error('Not logged in. Please login first', { id: 'blockchain-tx' });
        return false;
      }
      
      // Call the API directly like in create-circle.tsx
      const { response: response, result: result } = await runSignedTx(() =>
        new ZkLoginClient().adminApproveMember(account, circleId, memberAddress));
      
      if (!response.ok) {
        if (response.status === 401) {
          toast.error('Authentication failed. Please login again.', { id: 'blockchain-tx' });
          return false;
        }
        
        // Parse the error for a more specific message
        const errorDetail = parseMoveError(result.error || '');
        
        // Display specific error messages from the server
        toast.error(
          <div>
            <p className="font-bold">{errorDetail.message}</p>
            {errorDetail.code === 27 && (
              <p className="text-sm mt-1">The circle has reached its maximum number of members.</p>
            )}
            {errorDetail.code === 401 && (
              <button 
                onClick={() => window.location.href = '/'} 
                className="mt-2 bg-blue-500 hover:bg-blue-600 text-white px-2 py-1 rounded text-sm"
              >
                Re-authenticate
              </button>
            )}
          </div>,
          { id: 'blockchain-tx', duration: 6000 }
        );
        throw new Error(errorDetail.message);
      }
      
      // Update toast on success
      toast.success('Successfully approved member on blockchain', { id: 'blockchain-tx' });
      console.log(`Successfully approved member. Transaction digest: ${result.digest}`);
      
      return true;
    } catch (error: unknown) {
      console.error('Error approving member on blockchain:', error);
      
      // Make sure we don't show duplicate error toasts
      if (error instanceof Error && !error.message.includes('failed') && !error.message.includes('Failed')) {
        toast.error(error instanceof Error ? error.message : 'Failed to approve member on blockchain', { id: 'blockchain-tx' });
      }
      
      return false;
    } finally {
      setIsApproving(false);
    }
  };

  // Function to call admin_approve_members for bulk approval
  const callAdminApproveMembers = async (circleId: string, memberAddresses: string[]): Promise<boolean> => {
    try {
      setIsApproving(true);
      
      // Show a toast notification that we're working on a blockchain transaction
      toast.loading('Approving multiple members...', { id: 'blockchain-tx-bulk' });
      
      if (!account) {
        toast.error('Not logged in. Please login first', { id: 'blockchain-tx-bulk' });
        return false;
      }
      
      // Call the API endpoint for bulk approval
      const { response: response, result: result } = await runSignedTx(() =>
        new ZkLoginClient().adminApproveMembers(account, circleId, memberAddresses));
      
      if (!response.ok) {
        if (response.status === 401) {
          toast.error('Authentication failed. Please login again.', { id: 'blockchain-tx-bulk' });
          return false;
        }
        
        // Parse the error for a more specific message
        const errorDetail = parseMoveError(result.error || '');
        
        // Display specific error messages from the server
        toast.error(
          <div>
            <p className="font-bold">{errorDetail.message}</p>
            {errorDetail.code === 27 && (
              <p className="text-sm mt-1">The circle has reached its maximum number of members.</p>
            )}
            {errorDetail.code === 401 && (
              <button 
                onClick={() => window.location.href = '/'} 
                className="mt-2 bg-blue-500 hover:bg-blue-600 text-white px-2 py-1 rounded text-sm"
              >
                Re-authenticate
              </button>
            )}
          </div>,
          { id: 'blockchain-tx-bulk', duration: 6000 }
        );
        throw new Error(errorDetail.message);
      }
      
      // Update toast on success
      toast.success(`Successfully approved ${memberAddresses.length} members on blockchain`, { id: 'blockchain-tx-bulk' });
      console.log(`Successfully approved ${memberAddresses.length} members. Transaction digest: ${result.digest}`);
      
      return true;
    } catch (error: unknown) {
      console.error('Error approving multiple members on blockchain:', error);
      
      // Make sure we don't show duplicate error toasts
      if (error instanceof Error && !error.message.includes('failed') && !error.message.includes('Failed')) {
        toast.error(error instanceof Error ? error.message : 'Failed to approve multiple members on blockchain', { id: 'blockchain-tx-bulk' });
      }
      
      return false;
    } finally {
      setIsApproving(false);
    }
  };

  // Function to call admin_remove_member
  const callAdminRemoveMember = async (circleId: string, memberAddress: string): Promise<void> => {
    setIsApproving(true);
    
    try {
      if (!account) {
        throw new Error('Authentication required');
      }

      // Fail with something the admin can act on. Passing `?? ''` sent an
      // empty id into the transaction builder, which threw its own internal
      // message about an unresolved object — so a wallet that had not loaded
      // read as a mysterious failure rather than "wait for the wallet".
      const walletId = circle?.custody?.walletId;
      if (!isResolvedSuiObjectId(walletId)) {
        throw new Error(
          "This circle's wallet has not loaded yet, so the deposit cannot be returned. Refresh the circle details and try again.",
        );
      }

      const { response: response, result: result } = await runSignedTx(() =>
        new ZkLoginClient().adminRemoveMember(account, circleId, memberAddress, walletId));

      if (!response.ok) {
        throw new Error(result.error || 'Failed to remove member');
      }

      if (result.status === 'failure') {
        console.error('Transaction failed:', result);
        throw new Error(result.error || result.details || 'Transaction failed on blockchain');
      }

      console.log('Member removed successfully:', result);
      await fetchCircleDetails();
    } finally {
      setIsApproving(false);
    }
  };

  // Handler for removing a member with confirmation
  const handleRemoveMember = async (memberAddress: string) => {
    if (!circle || !id) return;
    const member = members.find((entry) => entry.address === memberAddress);
    const hasDeposit = Boolean(member?.depositPaid);
    const actionTitle = hasDeposit ? 'Return Deposit & Remove Member' : 'Remove Member';
    const confirmText = hasDeposit ? 'Return Deposit & Remove' : 'Remove Member';
    const progressMessage = hasDeposit
      ? `Returning deposit and removing ${shortenAddress(memberAddress)}...`
      : `Removing ${shortenAddress(memberAddress)}...`;
    const successMessage = hasDeposit
      ? `Returned deposit and removed ${shortenAddress(memberAddress)}`
      : `Member ${shortenAddress(memberAddress)} removed successfully`;

    // Show confirmation modal
    setConfirmationModal({
      isOpen: true,
      title: actionTitle,
      message: (
        <div className="space-y-3">
          <p>
            {hasDeposit ? (
              <>
                Are you sure you want to return the security deposit for <strong>{shortenAddress(memberAddress)}</strong> and remove them from this circle?
              </>
            ) : (
              <>
                Are you sure you want to remove <strong>{shortenAddress(memberAddress)}</strong> from this circle?
              </>
            )}
          </p>
          <p className="text-sm text-gray-600">
            {hasDeposit
              ? 'This action can only be performed when the circle is inactive. Any paid security deposit will be returned before the member is removed.'
              : 'This action can only be performed when the circle is inactive.'}
          </p>
          <p className="text-sm text-red-600 font-medium">
            This action cannot be undone.
          </p>
        </div>
      ),
      onConfirm: async () => {
        const toastId = 'remove-member';
        toast.loading(progressMessage, { id: toastId });

        try {
          await callAdminRemoveMember(id as string, memberAddress);
          toast.success(successMessage, { id: toastId });
        } catch (error) {
          console.error('Error removing member on blockchain:', error);
          toast.error(
            error instanceof Error ? error.message : `Failed to remove member ${shortenAddress(memberAddress)}`,
            { id: toastId }
          );
        }
      },
      confirmText,
      cancelText: 'Cancel',
      confirmButtonVariant: 'danger',
    });
  };

  const getMemberManagementAction = (member: Member) => {
    if (!circle || userAddress !== circle.admin) {
      return null;
    }

    const isAdminMember = member.address === circle.admin;

    if (isAdminMember) {
      return null;
    }

    const canRemoveMember = !circle.isActive;

    return {
      buttonText: 'Manage',
      helperText: canRemoveMember
        ? member.depositPaid
          ? 'Return deposit and remove'
          : 'Remove member'
        : 'Available when inactive',
      isDisabled: !canRemoveMember,
      onClick: () => handleRemoveMember(member.address),
    };
  };

  const getMemberContributionState = useCallback((member: Member): {
    label: string;
    tone: 'stone' | 'amber' | 'emerald' | 'sky';
    detail: string;
    isRecipient: boolean;
  } => {
    // The deposit has its own badge beside this one; this one never repeats
    // it ("Deposit pending" showed twice on every card).
    if (recoveryStopped === true) {
      return {
        label: completionRecord ? 'Circle closed' : 'Circle stopped',
        tone: 'stone',
        detail: 'No more rounds or payments in this circle.',
        isRecipient: false,
      };
    }
    // Start sets the circle's cycle to 1 (it is 0 until then), and only a
    // stop makes a circle not active again. A read that failed or is still
    // running is never "Not started".
    if (circleNotStarted(circle)) {
      return {
        label: 'Not started',
        tone: 'stone',
        detail: member.depositPaid ? 'Payments are tracked once the circle starts.' : 'Member must settle the deposit first.',
        isRecipient: false,
      };
    }
    // Not active after it ran: stopped, but its stop state is not read (yet).
    // Or running, with this round's payments not read (yet).
    const statusUnread = !circle || !circle.isActive;
    if (statusUnread || contributionStatus.currentCycle <= 0) {
      // The payments read runs after the circle loads: until it fails, it is
      // still to come.
      const checking = statusUnread
        ? !circle || (loadingRecoveryStatus && !recoveryStatusError)
        : !contributionStatusError;
      return { ...unreadMemberStatus(checking), tone: 'stone', isRecipient: false };
    }

    const currentRecipient = contributionStatus.currentPosition !== null && contributionStatus.currentPosition !== undefined
      ? contributionStatus.activeMembersInRotation[contributionStatus.currentPosition] || null
      : null;

    if (currentRecipient === member.address) {
      if (payoutExpiredFor(member.address)) {
        return {
          label: 'Payout expired',
          tone: 'amber',
          detail: 'The window to collect this payout closed before it was collected.',
          isRecipient: true,
        };
      }
      return {
        label: `Receiving payout`,
        tone: 'sky',
        detail: `Recipient this round, in lap ${contributionStatus.currentCycle}.`,
        isRecipient: true,
      };
    }

    if (contributionStatus.contributedMembers.has(member.address)) {
      return {
        label: 'Contributed',
        tone: 'emerald',
        detail: `Contribution recorded in lap ${contributionStatus.currentCycle}.`,
        isRecipient: false,
      };
    }

    if (contributionStatus.activeMembersInRotation.includes(member.address)) {
      return {
        label: 'Pending contribution',
        tone: 'amber',
        detail: `Still expected to contribute in lap ${contributionStatus.currentCycle}.`,
        isRecipient: false,
      };
    }

    return {
      label: member.depositPaid ? 'Out of rotation' : 'Not in rotation',
      tone: member.depositPaid ? 'stone' : 'amber',
      detail: member.depositPaid ? 'Not participating in the active rotation yet.' : 'Member must settle the deposit first.',
      isRecipient: false,
    };
  }, [
    circle,
    contributionStatus,
    recoveryStopped,
    completionRecord,
    loadingRecoveryStatus,
    recoveryStatusError,
    contributionStatusError,
    payoutExpiredFor,
  ]);

  // The circle's pinned coin is SUI (true) or not (false); null when unread.
  const refundCoinIsSui = coinTerms.status === 'pinned' ? isSuiCoinType(coinTerms.coinType) : null;

  // Members the stop's refund events show their security deposit going back
  // to. Deposit amounts only: a refund of contributions alone is not a
  // returned deposit.
  const refundedMemberAddresses = useMemo(
    () => membersWithDepositReturned(recoveryDepositRefunds),
    [recoveryDepositRefunds],
  );

  const handleJoinRequest = async (request: JoinRequest, approve: boolean) => {
    try {
      console.log(`[ManagePage] ${approve ? 'Approving' : 'Rejecting'} join request for user ${request.user_address} in circle ${request.circle_id}`);
      
      // If approving, check if we would exceed max members
      if (approve && circle) {
        const currentActiveMembers = members.filter(m => m.status === 'active').length;
        const wouldExceedLimit = currentActiveMembers >= circle.maxMembers;
        
        if (wouldExceedLimit) {
          // Show modal asking admin if they want to increase max members first
          setConfirmationModal({
            isOpen: true,
            title: 'Maximum Members Limit Reached',
            message: (
              <div className="space-y-3">
                <p>
                  Approving <strong>{shortenAddress(request.user_address)}</strong> would exceed 
                  the current maximum member limit of <strong>{circle.maxMembers}</strong>.
                </p>
                <p className="text-sm text-gray-600">
                  Current active members: <strong>{currentActiveMembers}</strong>
                </p>
                <p className="text-sm text-blue-600">
                  Would you like to increase the maximum members to <strong>{currentActiveMembers + 1}</strong> 
                  and then approve this member?
                </p>
              </div>
            ),
            onConfirm: async () => {
              // First increase max members, then approve
              await increaseMaxMembersAndApprove([request], currentActiveMembers + 1);
            },
            confirmText: `Increase Limit & Approve`,
            cancelText: 'Cancel',
            confirmButtonVariant: 'primary',
          });
          return;
        }
      }
      
      // If rejecting, first try to approve on blockchain
      if (approve) {
        const blockchainToastId = 'blockchain-approve-member';
        if (!(await confirmJoinRequestAccess(blockchainToastId))) {
          return;
        }
        toast.loading(`Approving ${shortenAddress(request.user_address)} on blockchain...`, { id: blockchainToastId });
        
        const blockchainSuccess = await callAdminApproveMember(
          request.circle_id,
          request.user_address
        );
        
        if (!blockchainSuccess) {
          console.error(`[ManagePage] Failed to approve member ${request.user_address} on blockchain`);
          toast.error('Failed to approve member on blockchain. Please try again.', { id: blockchainToastId, duration: 5000 });
          return;
        }
        toast.success(`Member approved on blockchain!`, { id: blockchainToastId });
      }
      
      // Update request status using the API
      console.log(`[ManagePage] Updating join request status in database to ${approve ? 'approved' : 'rejected'}`);
      const databaseToastId = 'database-update-request';
      toast.loading(`Updating request status...`, { id: databaseToastId });
      
      const response = await fetch(`/api/join-requests/${request.circle_id}/update`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userAddress: request.user_address,
          status: approve ? 'approved' : 'rejected'
        })
      });
      
      const result = await response.json();
      
      if (!response.ok || !result.success) {
        console.error(`[ManagePage] Failed to update request status in database:`, result);
        toast.error(
          joinRequestAccessMessage(response.status, 'Failed to update request in database. Please try again.'),
          { id: databaseToastId, duration: 5000 },
        );
        return;
      }
      
      toast.success(`Request ${approve ? 'approved' : 'rejected'} successfully!`, { id: databaseToastId });
      
      // Update UI to remove the request
      console.log(`[ManagePage] Updating UI to remove the request`);
      setPendingRequests(prev => 
        prev.filter(req => 
          !(req.circle_id === request.circle_id && 
            req.user_address === request.user_address)
        )
      );
      
      // If approved, add to members list
      if (approve) {
        // Use current timestamp from blockchain transaction for join date
        const currentTimestamp = Date.now(); // Get the current time as a fallback
        
        setMembers(prev => [
          ...prev,
          {
            address: request.user_address,
            joinDate: currentTimestamp, // We would ideally get this from the blockchain event
            status: 'active'
          }
        ]);
        
        // Also update current members count
        if (circle) {
          setCircle({
            ...circle,
            currentMembers: circle.currentMembers + 1
          });
        }
        
        toast.success(`Approved ${shortenAddress(request.user_address)} to join the circle`);

        // The member was added on-chain (members table mutated + receipt
        // minted), so the optimistic local-state update above isn't enough:
        // drop cached circle reads so the contribution panel / dashboard
        // reflect the new member instead of a 5s-stale snapshot.
        invalidateObject(request.circle_id);
      } else {
        toast.success(`Rejected join request from ${shortenAddress(request.user_address)}`);
      }

      // Refresh the pending requests
      fetchPendingRequests();
      // Re-read authoritative circle state after an approval (matches the
      // invalidate-then-refetch pattern used by the other admin writes).
      if (approve) {
        fetchCircleDetails();
      }

    } catch (error: unknown) {
      console.error('Error handling join request:', error);
      toast.error('Failed to process join request');
    }
  };

  // New function to handle increasing max members and then approving requests
  const increaseMaxMembersAndApprove = async (requests: JoinRequest[], newMaxMembers: number) => {
    if (!circle || !account) return;
    
    const toastId = 'increase-and-approve';
    if (!(await confirmJoinRequestAccess(toastId))) {
      return;
    }
    
    try {
      toast.loading('Increasing maximum members...', { id: toastId });
      
      // First, increase the max members
      const { response: maxMembersResponse, result: maxMembersResult } = await runSignedTx(() =>
        new ZkLoginClient().adminSetMaxMembers(account, circle.id, newMaxMembers));
      
      if (!maxMembersResponse.ok) {
        console.error('Failed to update max members:', maxMembersResult);
        const upgrade = parseUpgradeRequired(maxMembersResult);
        if (upgrade) {
          toast.dismiss(toastId);
          setUpsell(upgrade);
          return;
        }
        const errorDetail = parseMoveError(maxMembersResult.error || '');
        toast.error(`Failed to increase max members: ${errorDetail.message}`, { id: toastId });
        return;
      }
      
      // Update local state
      setCircle(prevCircle => prevCircle ? { ...prevCircle, maxMembers: newMaxMembers } : null);
      
      toast.loading('Approving members...', { id: toastId });
      
      // Now approve the members
      if (requests.length === 1) {
        // Single approval
        const request = requests[0];
        const blockchainSuccess = await callAdminApproveMember(
          request.circle_id,
          request.user_address
        );
        
        if (!blockchainSuccess) {
          toast.error('Failed to approve member on blockchain', { id: toastId });
          return;
        }
        
        // Update database
        const response = await fetch(`/api/join-requests/${request.circle_id}/update`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userAddress: request.user_address,
            status: 'approved'
          })
        });
        
        const result = await response.json();
        
        if (!response.ok || !result.success) {
          toast.error(
            joinRequestAccessMessage(response.status, 'Failed to update request in database'),
            { id: toastId },
          );
          return;
        }
        
        // Update UI
        setPendingRequests(prev => 
          prev.filter(req => 
            !(req.circle_id === request.circle_id && 
              req.user_address === request.user_address)
          )
        );
        
        setMembers(prev => [
          ...prev,
          {
            address: request.user_address,
            joinDate: Date.now(),
            status: 'active'
          }
        ]);
        
        setCircle(prevCircle => prevCircle ? { 
          ...prevCircle, 
          currentMembers: prevCircle.currentMembers + 1 
        } : null);
        
        toast.success(`Maximum members increased to ${newMaxMembers} and member approved!`, { id: toastId });
        
      } else {
        // Bulk approval
        const memberAddresses = requests.map(req => req.user_address);
        
        const blockchainSuccess = await callAdminApproveMembers(
          requests[0].circle_id,
          memberAddresses
        );
        
        if (!blockchainSuccess) {
          toast.error('Failed to approve members on blockchain', { id: toastId });
          return;
        }
        
        // Update database for all requests
        let allDbUpdatesSuccessful = true;
        for (const request of requests) {
          try {
            const response = await fetch(`/api/join-requests/${request.circle_id}/update`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                userAddress: request.user_address,
                status: 'approved'
              })
            });
            
            const result = await response.json();
            
            if (!response.ok || !result.success) {
              allDbUpdatesSuccessful = false;
            }
          } catch {
            allDbUpdatesSuccessful = false;
          }
        }
        
        if (allDbUpdatesSuccessful) {
          // Update UI
          const currentTimestamp = Date.now();
          const newMembers = requests.map(req => ({
            address: req.user_address,
            joinDate: currentTimestamp,
            status: 'active' as const
          }));
          
          setMembers(prev => [...prev, ...newMembers]);
          
          setCircle(prevCircle => prevCircle ? { 
            ...prevCircle, 
            currentMembers: prevCircle.currentMembers + requests.length 
          } : null);
          
          // Remove approved requests from pending list
          const approvedAddresses = new Set(requests.map(req => req.user_address));
          setPendingRequests(prev => 
            prev.filter(req => !approvedAddresses.has(req.user_address))
          );
          
          toast.success(`Maximum members increased to ${newMaxMembers} and ${requests.length} members approved!`, { id: toastId });
        } else {
          toast.error('Some requests could not be updated. Please refresh and try again.', { id: toastId });
          await fetchPendingRequests();
        }
      }
      
      // Refresh circle details
      await fetchCircleDetails();
      
    } catch (error) {
      console.error('Error in increaseMaxMembersAndApprove:', error);
      toast.error('Failed to increase max members and approve', { id: toastId });
    }
  };

  // New function to handle bulk approval of join requests
  const handleBulkApprove = async () => {
    if (pendingRequests.length === 0) return;
    
    // Check if bulk approval would exceed max members
    if (circle) {
      const currentActiveMembers = members.filter(m => m.status === 'active').length;
      const wouldExceedLimit = currentActiveMembers + pendingRequests.length > circle.maxMembers;
      
      if (wouldExceedLimit) {
        const newMaxMembers = currentActiveMembers + pendingRequests.length;
        
        // Show modal asking admin if they want to increase max members first
        setConfirmationModal({
          isOpen: true,
          title: 'Maximum Members Limit Would Be Exceeded',
          message: (
            <div className="space-y-3">
              <p>
                Approving all <strong>{pendingRequests.length}</strong> pending requests would exceed 
                the current maximum member limit of <strong>{circle.maxMembers}</strong>.
              </p>
              <p className="text-sm text-gray-600">
                Current active members: <strong>{currentActiveMembers}</strong><br/>
                After approval: <strong>{currentActiveMembers + pendingRequests.length}</strong>
              </p>
              <p className="text-sm text-blue-600">
                Would you like to increase the maximum members to <strong>{newMaxMembers}</strong> 
                and then approve all pending requests?
              </p>
            </div>
          ),
          onConfirm: async () => {
            await increaseMaxMembersAndApprove(pendingRequests, newMaxMembers);
          },
          confirmText: `Increase Limit & Approve All`,
          cancelText: 'Cancel',
          confirmButtonVariant: 'primary',
        });
        return;
      }
    }
    
    // Show confirmation modal for normal bulk approval
    setConfirmationModal({
      isOpen: true,
      title: 'Approve All Pending Requests',
      message: `Are you sure you want to approve all ${pendingRequests.length} pending join requests? This will add all these members to your circle.`,
      onConfirm: async () => {
        const bulkApproveToastId = 'bulk-approve-toast';
        try {
          if (!(await confirmJoinRequestAccess(bulkApproveToastId))) {
            return;
          }
          toast.loading('Processing bulk approval...', { id: bulkApproveToastId });
          // Extract all the member addresses from pending requests
          const memberAddresses = pendingRequests.map(req => req.user_address);
          
          // Call the bulk approval method on the blockchain
          console.log(`[ManagePage] Calling blockchain bulk approve for ${memberAddresses.length} members`);
          const blockchainSuccess = await callAdminApproveMembers(
            pendingRequests[0].circle_id, // All requests are for the same circle
            memberAddresses
          );
          
          if (!blockchainSuccess) {
            console.error('[ManagePage] Blockchain bulk approval failed');
            toast.error('Failed to approve members on blockchain. Please try again.', { id: bulkApproveToastId });
            return;
          }
          console.log('[ManagePage] Blockchain bulk approval successful');
          
          // Update all requests in the database via API
          let allDbUpdatesSuccessful = true;
          console.log(`[ManagePage] Starting database updates for ${pendingRequests.length} requests`);
          for (const request of pendingRequests) {
            console.log(`[ManagePage] Updating status for user ${request.user_address} to 'approved'`);
            try {
              // *** USE API CALL INSTEAD OF SERVICE ***
              const response = await fetch(`/api/join-requests/${request.circle_id}/update`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  userAddress: request.user_address,
                  status: 'approved'
                })
              });
              
              const result = await response.json();
              
              if (!response.ok || !result.success) {
                console.error(`[ManagePage] Failed DB update for ${request.user_address}:`, result);
                allDbUpdatesSuccessful = false;
                // Continue trying other requests even if one fails
              } else {
                console.log(`[ManagePage] Successfully updated DB status for ${request.user_address}`);
              }
            } catch (apiError) {
              console.error(`[ManagePage] API error updating status for ${request.user_address}:`, apiError);
              allDbUpdatesSuccessful = false;
            }
          }
          
          if (allDbUpdatesSuccessful) {
            console.log('[ManagePage] All database updates successful. Updating UI.');
            // Add all members to the UI
            const currentTimestamp = Date.now();
            const newMembers = pendingRequests.map(req => ({
              address: req.user_address,
              joinDate: currentTimestamp,
              status: 'active' as const
            }));
            
            setMembers(prev => [...prev, ...newMembers]);
            
            // Update current members count
            if (circle) {
              setCircle({
                ...circle,
                currentMembers: circle.currentMembers + pendingRequests.length
              });
            }
            
            // Clear all pending requests from UI
            setPendingRequests([]);
            
            toast.success(`Successfully approved all ${pendingRequests.length} member requests`, { id: bulkApproveToastId });
          } else {
            console.warn('[ManagePage] Some DB updates failed. Refreshing pending list.');
            // Refresh the pending requests to get the current state
            await fetchPendingRequests();
            toast.error('Some requests could not be updated. Please check the list.', { id: bulkApproveToastId, duration: 5000 });
          }
        } catch (error: unknown) {
          console.error('[ManagePage] Error handling bulk approval:', error);
          toast.error('Failed to process bulk approval', { id: bulkApproveToastId });
        }
      },
      confirmText: 'Approve All',
      cancelText: 'Cancel',
      confirmButtonVariant: 'primary',
    });
  };

  // Format timestamp to readable date
  const formatDate = (timestamp: number | Date) => {
    if (!timestamp) return 'Not set';
    
    const date = typeof timestamp === 'number' 
      ? new Date(timestamp) 
      : timestamp instanceof Date ? timestamp : new Date();
    
    // For display purposes, always show in local timezone but format differently
    return date.toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      timeZoneName: 'short'
    });
  };

  const formatRelativeDuration = (milliseconds: number) => {
    if (!Number.isFinite(milliseconds) || milliseconds <= 0) {
      return 'Ready now';
    }

    const totalSeconds = Math.ceil(milliseconds / 1000);
    const days = Math.floor(totalSeconds / 86400);
    const hours = Math.floor((totalSeconds % 86400) / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);

    if (days > 0) {
      return `${days}d ${hours}h`;
    }
    if (hours > 0) {
      return `${hours}h ${minutes}m`;
    }
    if (minutes > 0) {
      return `${minutes}m`;
    }

    return `${totalSeconds}s`;
  };

  // "Next payout" from the chain state read (next-payout.ts): the current
  // round, read after the circle, for an active circle that is not paused
  // between laps. Never the circle object's next_payout_time, which the round
  // model leaves behind, and never an estimate made on this device.
  const currentRounds = useCurrentRounds(
    circle && circle.isActive && !circle.paused ? [circle.id] : [],
    getCurrentNetwork() as NetworkType,
    circle,
  );
  const nextPayout = circle
    ? nextPayoutView({
        isActive: circle.isActive,
        pausedAfterCycle: circle.paused,
        started: circleStartedFromFields({ is_active: circle.isActive, current_cycle: circle.currentCycle }),
        round: currentRounds[circle.id] ?? 'loading',
      })
    : null;

  const shortenAddress = (address: string) => {
    if (!address) return '';
    return `${address.slice(0, 6)}...${address.slice(-6)}`;
  };

  // Names for the member lists: the join-request name with the short address
  // under it, the organizer named too (member-list-label.ts). Addresses
  // without a name read stay as the short address.
  const memberLabel = (address: string) =>
    memberListLabel(address, {
      memberNames: memberNameMap,
      organizerAddress: circle?.admin,
      viewerAddress: userAddress,
      viewerName: account?.name,
      shortenAddress,
    });
  const memberText = (address: string) => memberListText(memberLabel(address));

  // Format USD value
  const formatUSD = (amount: number) => {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
    }).format(amount);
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
      'XAF': { symbol: 'FCFA', locale: 'fr-CM', code: 'XAF', customFormat: true, position: 'after' }, // XAF specific formatting
      'NGN': { symbol: '₦', locale: 'en-NG', code: 'NGN' },
      'EUR': { symbol: '€', locale: 'de-DE', code: 'EUR' },
      'GBP': { symbol: '£', locale: 'en-GB', code: 'GBP' },
      'CAD': { symbol: 'C$', locale: 'en-CA', code: 'CAD', customFormat: true, position: 'before' },
      'ZAR': { symbol: 'R', locale: 'en-ZA', code: 'ZAR', customFormat: true, position: 'before' },
      'KES': { symbol: 'KSh', locale: 'en-KE', code: 'KES', customFormat: true, position: 'before' },
      'EGP': { symbol: 'E£', locale: 'en-US', code: 'EGP', customFormat: true, position: 'before' }, // Using en-US for EGP to avoid potential right-to-left issues with symbol
      'MAD': { symbol: 'MAD', locale: 'en-US', code: 'MAD', customFormat: true, position: 'before' }, // Using en-US for MAD
      'GHS': { symbol: 'GH₵', locale: 'en-GH', code: 'GHS', customFormat: true, position: 'before' } // Added GHS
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

  const CurrencyDisplay = ({ 
    usd, 
    sui, 
    coin,
    currencyType = 'USD', 
    className = "" 
  }: { 
    usd?: number; 
    sui?: number; 
    /** Which pinned amount this is, for a circle with v11 terms. */
    coin: 'contribution' | 'deposit';
    currencyType?: string;
    className?: string;
  }) => {
    const isPriceStale = priceService.isPriceStale();

    // A pinned (v11) circle charges this amount in its own coin: show that,
    // not a SUI conversion (v11 stores no SUI amounts for a USDC circle, so
    // the conversion read "0.000 SUI").
    //
    // As the circle page prints it (circle-amount-display.ts): "$0.10 (0.1
    // USDC)" when the recorded dollars equal the coin amount, else the coin
    // amount alone. It read "$0.1(0.1 USDC)", and "$0" beside a coin amount
    // whenever the recorded dollars did not read.
    if (coinTerms.status === 'pinned') {
      const cents = usd !== undefined && Number.isFinite(usd) ? BigInt(Math.round(usd * 100)) : null;
      const shown = pinnedAmountText(coinTerms, coin, {
        currencyType: currencyType ?? null,
        contributionCents: coin === 'contribution' ? cents : null,
        depositCents: coin === 'deposit' ? cents : null,
      });
      return <span className={className}>{shown ?? UNSUPPORTED_COIN_LABEL}</span>;
    }
    
    // Check for invalid inputs and provide defaults
    if ((usd === undefined || isNaN(usd)) && (sui === undefined || isNaN(sui))) {
      usd = 0;
      sui = 0;
    }
    
    // Use the provided values directly instead of converting between them
    // The local currency amount (usd parameter) and SUI amount (sui parameter) 
    // are already stored correctly from the circle creation
    let displayLocalAmount: number | null = null;
    let displaySuiAmount: number | null = null;
    
    if (usd !== undefined && !isNaN(usd)) {
      displayLocalAmount = usd; // This is actually the local currency amount
    }
    
    if (sui !== undefined && !isNaN(sui)) {
      displaySuiAmount = sui; // This is the actual SUI amount stored in the contract
    }
    
    // Default values if neither is provided or values are invalid
    if (displayLocalAmount === null || displayLocalAmount === undefined) {
      displayLocalAmount = 0;
    }
    if (displaySuiAmount === null || displaySuiAmount === undefined) {
      displaySuiAmount = 0;
    }
    

    // Special case for zero values
    if (displayLocalAmount === 0 && displaySuiAmount === 0) {
      return (
        <span className={`${className}`}>
          {formatCurrency(0, currencyType)} (0 SUI)
        </span>
      );
    }
    
    // Format SUI with appropriate precision if available
    const formattedSui = displaySuiAmount !== null ? (
      displaySuiAmount >= 1000 
        ? displaySuiAmount.toLocaleString(undefined, { maximumFractionDigits: 0 }) 
        : displaySuiAmount >= 100 
          ? displaySuiAmount.toFixed(1) 
          : displaySuiAmount.toFixed(3) // Show more precision for small amounts
    ) : '—';
    
    return (
      <Tooltip.Provider>
        <Tooltip.Root>
          <Tooltip.Trigger asChild>
            <span className={`cursor-help ${className} flex items-center`}>
              {displayLocalAmount !== null ? formatCurrency(displayLocalAmount, currencyType) : `${formatCurrency(0, currencyType)}`} 
              <span className="text-gray-500 mr-1">({formattedSui} SUI)</span>
              {isPriceStale && <span title="Using cached price">⚠️</span>}
            </span>
          </Tooltip.Trigger>
          <Tooltip.Portal>
            <Tooltip.Content
              className="bg-gray-900 text-white px-3 py-2 rounded text-sm"
              sideOffset={5}
            >
              <div className="space-y-1">
                <p>Current SUI Conversion Rate:</p>
                <p>1 SUI = {formatUSD(suiPrice)}</p>
                <p className="text-xs text-gray-400">
                  {isPriceStale 
                    ? "Using cached price - service temporarily unavailable" 
                    : "Updated price data from CoinGecko"}
                </p>
                <p className="text-xs text-blue-300">
                  Currency: {currencyType}
                </p>
                <p className="text-xs text-gray-400">
                  Note: SUI amount was calculated at circle creation time
                </p>
              </div>
              <Tooltip.Arrow className="fill-gray-900" />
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

  const copyPlainText = useCallback(async (text: string, successMessage: string) => {
    try {
      if ((await copyTextToClipboard(text)) === 'failed') {
        toast.error(manualCopyMessage('text', text), { duration: 12000 });
        return;
      }
      toast.success(successMessage);
    } catch (err: unknown) {
      console.error('Failed to copy:', err);
      toast.error('Failed to copy to clipboard');
    }
  }, []);

  const shortenId = (id: string) => {
    if (!id) return '';
    return `${id.slice(0, 10)}...${id.slice(-8)}`;
  };

  const setManageSectionRef = useCallback((key: ManageSectionKey, element: HTMLElement | null) => {
    manageSectionRefs.current[key] = element;
  }, []);

  const scrollToManageSection = useCallback((key: ManageSectionKey) => {
    window.requestAnimationFrame(() => {
      manageSectionRefs.current[key]?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
    });
  }, []);

  // Reads whether one of this circle's rounds is still open and records it
  // for the mode switch's lock notice.
  const checkSettlementRound = useCallback(async (): Promise<RoundOpenRead | null> => {
    if (!circle?.id) return null;
    const read = await readRoundOpen(
      getCurrentNetwork() as NetworkType,
      circle.id,
      getReadingSuiClient(),
    );
    setSettlementRound(read);
    return read;
  }, [circle?.id]);

  // Checked once the switch could be available: before the circle starts, or
  // while it is paused between laps.
  const settlementModeSwitchable = Boolean(circle && (!circle.isActive || circle.paused));
  useEffect(() => {
    setSettlementRound(null);
    if (!settlementModeSwitchable) return;
    void checkSettlementRound();
  }, [settlementModeSwitchable, checkSettlementRound]);

  // Circle-level routing policy toggle persisted on-chain.
  // We currently reuse the existing `toggleAutoSwap` endpoint for this flag.
  const toggleNativeSuiOptIn = async (enabled: boolean) => {
    try {
      if (!account || !circle) {
        toast.error('Account or circle information not available');
        return false;
      }

      // The contract only allows the switch while the circle is inactive or
      // paused between laps; the app also waits for any open round, which
      // keeps running in its own coin. Re-read right before signing.
      if (circle.isActive && !circle.paused) {
        toast.error(settlementModeLockMessage('lap-running'));
        return false;
      }
      const round = await checkSettlementRound();
      const lock = settlementModeLock({ isActive: circle.isActive, paused: circle.paused, round });
      if (lock) {
        toast.error(settlementModeLockMessage(lock));
        return false;
      }
      
      toast.loading('Updating circle token mode...', { id: 'toggle-native-sui-optin' });
      
      // Reuse existing API action that persists the underlying config flag.
      const { response: response, result: result } = await runSignedTx(() =>
        new ZkLoginClient().toggleAutoSwap(account, circle.id, enabled));
      
      if (!response.ok) {
        console.error('Failed to update circle token mode:', result);
        // Contract refusals (85: the coin is fixed) read as plain language,
        // never as a MoveAbort dump.
        toast.error(
          result.error ? parseMoveError(String(result.error)).message : 'Failed to update circle token mode',
          { id: 'toggle-native-sui-optin' },
        );
        return false;
      }
      
      console.log(
        '[analytics] native_sui_opt_in_toggled',
        JSON.stringify({
          circleId: circle.id,
          enabled,
          toggledBy: account.userAddr,
          timestamp: new Date().toISOString(),
        })
      );

      toast.success(
        enabled
          ? 'SUI mode enabled. Once the circle is active, contributions and payouts will run in SUI for all members.'
          : 'USDC mode restored. Contributions and payouts will run in USDC.',
        { id: 'toggle-native-sui-optin' }
      );
      
      // Update local state
      setCircle(prevCircle => prevCircle ? { ...prevCircle, autoSwapEnabled: enabled } : null);
      
      return true;
    } catch (error) {
      console.error('Error updating circle token mode:', error);
      toast.error(
        error instanceof Error ? parseMoveError(error.message).message : 'Failed to update circle token mode',
        { id: 'toggle-native-sui-optin' },
      );
      return false;
    }
  };

  // The refresh buttons: one read of the whole wallet (SUI and USDC) through
  // the same reader and applier as the first load.
  const refreshCustodyBalances = async () => {
    const walletId = circle?.custody?.walletId;
    if (!walletId) return;
    setFetchingSuiBalance(true);
    setFetchingUsdcBalance(true);
    try {
      const client = getReadingSuiClient();
      const usdcCoinType = manageUsdcCoinType();
      const balances = await readCustodyBalances(client, walletId, usdcCoinType);
      const outstandingDepositRaw = members.reduce((total, member) => {
        if (!member.depositPaid) return total;
        return total + (member.depositBalanceRaw || 0n);
      }, 0n);
      applyCustodyBalances(walletId, balances, outstandingDepositRaw, usdcCoinType);
    } catch (error) {
      // Keeps the last balances shown: a failed read is not a zero balance.
      setCustodyBalancesUnreadable(true);
      logSuiReadError('Error fetching custody wallet balances:', error);
    } finally {
      setFetchingSuiBalance(false);
      setFetchingUsdcBalance(false);
    }
  };

  useEffect(() => {
    if (circle?.custody?.walletId) {
      void refreshCustodyBalances();
    }
    // Balance fetchers are stable component closures.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [circle?.custody?.walletId]);

  // useEffect to convert custody USDC balances to local currency for display
  useEffect(() => {
    const convertAndSetDisplays = async () => {
      if (circle && circle.currencyType && circle.currencyType !== 'USD') {
        // Total USDC
        if (circle.custody?.stablecoinBalance && circle.custody.stablecoinBalance > 0) {
          try {
            const localEquivalent = await priceService.convertFromUSD(circle.custody.stablecoinBalance, circle.currencyType);
            setManageCustodyUsdcTotalLocalDisplay(formatCurrency(localEquivalent, circle.currencyType));
          } catch (error) {
            console.warn('Failed to convert total custody USDC to local currency:', error);
            setManageCustodyUsdcTotalLocalDisplay(null);
          }
        } else {
          setManageCustodyUsdcTotalLocalDisplay(null);
        }

        // USDC Security Deposits
        if (usdcSecurityDepositBalance && usdcSecurityDepositBalance > 0) {
          try {
            const localEquivalent = await priceService.convertFromUSD(usdcSecurityDepositBalance, circle.currencyType);
            setManageCustodyUsdcSecurityDepositLocalDisplay(formatCurrency(localEquivalent, circle.currencyType));
          } catch (error) {
            console.warn('Failed to convert security deposit USDC to local currency:', error);
            setManageCustodyUsdcSecurityDepositLocalDisplay(null);
          }
        } else {
          setManageCustodyUsdcSecurityDepositLocalDisplay(null);
        }

        // USDC Contributions
        if (usdcContributionBalance && usdcContributionBalance > 0) {
          try {
            const localEquivalent = await priceService.convertFromUSD(usdcContributionBalance, circle.currencyType);
            setManageCustodyUsdcContributionLocalDisplay(formatCurrency(localEquivalent, circle.currencyType));
          } catch (error) {
            console.warn('Failed to convert contribution USDC to local currency:', error);
            setManageCustodyUsdcContributionLocalDisplay(null);
          }
        } else {
          setManageCustodyUsdcContributionLocalDisplay(null);
        }
      } else {
        // If currency is USD or not set, clear local displays
        setManageCustodyUsdcTotalLocalDisplay(null);
        setManageCustodyUsdcSecurityDepositLocalDisplay(null);
        setManageCustodyUsdcContributionLocalDisplay(null);
      }
    };

    if (circle) {
      convertAndSetDisplays();
    }
  }, [circle, usdcSecurityDepositBalance, usdcContributionBalance, suiPrice]); // suiPrice is a dependency for priceService

  // Circle routing configuration card
  const CircleRoutingSettings = ({ 
    circle, 
    totalLocalDisplay,
    securityDepositLocalDisplay,
    contributionLocalDisplay
  }: { 
    circle: Circle, 
    totalLocalDisplay: string | null,
    securityDepositLocalDisplay: string | null,
    contributionLocalDisplay: string | null
  }) => {
    const [allowNativeSui, setAllowNativeSui] = useState(circle.autoSwapEnabled);
    const [isConfiguring, setIsConfiguring] = useState(false);
    // Locked while a lap runs (the contract refuses) and while a round is
    // open. A check that failed or has not answered leaves the switch
    // clickable: a click checks again before anything is signed.
    const tokenModeLock = settlementModeLock({
      isActive: circle.isActive,
      paused: circle.paused,
      round: settlementRound,
    });
    const isTokenModeLocked = tokenModeLock === 'lap-running' || tokenModeLock === 'round-open';
    
    // Keep local toggle state synchronized with on-chain circle config.
    useEffect(() => {
      if (circle.autoSwapEnabled !== allowNativeSui) {
        console.log(`CircleRoutingSettings: Syncing internal state (${allowNativeSui}) with prop (${circle.autoSwapEnabled})`);
        setAllowNativeSui(circle.autoSwapEnabled);
      }
    }, [circle.autoSwapEnabled, allowNativeSui]);
    
    const handleToggleNativeSuiOptIn = async () => {
      if (circle.isActive && !circle.paused) {
        toast.error(settlementModeLockMessage('lap-running'));
        return;
      }
      const round = await checkSettlementRound();
      const lock = settlementModeLock({ isActive: circle.isActive, paused: circle.paused, round });
      if (lock) {
        toast.error(settlementModeLockMessage(lock));
        return;
      }

      const newState = !allowNativeSui;
      const actionText = newState ? 'enable' : 'disable';
      
      setConfirmationModal({
        isOpen: true,
        title: `${newState ? 'Enable' : 'Disable'} SUI Circle Mode`,
        message: (
          <div>
            <p>Are you sure you want to {actionText} SUI circle mode for this circle?</p>
            {newState ? (
              <div className="mt-2 text-sm">
                <p>When enabled:</p>
                <ul className="list-disc pl-5 mt-1">
                  <li>Once the circle is active, all member contributions run in SUI</li>
                  <li>Payouts for active cycles are processed in SUI</li>
                  <li>This is a circle-wide mode (no per-member token override)</li>
                </ul>
              </div>
            ) : (
              <div className="mt-2 text-sm text-amber-700">
                <p className="font-semibold">When disabled:</p>
                <ul className="list-disc pl-5 mt-1">
                  <li>Circle contributions and payouts return to USDC routing</li>
                  <li>Members will not be able to contribute in SUI</li>
                  <li>This is recommended for stable-value accounting</li>
                </ul>
              </div>
            )}
          </div>
        ),
        confirmText: newState ? 'Enable SUI Mode' : 'Disable SUI Mode',
        cancelText: 'Cancel',
        confirmButtonVariant: newState ? 'primary' : 'warning',
        onConfirm: async () => {
          setIsConfiguring(true);
          try {
            const success = await toggleNativeSuiOptIn(newState);
            if (success) {
              setAllowNativeSui(newState);
            }
          } finally {
            setIsConfiguring(false);
          }
        },
      });
    };

    // Function to refresh all balances
    const refreshAllBalances = () => {
      void refreshCustodyBalances();
    };

    const usdcTotalBalance = circle.custody?.stablecoinBalance && circle.custody.stablecoinBalance > 0
      ? circle.custody.stablecoinBalance
      : 0;
    const suiTotalBalance = circle.custody?.suiBalance && circle.custody.suiBalance > 0
      ? circle.custody.suiBalance
      : 0;
    const suiUsdEquivalent = suiTotalBalance * suiPrice;
    // A pinned (v11) circle's coin is fixed on chain: show it, offer no switch.
    // An unreadable policy keeps the switch locked rather than offering it.
    const coinIsPinned = coinTerms.status === 'pinned';
    const coinTermsUnknown = coinTerms.status === 'unknown' || coinTerms.status === 'loading';
    // Shown whether or not the custody wallet has been found: the coin comes
    // from the circle's own terms, not from the wallet.
    const pinnedCoinBlock = coinTerms.status === 'pinned' ? (
      <Facts
        items={[
          {
            label: <>This circle&rsquo;s coin</>,
            value: coinTerms.symbol ?? UNSUPPORTED_COIN_LABEL,
            note:
              coinTerms.contributionLabel && coinTerms.depositLabel ? (
                <>
                  Contribution {coinTerms.contributionLabel} &middot; security deposit {coinTerms.depositLabel}
                </>
              ) : undefined,
          },
        ]}
      />
    ) : null;
    const balanceRefreshing = fetchingSuiBalance || fetchingUsdcBalance;

    return (
      <div className="space-y-5">
        <div>
          <h3 className="sr-only">Circle coin</h3>
          <p className="max-w-prose text-base leading-relaxed text-soot-2">
            {coinIsPinned
              ? 'Members pay in and collect in this coin. It was fixed when the circle was set up, so it can\u2019t be switched.'
              : 'Set one circle-wide coin for contributions and payouts. Once a cycle is active, the coin is locked until the cycle completes and payouts finish.'}
          </p>
        </div>

        <div className="space-y-4">
          {!circle.custody?.walletId ? (
            <div className="space-y-4">
              {pinnedCoinBlock}
              <div className="rounded-2xl bg-paper-sunk p-4 text-base text-soot-2">
                <p>The circle&rsquo;s wallet hasn&rsquo;t loaded. Refresh if this persists.</p>
              </div>
            </div>
          ) : (
            <div className="space-y-4 sm:space-y-5">
              <div className="space-y-4">
                {pinnedCoinBlock ?? (
                <>
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <h4 className="text-base font-semibold text-soot">Use SUI For Active Circle</h4>
                    <p className="mt-1 text-sm leading-relaxed text-soot-2">If enabled, all active-cycle contributions and payouts run in SUI for all members. This setting cannot be changed mid-cycle.</p>
                  </div>
                  <div className="flex min-h-[44px] items-center">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={allowNativeSui}
                      onClick={handleToggleNativeSuiOptIn}
                      disabled={isConfiguring || isTokenModeLocked || coinTermsUnknown}
                      className={`relative inline-flex h-8 w-14 shrink-0 items-center rounded-full focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-gold focus-visible:ring-offset-2 ${allowNativeSui ? 'bg-soot' : 'bg-slate-300'} ${(isConfiguring || isTokenModeLocked || coinTermsUnknown) ? 'opacity-50 cursor-not-allowed' : ''}`}
                    >
                      <span className="sr-only">Enable SUI circle mode</span>
                      <span 
                        className={`inline-block h-6 w-6 transform rounded-full bg-white transition motion-reduce:transition-none ${allowNativeSui ? 'translate-x-7 rtl:-translate-x-7' : 'translate-x-1 rtl:-translate-x-1'}`} 
                      />
                    </button>
                  </div>
                </div>

                {coinTerms.status === 'unknown' && (
                  <div className="rounded-2xl bg-amber-50 p-3.5">
                    <p role="status" className="text-base text-amber-900">
                      We couldn&rsquo;t check whether this circle&rsquo;s coin is fixed, so it can&rsquo;t be switched right now.{' '}
                      <button type="button" onClick={reloadCoinTerms} className="font-semibold underline underline-offset-4">
                        Try again
                      </button>
                    </p>
                  </div>
                )}

                {tokenModeLock && (
                  <div className="rounded-2xl bg-amber-50 p-3.5">
                    <p role="status" className="text-base text-amber-900">
                      {isTokenModeLocked ? <strong>Locked: </strong> : null}
                      {settlementModeLockMessage(tokenModeLock)}
                    </p>
                  </div>
                )}
                
                <div className="rounded-2xl bg-amber-50 p-3.5">
                  <p className="text-base text-amber-900">
                    <strong>Note:</strong> This setting applies to every member in the circle.
                    Enabling SUI mode increases exposure to token price volatility.
                  </p>
                </div>
                </>
                )}
                
                {circle.custody && (
                  <div className="border-t border-paper-line pt-5">
                    <div className="mb-3 flex items-center justify-between gap-3">
                      <h5 className="text-base font-semibold text-soot">Wallet Balances</h5>
                      <button 
                        onClick={refreshAllBalances}
                        disabled={balanceRefreshing}
                        className={buttonClass({ tone: 'quiet', size: 'sm' })}
                      >
                        <RefreshCw className={`h-4 w-4 ${balanceRefreshing ? 'animate-spin motion-reduce:animate-none' : ''}`} aria-hidden />
                        {balanceRefreshing ? 'Refreshing...' : 'Refresh Balances'}
                      </button>
                    </div>

                    {custodyBalancesUnreadable && (
                      <p role="status" className="mb-3 rounded-2xl bg-amber-50 px-4 py-3 text-base text-amber-900">
                        We couldn&rsquo;t read the circle wallet&rsquo;s balances just now. The figures below are the
                        last ones read, if any. Refresh to try again.
                      </p>
                    )}

                    <div className="divide-y divide-paper-line">
                      {/* USDC Balance Section (Primary) */}
                      <div className="pb-4">
                        <div className="flex items-baseline justify-between gap-3">
                          <p className="text-base text-soot-2">USDC (PRIMARY)</p>
                          {fetchingUsdcBalance ? (
                            <span className="text-sm text-soot-3">Updating...</span>
                          ) : (
                            <span className="text-sm text-soot-2">
                              Total: {formatUSD(usdcTotalBalance)}
                            </span>
                          )}
                        </div>
                        <p className="mt-1 font-display text-[2rem] font-bold leading-tight text-soot">
                          {formatUSD(usdcTotalBalance)}
                        </p>
                        <p className="text-sm text-soot-2">
                          USD equivalent (1 USDC ~= $1.00)
                          {totalLocalDisplay && ` | Local ~= ${totalLocalDisplay}`}
                        </p>

                        {!fetchingUsdcBalance && ((usdcContributionBalance !== null && usdcContributionBalance > 0) ||
                                               (usdcSecurityDepositBalance !== null && usdcSecurityDepositBalance > 0)) && (
                          <dl className="mt-3 space-y-1.5">
                            {usdcContributionBalance !== null && usdcContributionBalance > 0 && (
                              <div className="flex items-baseline justify-between gap-4 text-base">
                                <dt className="text-soot-2">
                                  Contributions
                                </dt>
                                <dd className="font-semibold text-soot">
                                  {formatUSD(usdcContributionBalance)}
                                  {contributionLocalDisplay && ` (~= ${contributionLocalDisplay})`}
                                </dd>
                              </div>
                            )}

                            {usdcSecurityDepositBalance !== null && usdcSecurityDepositBalance > 0 && (
                              <div className="flex items-baseline justify-between gap-4 text-base">
                                <dt className="text-soot-2">
                                  Security Deposits
                                </dt>
                                <dd className="font-semibold text-soot">
                                  {formatUSD(usdcSecurityDepositBalance)}
                                  {securityDepositLocalDisplay && ` (~= ${securityDepositLocalDisplay})`}
                                </dd>
                              </div>
                            )}
                          </dl>
                        )}

                        {!fetchingUsdcBalance && !custodyBalancesUnreadable && (usdcContributionBalance === null || usdcContributionBalance === 0) &&
                          (usdcSecurityDepositBalance === null || usdcSecurityDepositBalance === 0) && (
                          <p className="mt-1 text-sm text-soot-2">No USDC balances available</p>
                        )}

                      </div>

                      {/* SUI Balance Section */}
                      <div className="pt-4">
                        <div className="flex items-baseline justify-between gap-3">
                          <p className="text-base text-soot-2">SUI</p>
                          {fetchingSuiBalance ? (
                            <span className="text-sm text-soot-3">Updating...</span>
                          ) : (
                            <span className="text-base font-semibold text-soot">
                              Total: {suiTotalBalance > 0 ? suiTotalBalance.toFixed(6) : '0'} SUI
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-sm text-soot-2">
                          USD equivalent at {formatUSD(suiPrice)} / SUI: {formatUSD(suiUsdEquivalent)}
                        </p>

                        {!fetchingSuiBalance && ((suiContributionBalance !== null && suiContributionBalance > 0) ||
                                               (suiSecurityDepositBalance !== null && suiSecurityDepositBalance > 0)) && (
                          <dl className="mt-3 space-y-1.5">
                            {suiContributionBalance !== null && suiContributionBalance > 0 && (
                              <div className="flex items-baseline justify-between gap-4 text-base">
                                <dt className="text-soot-2">
                                  Contributions
                                </dt>
                                <dd className="font-semibold text-soot">
                                  {suiContributionBalance.toFixed(6)} SUI
                                </dd>
                              </div>
                            )}

                            {suiSecurityDepositBalance !== null && suiSecurityDepositBalance > 0 && (
                              <div className="flex items-baseline justify-between gap-4 text-base">
                                <dt className="text-soot-2">
                                  Security Deposits
                                </dt>
                                <dd className="font-semibold text-soot">
                                  {suiSecurityDepositBalance.toFixed(6)} SUI
                                </dd>
                              </div>
                            )}
                          </dl>
                        )}

                        {!fetchingSuiBalance && !custodyBalancesUnreadable && (suiContributionBalance === null || suiContributionBalance === 0) &&
                          (suiSecurityDepositBalance === null || suiSecurityDepositBalance === 0) && (
                          <div>
                            <p className="mt-1 text-sm text-soot-2">No SUI balances available</p>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  };

  // Modify the handleActivateCircle function to use a confirmation modal
  const handleActivateCircle = async () => {
    if (!circle) return;

    // A stopped or closed circle gets no confirmation and no transaction.
    if (recoveryStopped === true) {
      toast.error(START_STOPPED_LINE);
      return;
    }

    // Unread or still-loading away settings are not "no delegate needed":
    // hold Start and read them again.
    if (delegateStartGate.kind === 'unread' || delegateStartGate.kind === 'checking') {
      if (delegateStartGate.kind === 'unread') {
        toast.error(DELEGATE_SETTINGS_UNREAD.title);
        void fetchRecoveryStatus();
      } else {
        toast(DELEGATE_SETTINGS_UNREAD.checking);
      }
      return;
    }

    // A circle with the away-period protection on cannot start without a
    // delegate the contract accepts (aborts 68/71). Lead to the picker
    // instead of letting Start reach the abort.
    if (delegateStartStep) {
      toast.error(delegateStartStep.title);
      followDelegateStartStep(delegateStartStep);
      return;
    }

    // The circle's state did not read: hold Start and read it again.
    if (recoveryStopped !== false) {
      toast.error(DELEGATE_SETTINGS_UNREAD.title);
      void fetchRecoveryStatus();
      return;
    }
    
    // Show confirmation modal first
    setConfirmationModal({
      isOpen: true,
      title: 'Start circle',
      message: (
        <div>
          <p>Start this circle now?</p>
          <p className="mt-2">Once it starts:</p>
          <ul className="mt-1 list-disc pl-5 text-sm">
            <li>The circle runs, and its first round opens next.</li>
            <li>New members can join only between laps, after everyone has been paid once.</li>
            <li>The payout order can change only between laps too.</li>
            <li>Members need to pay their share on time each round.</li>
          </ul>
        </div>
      ),
      confirmText: 'Start circle',
      cancelText: 'Cancel',
      confirmButtonVariant: 'primary',
      onConfirm: async () => {
        // Execute the actual activation process
        const toastId = 'activate-circle'; // Define toast ID
        
        try {
          // Show loading toast
          toast.loading('Starting the circle…', { id: toastId });
          
          if (!account) {
            toast.error('User account not available. Please log in again.', { id: toastId });
            return;
          }
          
          // Call the backend API
          const { response: response, result: result } = await runSignedTx(() =>
            new ZkLoginClient().activateCircle(account, circle.id));
          
          // Dismiss loading toast regardless of outcome
          toast.dismiss(toastId);
          
          if (!response.ok) {
            console.error('Failed to activate circle (API Response):', result);
            
            // **Log 1: Raw error from backend**
            const rawError = result.error || 'No error message received';
            console.log('Raw error received:', rawError);
            
            // Parse the error for a more specific message
            const errorDetail = parseMoveError(rawError);
            
            // **Log 2: Parsed error detail**
            console.log('Parsed error detail:', errorDetail);
            
            // Show a specific error message to the user
            const displayMessage = errorDetail.message;
            
            // **Log 3: Final message for toast**
            console.log('Final display message:', displayMessage);
            
            toast.error(displayMessage, { 
              id: toastId + '-error', 
              duration: 8000 // Increase duration for important errors
            });
            
            // Optionally, handle re-authentication separately if needed
            if (errorDetail.code === 401) {
              console.log("Authentication error detected, suggest re-login");
            }
            return;
          }
          
          // Invalidate BEFORE setCircle: the state update synchronously fires
          // the contribution-status effect, which reads the cached circle —
          // must miss the pre-activation snapshot. (fetchCircleDetails below
          // also invalidates, but it's async and would lose the race.)
          invalidateObject(id as string);

          // Update local state
          setCircle(prevCircle => prevCircle ? { ...prevCircle, isActive: true } : null);
          // Chain into "Open the first round" automatically — the panel
          // fires onStartRound once it detects circleIsActive=true.
          setAutoOpenFirstRound(true);

          // Show success message with the transaction digest
          toast.success(`Circle started! Opening the first round now…`, { id: toastId + '-success' });

          // runSignedTx returned only once the node had indexed the
          // activation, so this read sees the circle active and cannot undo
          // the flag the first-round auto-open waits for.
          fetchCircleDetails();
        } catch (error) {
          // **Log 4: Error caught in final catch block**
          console.error('Error activating circle (Caught in final catch):', error);
          toast.dismiss(toastId);
          
          // Attempt to parse error in catch block as well
          const rawCaughtError = error instanceof Error ? error.message : String(error);
          console.log('Raw caught error message:', rawCaughtError);
          
          const errorDetail = parseMoveError(rawCaughtError);
          console.log('Parsed caught error detail:', errorDetail);
          
          toast.error(errorDetail.message || 'Something went wrong while starting the circle. Try again.', { 
            id: toastId + '-error', 
            duration: 8000 
          });
        }
      },
    });
  };

  // Update the saveRotationOrder function to allow editing when circle is paused after a cycle
  const saveRotationOrder = async (newOrder: string[]) => {
    if (!id || !userAddress || !circle) return;
    
    // Allow editing rotation order if circle is paused, but prevent if just active
    if (circle.isActive && !circle.paused) {
      toast.error('Cannot modify rotation order for active circles');
      setIsEditingRotation(false);
      return;
    }
    
    // First, check if we have enough addresses in the order
    if (newOrder.length !== members.length) {
      toast.error(`Rotation order must include all ${members.length} members`);
      return;
    }
    
    // Ensure all addresses have 0x prefix and match the case on the blockchain
    const normalizedOrder = newOrder.map(addr => 
      addr.toLowerCase().startsWith('0x') ? addr.toLowerCase() : `0x${addr.toLowerCase()}`
    );
    
    // Debug log the order being saved
    console.log('Saving rotation order:', normalizedOrder);
    
    setConfirmationModal({
      isOpen: true,
      title: 'Confirm Rotation Order Change',
      message: 'Are you sure you want to save this new rotation order? This will determine who receives payouts in which order.',
      onConfirm: async () => {
        try {
          setLoading(true);
          
          // Make sure we have actual members to set positions for
          if (!members || members.length === 0) {
            toast.error("No members to set positions for");
            setLoading(false);
            return;
          }
          
          // Initialize the ZkLoginClient
          const zkLoginClient = new ZkLoginClient();
          
          // Create a lookup set of valid member addresses with consistent format
          const memberAddresses = new Set(members.map(m => {
            const addr = m.address.toLowerCase();
            return addr.startsWith('0x') ? addr : `0x${addr}`;
          }));
          
          // Verify all addresses in the order are valid members
          let hasInvalidMembers = false;
          normalizedOrder.forEach(addr => {
            if (!memberAddresses.has(addr)) {
              console.error(`Address ${addr} is not a member of the circle`);
              toast.error(`${shortenAddress(addr)} is not a member of the circle`);
              hasInvalidMembers = true;
            }
          });
          
          if (hasInvalidMembers) {
            setLoading(false);
            return;
          }
          
          // Make sure admin is included in the rotation order
          const normalizedAdmin = circle.admin.toLowerCase().startsWith('0x') ? 
            circle.admin.toLowerCase() : 
            `0x${circle.admin.toLowerCase()}`;
          
          if (!normalizedOrder.includes(normalizedAdmin)) {
            toast.error("Admin must be included in the rotation order");
            setLoading(false);
            return;
          }
          
          // Use the new bulk reorder method
          try {
            toast.loading('Updating rotation order...', { id: 'rotation-order' });
            
            const { digest } = await zkLoginClient.reorderRotationPositions(
              account!,
              id as string,
              normalizedOrder,
              getCurrentNetwork() // Include current network to ensure correct chain targeting
            );

            toast.success('Rotation order updated successfully!', { id: 'rotation-order' });

            // Re-read once the node has the new order. A read that beats the
            // indexer showed every member as "without position" until a reload.
            await waitForTxIndexed(getReadingSuiClient(), digest);
            await fetchCircleDetails();
            setIsEditingRotation(false);
            
            // Log the new status
            logRotationOrderStatus();
          } catch (error) {
            console.error('Error reordering rotation positions:', error);
            
            // Check if this is a session expiration error
            if (error instanceof Error && 
                (error.message.includes('login again') || 
                 error.message.includes('session expired'))) {
              toast.error('Your session has expired. Please log in again.', { id: 'rotation-order' });
              router.push('/login');
              return;
            }
            
            // Check if this is a Move abort error
            const moveAbortMatch = error instanceof Error ? 
              error.message.match(/MoveAbort\(.*,\s*(\d+)\)/) : null;
            
            if (moveAbortMatch && moveAbortMatch[1]) {
              const errorCode = parseInt(moveAbortMatch[1], 10);
              const errorMessage = rotationErrorCodes[errorCode] || 
                `Error code ${errorCode}: Could not reorder rotation positions`;
              
              toast.error(errorMessage, { id: 'rotation-order' });
            } else {
              const errorMessage = error instanceof Error ? error.message : 'Unknown error occurred';
              toast.error(errorMessage, { id: 'rotation-order' });
            }
          }
        } catch (error) {
          console.error('Error saving rotation order:', error);
          toast.error('Failed to update rotation order');
        } finally {
          setLoading(false);
        }
      },
      confirmText: 'Save Order',
      cancelText: 'Cancel',
      confirmButtonVariant: 'primary',
    });
  };

  // ------------------------------------------------------------------
  // Mid-cycle migration
  //
  // Records where a circle that has been running elsewhere already stands.
  // The contract refuses this once the circle is live, and refuses to start
  // the circle until every member has confirmed it.
  // ------------------------------------------------------------------
  const handleDeclareMigrationState = (priorRoundsCompleted: number, startPosition: number) => {
    if (!id || !circle || !account) return;

    const rotation = members
      .filter((member) => typeof member.position === 'number')
      .slice()
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
    const nextRecipient = rotation[startPosition];
    const alreadyCollected = rotation.slice(0, startPosition);

    setConfirmationModal({
      isOpen: true,
      title: 'Confirm your circle\'s current position',
      message: (
        <div className="space-y-3">
          <p>
            You are recording that this circle has already been running, and that{' '}
            {nextRecipient ? memberText(nextRecipient.address) : 'the next member'} is
            next to collect.
          </p>
          {alreadyCollected.length > 0 && (
            <div className="rounded-[16px] border border-stone-200 bg-stone-50 p-3 text-sm text-slate-700">
              <p className="font-medium text-slate-900">
                Recorded as already collected, off this platform
              </p>
              <ul className="mt-2 list-disc pl-5">
                {alreadyCollected.map((member) => (
                  <li key={member.address}>{memberText(member.address)}</li>
                ))}
              </ul>
              <p className="mt-2">
                They keep contributing each round, and collect again when the next
                round comes back to them.
              </p>
            </div>
          )}
          <p>
            Every member is asked to confirm this before the circle starts. Nothing
            takes effect until they all have.
          </p>
        </div>
      ),
      confirmText: 'Record it',
      cancelText: 'Cancel',
      confirmButtonVariant: 'primary',
      onConfirm: async () => {
        const toastId = 'declare-migration';
        try {
          setIsMigrationBusy(true);
          toast.loading('Recording your circle\'s position...', { id: toastId });

          const { digest } = await new ZkLoginClient().declareMigrationState(
            account,
            id as string,
            priorRoundsCompleted,
            startPosition,
            getCurrentNetwork(),
          );

          toast.success('Recorded. Members can now confirm it.', { id: toastId });
          await waitForTxIndexed(getReadingSuiClient(), digest);
          await fetchCircleDetails();
        } catch (error) {
          console.error('Error declaring migration state:', error);
          toast.error(parseMoveError(error instanceof Error ? error.message : String(error)).message, {
            id: toastId,
          });
        } finally {
          setIsMigrationBusy(false);
        }
      },
    });
  };

  const handleClearMigrationState = () => {
    if (!id || !circle || !account) return;

    setConfirmationModal({
      isOpen: true,
      title: 'Start this circle from the beginning?',
      message: (
        <div className="space-y-2">
          <p>
            This removes the recorded history. The circle will start a fresh
            rotation with whoever is first in the payout order.
          </p>
          <p>Any confirmations members have already given are discarded.</p>
        </div>
      ),
      confirmText: 'Remove the history',
      cancelText: 'Keep it',
      confirmButtonVariant: 'warning',
      onConfirm: async () => {
        const toastId = 'clear-migration';
        try {
          setIsMigrationBusy(true);
          toast.loading('Removing the recorded history...', { id: toastId });

          const { digest } = await new ZkLoginClient().clearMigrationState(
            account,
            id as string,
            getCurrentNetwork(),
          );

          toast.success('Removed. This circle will start from the beginning.', { id: toastId });
          await waitForTxIndexed(getReadingSuiClient(), digest);
          await fetchCircleDetails();
        } catch (error) {
          console.error('Error clearing migration state:', error);
          toast.error(parseMoveError(error instanceof Error ? error.message : String(error)).message, {
            id: toastId,
          });
        } finally {
          setIsMigrationBusy(false);
        }
      },
    });
  };

  // Add this helper function to check if rotation order is properly set
  const isRotationOrderSet = (members: Member[]): boolean => {
    if (members.length === 0) return false;
    
    // Check if all members have a defined position
    if (!members.every(member => member.position !== undefined)) {
      return false;
    }
    
    // Check for duplicate positions (excluding undefined positions)
    const positions = members
      .filter(member => member.position !== undefined)
      .map(member => member.position);
    
    // If we don't have as many unique positions as we have members, return false
    const uniquePositions = new Set(positions);
    if (uniquePositions.size !== members.length) {
      return false;
    }
    
    // Ensure each position is valid (0 to members.length-1)
    for (const pos of positions) {
      if (pos !== undefined && (pos < 0 || pos >= members.length)) {
        return false;
      }
    }
    
    return true;
  };

  // Add a debug function to log the rotation order status to the console
  const logRotationOrderStatus = () => {
    console.log("Members:", members);
    console.log("Is rotation order set:", isRotationOrderSet(members));
    console.log("Positions:", members.map(m => m.position));
    console.log("Unique positions:", new Set(members.map(m => m.position)).size);
  };

  // Add to useEffect when members state is updated to debug
  useEffect(() => {
    if (members.length > 0) {
      logRotationOrderStatus();
    }
    // Debug-only logger; no additional deps needed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [members]);

  // Add this shuffle function after the saveRotationOrder function

  // Mirrors the contract's is_migration_ratified: every seat in the rotation,
  // at the ledger's current version. Null when the circle never migrated.
  const migrationRatification = useMemo(() => {
    if (!migrationLedger) return null;

    const rotationOrder = members
      .filter((member) => typeof member.position === 'number')
      .slice()
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
      .map((member) => member.address);

    return resolveMigrationRatification(migrationLedger, rotationOrder);
  }, [migrationLedger, members]);

  // Update the Activate Circle button disabled logic
  const canActivate = useMemo(() => {
    // 1. Check if we have a circle object
    if (!circle) return false;

    if (loadingRecoveryStatus || !recoveryStatus) {
      return false;
    }

    // The last read of the away settings failed: the snapshot above may be
    // stale (the delegate may have changed), so Start waits for a good read.
    if (recoveryStatusError) {
      return false;
    }

    // Stopped or refunded: the circle does not start again. A state that
    // did not read is held, never taken as running.
    if (recoveryStopped !== false) {
      return false;
    }
    
    // 2. Check if all members have paid their security deposits
    const depositsPaid = allDepositsPaid === true;
    
    // 3. Check if rotation order is properly set for all members
    const rotationSet = isRotationOrderSet(members);
    
    // 4. Circle should have at least the minimum required members (3 according to Move contract)
    const hasMinimumMembers = circle.currentMembers >= 3;

    const normalizedConfiguredDelegate = normalizeRecoveryDelegateAddress(recoveryStatus.nextInCommand ?? null);
    const hasEligibleRecoveryDelegate =
      !recoveryStatus.autoReleaseEnabled || members.some((member) =>
        member.status === 'active'
          && normalizeAddress(member.address) === normalizedConfiguredDelegate
          && normalizeAddress(member.address) !== normalizeAddress(circle.admin),
      );
    
    // 5. Circle should not already be active
    const notAlreadyActive = !circle.isActive;

    // 6. A circle that declared where it already stands cannot start until
    // every member has confirmed that picture, AND the payout order still
    // matches the one they confirmed. The contract refuses both
    // (EMigrationNotRatified / EMigrationRotationChanged); this keeps the
    // button honest about why.
    const migrationSettled =
      !migrationRatification
      || (migrationRatification.isRatified && migrationRatification.matchesRotation);
    
    // Log conditions for debugging
    console.log('Circle activation conditions:', {
      depositsPaid,
      rotationSet,
      hasMinimumMembers,
      hasEligibleRecoveryDelegate,
      notAlreadyActive,
      migrationSettled,
      currentMembers: circle.currentMembers,
    });
    
    // All conditions must be true
    return depositsPaid && rotationSet && hasMinimumMembers && hasEligibleRecoveryDelegate && notAlreadyActive && migrationSettled;
  }, [circle, allDepositsPaid, loadingRecoveryStatus, recoveryStatusError, recoveryStopped, members, recoveryStatus, migrationRatification]);

  // Add this function to debug member deposit status
  const debugMemberDeposits = () => {
    if (!members.length) return;
    
    console.log('🔍 DEPOSIT STATUS DEBUGGING:');
    console.log('Circle ID:', id);
    console.log('Total members:', members.length);
    console.log('allDepositsPaid state value:', allDepositsPaid);
    
    // Check which members don't have deposits
    const unpaidMembers = members.filter(m => !m.depositPaid);
    console.log('Members without deposits:', unpaidMembers.length);
    
    // Log details of each unpaid member
    unpaidMembers.forEach((member, index) => {
      console.log(`Unpaid member #${index + 1}:`, {
        address: member.address,
        depositPaid: member.depositPaid,
        position: member.position,
        status: member.status
      });
    });
    
    // Check if there's any inconsistency in the members array
    const depositPaidCheck = members.every(m => m.depositPaid === true);
    console.log('Rechecked depositPaid for all members:', depositPaidCheck);
    
    return unpaidMembers;
  };

  // Add this to modify fetchCircleDetails to better detect deposits
  useEffect(() => {
    if (members.length > 0) {
      logRotationOrderStatus();
      
      // Add this line to debug deposit status
      const unpaidMembers = debugMemberDeposits();
      
      // Force update allDepositsPaid if needed based on the transaction proof shown by user
      if (unpaidMembers && unpaidMembers.length === 0 && !allDepositsPaid) {
        console.log("⚠️ Detected inconsistency - all members appear to have paid but allDepositsPaid is false. Updating state...");
        setAllDepositsPaid(true);
      }
      
      // Add this additional check for specific error 21 cases
      if (circle?.id && members.length >= 3 && !allDepositsPaid) {
        // Check if actually all deposits are paid based on multiple methods
        const depositStatuses = members.map(m => m.depositPaid);
        const allPaidAccordingToUI = depositStatuses.every(status => status === true);
        
        if (allPaidAccordingToUI) {
          console.log("🔄 All deposits show as paid in UI, but allDepositsPaid state is false. Forcing update...");
          setAllDepositsPaid(true);
          
          // Trigger a refresh of circle details to ensure we have the latest data
          fetchCircleDetails();
        } else if (depositsHeldButFlagsCleared(members)) {
          // Resumed circle: resume_cycle cleared the flags but every deposit
          // balance is still held. Not an issue — rounds can open.
          console.log("ℹ️ Deposit flags cleared by resume_cycle but all deposit balances are still held; round opening is not blocked:", depositStatuses);
        } else {
          console.log("⚠️ Deposit issue detected. Not all deposits are paid according to UI:", depositStatuses);
          console.log("Members without deposits:", members.filter(m => !m.depositPaid).map(m => m.address));
        }
      }
    }
    // Debug helpers close over the same dependencies already listed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [members, allDepositsPaid, circle]);

  // Get the current circle size category
  const getCircleSizeCategory = (size: number) => {
    if (size <= recommendedRanges.small.max) return 'small';
    if (size <= recommendedRanges.medium.max) return 'medium';
    return 'large';
  };

  // Add function to handle saving max members
  const handleSaveMaxMembers = async () => {
    if (!circle || isSavingMaxMembers) return;
    
    const maxMembersNum = Number(newMaxMembersValue);
    if (isNaN(maxMembersNum) || maxMembersNum < 3) {
      toast.error("Maximum members must be a number and at least 3");
      return;
    }
    
    if (maxMembersNum < circle.currentMembers) {
      toast.error(`Maximum members cannot be less than the current number of members (${circle.currentMembers})`);
      return;
    }
    
    if (maxMembersNum === circle.maxMembers) {
      setIsEditingMaxMembers(false);
      return; 
    }
    
    setConfirmationModal({
      isOpen: true,
      title: 'Update Maximum Members',
      message: (
        <div>
          <p>Are you sure you want to change the maximum members from {circle.maxMembers} to {maxMembersNum}?</p>
          <p className="mt-2 text-sm text-gray-600">This will determine the maximum number of people who can join this circle.</p>
          {maxMembersNum > 15 && (
            <p className="mt-2 text-sm text-amber-600">
              <AlertTriangle className="inline-block mr-1 h-4 w-4" />
              Large circles may take longer to complete all rotation cycles.
            </p>
          )}
        </div>
      ),
      onConfirm: async () => {
        setIsSavingMaxMembers(true);
        const toastId = 'max-members-update';
        
        try {
          toast.loading('Updating maximum members...', { id: toastId });
          
          if (!account) {
            toast.error('User account not available. Please log in again.', { id: toastId });
            setIsSavingMaxMembers(false); // Reset saving state
            return;
          }
          
          const { response: response, result: result } = await runSignedTx(() =>
            new ZkLoginClient().adminSetMaxMembers(account, circle.id, maxMembersNum));
          
          if (!response.ok) {
            console.error('Failed to update max members:', result);
            const upgrade = parseUpgradeRequired(result);
            if (upgrade) {
              toast.dismiss(toastId);
              setUpsell(upgrade);
              return;
            }
            const errorDetail = parseMoveError(result.error || '');
            toast.error(errorDetail.message, { id: toastId });
            return;
          }
          
          setCircle(prevCircle => prevCircle ? { ...prevCircle, maxMembers: maxMembersNum } : null);
          setIsEditingMaxMembers(false);
          toast.success(`Maximum members updated to ${maxMembersNum}`, { id: toastId });
          fetchCircleDetails();
          
        } catch (error) {
          console.error('Error updating max members:', error);
          toast.error('Failed to update maximum members', { id: toastId });
        } finally {
          setIsSavingMaxMembers(false);
        }
      },
      confirmText: 'Update',
      cancelText: 'Cancel',
      confirmButtonVariant: 'primary',
    });
  };

  const fetchContributionStatus = useCallback(async () => {
    if (!circle || !circle.id || !circle.isActive) {
      setContributionStatus({ contributedMembers: new Set(), activeMembersInRotation: [], currentCycle: 0, totalActiveInRotation: 0, currentPosition: null });
      setLoadingContributions(false);
      return;
    }

    console.log('[ContributionStatus] Fetching for circle:', circle.id);
    setLoadingContributions(true);
    setContributionStatusError(false);
    let currentCycleFromServer = 0;
    let determinedActiveMembersInRotation: string[] = [];
    let currentPositionInRotation: number | null = null;
    let memberAtCurrentPosition: string | null = null;
    const uniqueContributors = new Set<string>();

    try {
      const circleObjectData = await readObject(
        circle.id,
        { showContent: true },
        { expectType: circleMoveTypes() },
      );
      if (circleObjectData.data?.content && 'fields' in circleObjectData.data.content) {
        const cFields = circleObjectData.data.content.fields as Record<string, SuiFieldValue>;
        const membersField = cFields.members && typeof cFields.members === 'object' && cFields.members !== null
          ? cFields.members as { fields?: Record<string, unknown> }
          : null;
        const membersFieldId = membersField?.fields?.id;
        const membersTableId = membersFieldId && typeof membersFieldId === 'object' && membersFieldId !== null
          ? (membersFieldId as { id?: string }).id
          : undefined;
        currentCycleFromServer = cFields.current_cycle ? Number(cFields.current_cycle) : 0;
        currentPositionInRotation = cFields.current_position ? Number(cFields.current_position) : null;
        console.log('[ContributionStatus] Current cycle from server:', currentCycleFromServer);
        console.log('[ContributionStatus] Current position in rotation:', currentPositionInRotation);

        const rotationOrderFromFields = cFields.rotation_order as string[];
        if (Array.isArray(rotationOrderFromFields) && rotationOrderFromFields.length > 0) {
          const membersMap = new Map(members.map(m => [m.address, m]));
          if (currentPositionInRotation !== null && 
              currentPositionInRotation >= 0 && 
              currentPositionInRotation < rotationOrderFromFields.length) {
            memberAtCurrentPosition = rotationOrderFromFields[currentPositionInRotation];
            console.log('[ContributionStatus] Member at current position:', memberAtCurrentPosition);
          }

          if (membersTableId) {
            const memberSnapshots = await Promise.all(
              rotationOrderFromFields
                .filter((addr): addr is string => typeof addr === 'string' && addr !== '0x0')
                .map(async (address) => {
                  try {
                    const memberField = await readDynamicFieldObject(membersTableId, {
                      type: 'address',
                      value: address,
                    });

                    // Only a confirmed missing record lands here; a failed
                    // read throws.
                    if (!memberField.data?.content || !('fields' in memberField.data.content)) {
                      return null;
                    }

                    const memberWrapper = memberField.data.content.fields as {
                      value?: {
                        fields?: {
                          deposit_paid?: boolean;
                          last_contribution?: string | number;
                          status?: string | number;
                        };
                      };
                    };

                    const memberData = memberWrapper.value?.fields;
                    const rawStatus = memberData?.status;
                    const statusRaw = typeof rawStatus === 'string'
                      ? parseInt(rawStatus, 10)
                      : typeof rawStatus === 'number'
                        ? rawStatus
                        : null;

                    return {
                      address,
                      depositPaid: Boolean(memberData?.deposit_paid),
                      lastContributionRaw: parseU64Like(memberData?.last_contribution),
                      statusRaw
                    };
                  } catch (error) {
                    // An unread record is not an inactive member: the status
                    // as a whole is unreadable, not a smaller round.
                    console.warn('[ContributionStatus] Failed to read member contribution snapshot:', { address, error });
                    throw error;
                  }
                })
            );

            const activeSnapshots = memberSnapshots.filter((snapshot): snapshot is NonNullable<typeof snapshot> => {
              if (!snapshot || !snapshot.depositPaid) return false;
              if (snapshot.statusRaw !== null) {
                return snapshot.statusRaw === 0;
              }
              const fallbackMember = membersMap.get(snapshot.address);
              return fallbackMember?.status === 'active';
            });

            determinedActiveMembersInRotation = activeSnapshots.map(snapshot => snapshot.address);

            activeSnapshots.forEach((snapshot) => {
              if (snapshot.address === memberAtCurrentPosition) {
                return;
              }
              if (snapshot.lastContributionRaw > 0n) {
                uniqueContributors.add(snapshot.address);
              }
            });
          } else {
            determinedActiveMembersInRotation = rotationOrderFromFields.filter(addr => {
              if (addr && addr !== '0x0') {
                const memberDetail = membersMap.get(addr);
                return memberDetail && memberDetail.status === 'active' && memberDetail.depositPaid;
              }
              return false;
            });

            determinedActiveMembersInRotation.forEach((address) => {
              if (address === memberAtCurrentPosition) {
                return;
              }
              const memberDetail = membersMap.get(address);
              if ((memberDetail?.lastContributionRaw || 0n) > 0n) {
                uniqueContributors.add(address);
              }
            });
          }

          console.log('[ContributionStatus] Active members from rotation_order:', determinedActiveMembersInRotation);
        }
      }

      // Fallback if rotation order processing didn't yield results but we have members
      if (determinedActiveMembersInRotation.length === 0 && members.length > 0) {
        determinedActiveMembersInRotation = members
          .filter(m => m.status === 'active' && m.depositPaid)
          .map(m => m.address);
        console.log('[ContributionStatus] Active members from members list (fallback):', determinedActiveMembersInRotation);

        determinedActiveMembersInRotation.forEach((address) => {
          if (address === memberAtCurrentPosition) {
            return;
          }
          const memberDetail = members.find((member) => member.address === address);
          if ((memberDetail?.lastContributionRaw || 0n) > 0n) {
            uniqueContributors.add(address);
          }
        });
      }
      
      if (determinedActiveMembersInRotation.length === 0 && circle.currentMembers > 0) {
        console.warn("[ContributionStatus] Could not determine active members in rotation. Payout trigger UI might be inaccurate.");
      }
      
      setContributionStatus({
        contributedMembers: uniqueContributors,
        activeMembersInRotation: determinedActiveMembersInRotation,
        currentCycle: currentCycleFromServer,
        totalActiveInRotation: determinedActiveMembersInRotation.length,
        currentPosition: currentPositionInRotation,
      });

    } catch (error) {
      console.error("[ContributionStatus] Error fetching contribution status:", error);
      // Cycle 0 hides the per-member marks; the progress card says the read
      // failed rather than "No contributions yet".
      setContributionStatus({ contributedMembers: new Set(), activeMembersInRotation: [], currentCycle: 0, totalActiveInRotation: 0, currentPosition: null });
      setContributionStatusError(true);
    } finally {
      setLoadingContributions(false);
    }
  }, [circle, members]);

  useEffect(() => {
    if (circle && circle.isActive && members.length > 0) {
      fetchContributionStatus();
    }
  }, [circle, members, fetchContributionStatus]); // Ensure members is a dependency too

  const fetchRecoveryStatus = useCallback(async () => {
    if (!id) {
      setRecoveryStatus(null);
      setRecoveryStopped(null);
      return;
    }

    setLoadingRecoveryStatus(true);
    setRecoveryStatusError(false);
    try {
      const client = getReadingSuiClient();
      const dynamicFields = await listDynamicFields(id as string);
      const configFields = await getCircleConfigFieldsFromDynamicFields(client, dynamicFields);
      setRecoveryStatus(parseRecoveryStatus(configFields));
      setRecoveryStopped(isRecoveryStopped(parseRecoveryStateValue(configFields)));
      setMigrationLedger(await getMigrationLedgerFromDynamicFields(client, dynamicFields));
      setRecoveryStatusError(false);
    } catch (error) {
      logSuiReadError('Failed to refresh recovery status:', error);
      // Record the failure. Previously this branch left state untouched, so a
      // failed read was permanently indistinguishable from a loaded circle
      // with auto-release off.
      setRecoveryStatusError(true);
    } finally {
      setLoadingRecoveryStatus(false);
    }
  }, [id]);

  const fetchRecoveryExecutionState = useCallback(async (packageIdOverride?: string) => {
    if (!id) {
      setRecoveryExecution(null);
      setRecoveryDepositRefunds([]);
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
        setRecoveryDepositRefunds([]);
        return;
      }

      if (!circlePackageId) {
        setCirclePackageId(resolvedPackageId);
      }

      const client = getReadingSuiClient();
      const detail = await loadRecoveryExecutionDetail({
        client,
        packageId: resolvedPackageId,
        circleId: id as string,
      });
      setRecoveryExecution(detail?.status ?? null);
      setRecoveryDepositRefunds(detail?.depositRefunds ?? []);
    } catch (error) {
      logSuiReadError('Failed to refresh recovery execution state:', error);
    } finally {
      setLoadingRecoveryExecution(false);
    }
  }, [circlePackageId, id]);

  useEffect(() => {
    if (!id || !userAddress) {
      return;
    }

    void fetchRecoveryStatus();
    void fetchRecoveryExecutionState();
    // Recovery is a slow-moving safety status (liveness/grace windows are hours),
    // not a live feed — poll gently and skip while the tab is backgrounded. The
    // old 15s cadence was a top contributor to RPC rate-limit cooldowns.
    //
    // Polling is the only way to hear about it: no configured endpoint serves
    // event subscriptions (publicnode closes the socket on the first
    // `suix_subscribeEvent`, blockvision refuses WebSockets). The
    // EmergencyStop/Recovery subscription that used to sit beside this poll
    // never delivered an event; its timeout, 30s after every page load,
    // benched publicnode for every read and left the round panel on
    // "couldn't reach the network" after a Resume Cycle (2026-10-06).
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
    if (isEditingRecoveryDelegate) {
      return;
    }

    setRecoveryDelegateDraft(recoveryStatus?.nextInCommand ?? '');
  }, [isEditingRecoveryDelegate, recoveryStatus?.nextInCommand]);

  const postRecoveryAction = async (
    action: 'proposeEmergencyStop' | 'voteEmergencyStop' | 'executeRecovery' | 'triggerAutoRelease' | 'completeCircle',
    extraBody: Record<string, unknown>,
    messages: { loading: string; success: string },
  ) => {
    if (!circle || !account) {
      toast.error('Circle or account information is unavailable.');
      return false;
    }

    setIsSubmittingRecoveryAction(true);
    const toastId = `recovery-${action}`;

    try {
      toast.loading(messages.loading, { id: toastId });
      const zkLoginClient = ZkLoginClient.getInstance();
      let digest: string | undefined;

      switch (action) {
        case 'proposeEmergencyStop':
          ({ digest } = await zkLoginClient.proposeEmergencyStop(account, {
            circleId: circle.id,
            network: getCurrentNetwork(),
          }));
          break;
        case 'voteEmergencyStop':
          ({ digest } = await zkLoginClient.voteEmergencyStop(account, {
            circleId: circle.id,
            yesVote: Boolean(extraBody.yesVote),
            network: getCurrentNetwork(),
          }));
          break;
        // No default coin type: callers pass the one resolveRecoveryCoinType
        // read from the wallet, and the builders refuse an empty one. The
        // display default (the network's USDC) used to stand in here even
        // when the wallet held another coin or could not be read.
        case 'executeRecovery':
          ({ digest } = await zkLoginClient.executeRecovery(account, {
            circleId: circle.id,
            walletId: String(extraBody.walletId || ''),
            stablecoinType: String(extraBody.stablecoinType || ''),
            network: getCurrentNetwork(),
          }));
          break;
        case 'triggerAutoRelease':
          ({ digest } = await zkLoginClient.triggerAutoRelease(account, {
            circleId: circle.id,
            walletId: String(extraBody.walletId || ''),
            stablecoinType: String(extraBody.stablecoinType || ''),
            network: getCurrentNetwork(),
          }));
          break;
        // The planned close: complete_circle + refund_asset<T> in one
        // transaction (src/lib/v11-circle-tx.ts), every deposit in the
        // circle's coin back to its member.
        case 'completeCircle':
          ({ digest } = await zkLoginClient.completeCircle(account, {
            circleId: circle.id,
            walletId: String(extraBody.walletId || ''),
            stablecoinType: String(extraBody.stablecoinType || ''),
            network: getCurrentNetwork(),
          }));
          break;
        default:
          throw new Error(`Unsupported recovery action: ${action}`);
      }

      toast.success(messages.success, { id: toastId });
      // Re-read only once the node we read from has the transaction, or the
      // panel shows the state from before it (the vote count unchanged, the
      // Execute button still there).
      await waitForTxIndexed(getReadingSuiClient(), digest);
      await Promise.all([
        fetchCircleDetails(),
        fetchRecoveryStatus(),
        fetchRecoveryExecutionState(circlePackageId || undefined),
      ]);
      return true;
    } catch (error) {
      console.error(`Recovery action ${action} failed:`, error);
      const parsedError = parseMoveError(error instanceof Error ? error.message : String(error));
      toast.error(parsedError.message, { id: toastId });

      if (error instanceof ZkLoginError && error.requireRelogin) {
        router.push('/');
      }

      return false;
    } finally {
      setIsSubmittingRecoveryAction(false);
    }
  };

  const handleProposeEmergencyStop = () => {
    if (!circle) return;

    setConfirmationModal({
      isOpen: true,
      title: 'Call a stop vote?',
      message: (
        <div className="space-y-3">
          <p>
            Every member who is active now can vote yes or no, once, within seven days. If a majority votes yes, any
            member can then stop the circle.
          </p>
          <p className="rounded-[16px] border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            Use this only if something has gone badly wrong. {STOP_REFUND_LINE}
          </p>
        </div>
      ),
      onConfirm: async () => {
        await postRecoveryAction(
          'proposeEmergencyStop',
          {},
          {
            loading: 'Calling the stop vote…',
            success: 'The stop vote is open.',
          },
        );
      },
      confirmText: 'Call the vote',
      cancelText: 'Cancel',
      confirmButtonVariant: 'danger',
    });
  };

  const handleVoteEmergencyStop = (yesVote: boolean) => {
    setConfirmationModal({
      isOpen: true,
      title: `Vote ${yesVote ? 'yes' : 'no'} in the stop vote?`,
      message: (
        <div className="space-y-3">
          <p>
            You&apos;re voting {yesVote ? 'yes' : 'no'} on stopping this circle.
          </p>
          <p className="text-sm text-slate-600">
            You can&apos;t change your vote afterwards.
          </p>
        </div>
      ),
      onConfirm: async () => {
        await postRecoveryAction(
          'voteEmergencyStop',
          { yesVote },
          {
            loading: yesVote ? 'Submitting approval vote...' : 'Submitting rejection vote...',
            success: yesVote ? 'Approval vote recorded.' : 'Rejection vote recorded.',
          },
        );
      },
      confirmText: yesVote ? 'Vote yes' : 'Vote no',
      cancelText: 'Cancel',
      confirmButtonVariant: yesVote ? 'warning' : 'primary',
    });
  };

  const handleExecuteRecovery = async () => {
    if (!circle?.custody?.walletId) {
      toast.error("The circle's wallet couldn't be loaded. Refresh and try again.");
      return;
    }
    const recoveryWalletId = circle.custody.walletId;

    // Same rule as the circle page (recovery-coin-type.ts): the coin the
    // wallet holds, the network's USDC when it holds no stablecoin, and no
    // transaction at all when the wallet could not be read.
    let recoveryCoinType: string;
    try {
      ({ coinType: recoveryCoinType } = await resolveRecoveryCoinType(
        getReadingSuiClient(),
        recoveryWalletId,
        getCurrentCoinTypes().USDC,
      ));
    } catch (error) {
      console.error('Recovery coin type unavailable:', error);
      toast.error(recoveryCoinTypeErrorMessage(error));
      return;
    }

    setConfirmationModal({
      isOpen: true,
      title: 'Stop the circle now?',
      message: (
        <div className="space-y-3">
          <p>
            The stop vote passed. {STOP_REFUND_LINE}
          </p>
          <p className="rounded-[16px] border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            This can&apos;t be undone.
          </p>
        </div>
      ),
      onConfirm: async () => {
        await postRecoveryAction(
          'executeRecovery',
          { walletId: recoveryWalletId, stablecoinType: recoveryCoinType },
          {
            loading: 'Stopping the circle…',
            success: 'The circle has stopped. Security deposits have been returned.',
          },
        );
      },
      confirmText: 'Stop the circle',
      cancelText: 'Cancel',
      confirmButtonVariant: 'danger',
    });
  };

  // The planned close. Shown only on a circle paused at the end of a lap
  // (the contract refuses otherwise: 57 not paused, 95 a round is open) and
  // only once the package carrying complete_circle is live on this network
  // (NEXT_PUBLIC_CIRCLE_WIND_DOWN_ENABLED). Chains refund_asset<T> for the
  // circle's coin, so every recorded deposit goes back to its member in the
  // same transaction; nothing else moves.
  const handleCompleteCircle = async () => {
    if (!circle?.custody?.walletId) {
      toast.error("The circle's wallet couldn't be loaded. Refresh and try again.");
      return;
    }
    const closeWalletId = circle.custody.walletId;

    let closeCoinType: string;
    try {
      ({ coinType: closeCoinType } = await resolveRecoveryCoinType(
        getReadingSuiClient(),
        closeWalletId,
        getCurrentCoinTypes().USDC,
      ));
    } catch (error) {
      console.error('Close coin type unavailable:', error);
      toast.error(recoveryCoinTypeErrorMessage(error));
      return;
    }

    setConfirmationModal({
      isOpen: true,
      title: 'Close the circle',
      message: (
        <div className="space-y-3">
          <p>
            This ends the circle for good. Every member gets their own security deposit back in the
            same transaction, and no new round can be opened.
          </p>
          <p className="rounded-[16px] border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
            If the group wants another lap instead, choose Start the next lap. Closing cannot be undone.
          </p>
        </div>
      ),
      onConfirm: async () => {
        await postRecoveryAction(
          'completeCircle',
          { walletId: closeWalletId, stablecoinType: closeCoinType },
          {
            loading: 'Closing the circle and sending the deposits back...',
            success: 'Circle closed. Every security deposit is on its way back to its member.',
          },
        );
      },
      confirmText: 'Close the circle',
      cancelText: 'Keep it open',
      confirmButtonVariant: 'danger',
    });
  };

  const submitRecoveryDelegateUpdate = async (nextInCommand: string) => {
    if (!circle || !account) {
      toast.error('Circle or account information is unavailable.');
      return false;
    }

    setIsUpdatingRecoveryDelegate(true);
    const toastId = 'update-recovery-delegate';

    try {
      toast.loading('Saving your delegate…', { id: toastId });

      const zkLoginClient = ZkLoginClient.getInstance();
      const { digest } = await zkLoginClient.updateNextInCommand(account, {
        circleId: circle.id,
        nextInCommand,
        network: getCurrentNetwork(),
      });

      toast.success('Delegate saved.', { id: toastId });

      setRecoveryStatus((previous) => previous
        ? { ...previous, nextInCommand }
        : previous);
      setIsEditingRecoveryDelegate(false);
      // A read that beats the indexer would put the previous delegate back.
      await waitForTxIndexed(getReadingSuiClient(), digest);
      await Promise.all([
        fetchCircleDetails(),
        fetchRecoveryStatus(),
      ]);
      return true;
    } catch (error) {
      console.error('Failed to update next in command:', error);
      const errorMessage = error instanceof Error ? error.message : String(error);
      const parsedError = errorMessage.includes('MoveAbort(')
        ? parseMoveError(errorMessage)
        : { code: 0, message: errorMessage };
      toast.error(parsedError.message, { id: toastId });

      if (error instanceof ZkLoginError && error.requireRelogin) {
        router.push('/');
      }

      return false;
    } finally {
      setIsUpdatingRecoveryDelegate(false);
    }
  };

  const handleUpdateRecoveryDelegate = () => {
    if (!circle) {
      return;
    }

    const validationError = getRecoveryDelegateValidationError({
      value: recoveryDelegateDraft,
      adminAddress: circle.admin,
      // A delegate is only mandatory where the contract makes it mandatory:
      // activate_circle enforces one solely when auto-release is enabled.
      required: recoveryStatus?.autoReleaseEnabled === true,
    });
    if (validationError) {
      toast.error(plainDelegateProblem(recoveryDelegateDraft));
      return;
    }

    const normalizedNextInCommand = normalizeRecoveryDelegateAddress(recoveryDelegateDraft);
    if (!normalizedNextInCommand) {
      toast.error('Choose a member of the circle as your delegate.');
      return;
    }

    setConfirmationModal({
      isOpen: true,
      title: 'Change your delegate',
      message: (
        <div className="space-y-3">
          <p>
            Your delegate is the member who can stop the circle and give everyone their security
            deposit back if you&apos;re away.
          </p>
          <div className="rounded-[16px] border border-stone-200 bg-stone-50 p-3 text-sm text-slate-700">
            <p className="font-medium text-slate-900">New delegate</p>
            <p className="mt-2">{memberLabel(normalizedNextInCommand).primary}</p>
            <p className="mt-1 break-all font-mono text-xs text-slate-500">{normalizedNextInCommand}</p>
            <p className="mt-2">
              If your away period runs out, they get the first 24 hours to act. After that, any other member can.
            </p>
          </div>
          <p className="rounded-[16px] border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            You can change this only while no stop vote is open and the circle hasn&apos;t been stopped.
          </p>
        </div>
      ),
      onConfirm: async () => {
        await submitRecoveryDelegateUpdate(normalizedNextInCommand);
      },
      confirmText: 'Save Delegate',
      cancelText: 'Cancel',
      confirmButtonVariant: 'primary',
    });
  };

  const paidDepositMembers = useMemo(
    () => members.filter((member) => member.depositPaid),
    [members],
  );
  const eligibleRecoveryDelegateMembers = useMemo(
    () => members.filter((member) =>
      member.status === 'active'
      && normalizeAddress(member.address) !== normalizeAddress(circle?.admin),
    ),
    [circle?.admin, members],
  );

  const now = Date.now();
  const recoveryProposal = recoveryStatus?.proposal ?? null;
  const recoveryProposalUi = recoveryProposal
    ? getRecoveryProposalUiState({
        proposal: recoveryProposal,
        userAddress,
        now,
      })
    : null;
  const recoveryEligibleVoterCount = recoveryProposalUi?.eligibleVoterCount ?? 0;
  const recoveryVoteCount = recoveryProposalUi?.voteCount ?? 0;
  const recoveryProposalPassed = recoveryProposalUi?.isPassed ?? false;
  const recoveryProposalFailed = recoveryProposalUi?.isFailed ?? false;
  const recoveryDeadlinePassed = recoveryProposalUi?.isDeadlinePassed ?? false;
  const currentUserVote = recoveryProposalUi?.currentUserVote ?? null;
  const canCurrentUserVote = recoveryProposalUi?.canVote ?? false;
  const recoveryVoteProgress = recoveryProposalUi?.progressPercent ?? 0;
  // The phone shortcut tile for the safety section (manage-page-copy.ts).
  useEffect(() => {
    if (typeof id !== 'string' || recoveryStopped !== true) {
      setCompletionRecord(null);
      return;
    }
    let cancelled = false;
    readCircleCompletion(getReadingSuiClient(), id)
      .then((record) => {
        if (!cancelled) setCompletionRecord(record);
      })
      .catch((error) => {
        // Unread: the page keeps the plain "stopped" wording, which is true
        // of a close too.
        console.error('Manage - close record unreadable:', error);
        if (!cancelled) setCompletionRecord(null);
      });
    return () => {
      cancelled = true;
    };
  }, [id, recoveryStopped]);

  const safetyTileCopy = safetyTile({
    closedByOrganizer: completionRecord !== null,
    statusKnown: recoveryStatus !== null,
    loadError: recoveryStatusError,
    rawState: recoveryStatus?.rawState ?? null,
    proposal:
      recoveryProposal && recoveryProposalUi
        ? {
            yesVotes: recoveryProposal.yesVotes,
            majorityThreshold: recoveryProposal.majorityThreshold,
            phase: recoveryProposalUi.phase,
          }
        : null,
  });
  const recoveryStablecoinMeta = resolveStablecoinMetadata(
    circle?.custody?.stablecoinCoinType || circle?.custody?.stablecoinType || null,
  );
  const configuredRecoveryDelegate = normalizeRecoveryDelegateAddress(recoveryStatus?.nextInCommand ?? null);
  const recoveryDelegateMember = configuredRecoveryDelegate
    ? members.find((member) => normalizeAddress(member.address) === configuredRecoveryDelegate) ?? null
    : null;
  const recoveryDelegateIsEligibleActiveMember = Boolean(
    recoveryDelegateMember && recoveryDelegateMember.status === 'active',
  );
  const autoReleaseUi = getRecoveryAutoReleaseUiState({
    recoveryStatus,
    adminAddress: circle?.admin,
    userAddress,
    viewerIsEligibleActiveMember: false,
    delegateIsEligibleActiveMember: recoveryDelegateIsEligibleActiveMember,
    now,
  });
  // The member list is read with the circle, so an empty list means "not read
  // yet": only then is a delegate missing from it unknown rather than gone.
  const awayDelegate = awayDelegateState(autoReleaseUi.delegateStatus, members.length > 0);
  const autoReleaseRemainingMs = autoReleaseUi.remainingMs;
  const autoReleaseReady = autoReleaseUi.ready;
  // Single source of truth for the admin-liveness card's wording. `statusKnown`
  // is what stops an unread snapshot from being reported as a settled state —
  // see getRecoveryDelegateCardCopy for why that mattered more after the fix
  // than before it.
  const recoveryStatusKnown = recoveryStatus !== null;
  const delegateCopy = getRecoveryDelegateCardCopy({
    statusKnown: recoveryStatusKnown,
    loadError: recoveryStatusError,
    autoReleaseEnabled: autoReleaseUi.enabled,
    delegateStatus: autoReleaseUi.delegateStatus,
    authorityMode: autoReleaseUi.authorityMode,
    circleIsActive: Boolean(circle?.isActive),
  });
  const canExecuteRecovery = Boolean(
    recoveryProposalPassed
      && recoveryStatus
      && recoveryStatus.rawState !== 2
      && recoveryStatus.rawState !== 3,
  );
  const canManageRecoveryDelegate = Boolean(
    recoveryStatus?.autoReleaseEnabled && recoveryStatus.rawState === 0,
  );
  const recoveryDelegateValidationError = getRecoveryDelegateValidationError({
    value: recoveryDelegateDraft,
    adminAddress: circle?.admin,
    required: recoveryStatus?.autoReleaseEnabled === true,
  });
  const normalizedRecoveryDelegateDraft = normalizeRecoveryDelegateAddress(recoveryDelegateDraft);
  const recoveryDelegateDraftIsEligibleMember = Boolean(
    normalizedRecoveryDelegateDraft
    && eligibleRecoveryDelegateMembers.some(
      (member) => normalizeAddress(member.address) === normalizedRecoveryDelegateDraft,
    ),
  );
  const showIneligibleRecoveryDelegateOption = Boolean(
    normalizedRecoveryDelegateDraft && !recoveryDelegateDraftIsEligibleMember,
  );
  const hasRecoveryDelegateDraftChanges =
    (normalizedRecoveryDelegateDraft ?? null) !== (autoReleaseUi.configuredDelegate ?? null);
  const recoveryDelegateFormDisabledReason =
    // `!recoveryStatus?.autoReleaseEnabled` is also true while the snapshot is
    // still null, so this used to assert "not configured at creation" about a
    // circle it had not read yet. Check that the status is known first.
    !recoveryStatus
      ? delegateCopy.delegateHint
      : !recoveryStatus.autoReleaseEnabled
        ? 'This circle was set up without a delegate, and that can’t be changed.'
        : recoveryStatus.rawState !== 0
          ? 'The delegate can’t be changed while a stop vote is open or after the circle has stopped.'
          : null;
  // "Choose a delegate first": before Start, whenever the away-period
  // protection is on and the circle has no delegate the contract accepts.
  const delegateStartStep = startDelegateStep({
    circleIsActive: Boolean(circle?.isActive),
    settingsKnown: recoveryStatusKnown,
    awayProtectionOn: recoveryStatus?.autoReleaseEnabled === true,
    configuredDelegate: recoveryStatus?.nextInCommand ?? null,
    organizerAddress: circle?.admin,
    choosableMemberAddresses: eligibleRecoveryDelegateMembers.map((member) => member.address),
  });
  // The same inputs, plus whether the away settings could be read at all.
  const delegateStartGate = startDelegateGate({
    circleIsActive: Boolean(circle?.isActive),
    settingsKnown: recoveryStatusKnown,
    awayProtectionOn: recoveryStatus?.autoReleaseEnabled === true,
    configuredDelegate: recoveryStatus?.nextInCommand ?? null,
    organizerAddress: circle?.admin,
    choosableMemberAddresses: eligibleRecoveryDelegateMembers.map((member) => member.address),
    loading: loadingRecoveryStatus,
    // A config that read without a recovery state is held like a failed read.
    readFailed: recoveryStatusError || (recoveryStatusKnown && recoveryStopped === null),
  });
  // The one line under a greyed Start (start-blocked-reason.ts), from the
  // same values canActivate checks; the tooltip keeps its lists of names.
  const startBlockedLine =
    circle && !circle.isActive && !canActivate
      ? startBlockedReason({
          checking: loadingRecoveryStatus,
          unread: recoveryStatusError || !recoveryStatus || recoveryStopped === null,
          delegateBoxShown:
            delegateStartGate.kind === 'unread' || (delegateStartGate.kind === 'step' && Boolean(delegateStartStep)),
          currentMembers: circle.currentMembers,
          delegateMissing:
            recoveryStatus?.autoReleaseEnabled === true &&
            !members.some(
              (member) =>
                member.status === 'active' &&
                normalizeAddress(member.address) ===
                  normalizeRecoveryDelegateAddress(recoveryStatus.nextInCommand ?? null) &&
                normalizeAddress(member.address) !== normalizeAddress(circle.admin),
            ),
          allDepositsPaid: allDepositsPaid === true,
          rotationSet: isRotationOrderSet(members),
          migration: !migrationRatification
            ? 'settled'
            : !migrationRatification.isRatified
              ? 'pending'
              : !migrationRatification.matchesRotation
                ? 'order-changed'
                : 'settled',
        })
      : null;
  const followDelegateStartStep = (step: StartDelegateStep) => {
    if (step.action.kind === 'members') {
      scrollToManageSection('members');
      return;
    }
    setIsEditingRecoveryDelegate(true);
    // The picker sits well below the section's top on a phone: bring the
    // picker itself into view once it has rendered, not the section.
    window.setTimeout(() => {
      const picker = document.getElementById('manage-recovery-delegate');
      if (!picker) {
        scrollToManageSection('recovery');
        return;
      }
      picker.scrollIntoView({ behavior: 'smooth', block: 'center' });
      picker.focus({ preventScroll: true });
    }, 150);
  };
  // "What's next" (organizer-next-step.ts): the organizer's one next action,
  // from the same values Start's checks and the round panel already use.
  // Unread values stay unread there: never "done", never "nothing waiting".
  const organizerNextPlan = circle
    ? organizerPlan({
        circleIsActive: circle.isActive,
        stopped: recoveryStopped,
        settingsLoading: loadingRecoveryStatus,
        settingsReadFailed: recoveryStatusError,
        currentMembers: circle.currentMembers,
        maxMembers: circle.maxMembers,
        pendingRequests: pendingRequestsError
          ? 'failed'
          : !pendingRequestsChecked
            ? 'checking'
            : pendingRequests.length,
        rotationSet: isRotationOrderSet(members),
        allDepositsPaid: allDepositsPaid === true,
        depositsPaid: paidDepositMembers.length,
        delegate:
          delegateStartGate.kind === 'unread'
            ? {
                kind: 'unread',
                title: DELEGATE_SETTINGS_UNREAD.title,
                body: DELEGATE_SETTINGS_UNREAD.body,
                retryLabel: DELEGATE_SETTINGS_UNREAD.retryLabel,
              }
            : delegateStartGate.kind === 'checking'
              ? { kind: 'checking', text: DELEGATE_SETTINGS_UNREAD.checking }
              : delegateStartGate.kind === 'step' && delegateStartStep
                ? {
                    kind: 'step',
                    title: delegateStartStep.title,
                    body: delegateStartStep.body,
                    actionLabel: delegateStartStep.action.label,
                  }
                : { kind: 'not-needed' },
        delegateRequired: recoveryStatus?.autoReleaseEnabled === true,
        startHeldReason: startBlockedLine,
        canStart: canActivate,
        pausedAfterLap: circle.paused,
        round: panelRound ? { stage: panelRound.stage, roundNo: panelRoundNo } : null,
        closeAvailable: isCircleWindDownEnabled(),
        closedByOrganizer: completionRecord !== null,
      })
    : null;
  // Each "What's next" button goes to the control that does the step, or
  // calls that control's own handler (Start keeps its confirmation).
  const handleOrganizerAction = (target: OrganizerActionTarget) => {
    switch (target) {
      case 'invite':
      case 'approvals':
      case 'members':
      case 'rounds':
      case 'lap':
        scrollToManageSection(target);
        return;
      case 'safety':
        scrollToManageSection('recovery');
        return;
      case 'retry-requests':
        void fetchPendingRequests();
        return;
      case 'retry-settings':
        void fetchRecoveryStatus();
        return;
      case 'delegate':
        if (delegateStartStep) followDelegateStartStep(delegateStartStep);
        return;
      case 'start':
        void handleActivateCircle();
        return;
      default:
        return;
    }
  };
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
      : `${formatTokenAmount(toDisplayAmount(rawAmount, decimals), decimals === 9 ? 4 : 2)} ${label}`;
  // The safety cards in full only when they matter: a vote open or passed,
  // the circle stopped or refunding, or the away period run out. Otherwise
  // one line, and a failed read says so (safety-disclosure.ts). Choosing a
  // delegate opens them, since the picker is inside.
  const manageSafetyView = safetyView({
    statusKnown: recoveryStatus !== null,
    readFailed: recoveryStatusError,
    rawState: recoveryStatus?.rawState ?? null,
    proposalPhase: recoveryProposal && recoveryProposalUi ? recoveryProposalUi.phase : null,
    refundsStarted: recoveryExecutionStarted,
    awayPeriodOver: autoReleaseReady,
  });
  const safetyCardsOpen = manageSafetyView.kind === 'full' || safetyExpanded || isEditingRecoveryDelegate;

  if (authLoading || !isAuthenticated || !account) {
    return null;
  }

  // Helper to get activation requirement message
  const getActivationRequirementMessage = () => {
    if (!circle) return "Circle data not loaded.";

    if (loadingRecoveryStatus) {
      return DELEGATE_SETTINGS_UNREAD.checking;
    }

    if (recoveryStatusError || !recoveryStatus) {
      return DELEGATE_SETTINGS_UNREAD.short;
    }
    
    if (circle.isActive) {
      return "This circle has already started.";
    }

    if (recoveryStopped === true) {
      return START_STOPPED_LINE;
    }
    if (recoveryStopped === null) {
      return DELEGATE_SETTINGS_UNREAD.short;
    }
    
    if (circle.currentMembers < 3) {
      return `You need at least 3 members to start (you have ${circle.currentMembers} now).`;
    }

    if (recoveryStatus.autoReleaseEnabled) {
      const normalizedConfiguredDelegate = normalizeRecoveryDelegateAddress(recoveryStatus.nextInCommand ?? null);
      const delegateIsEligibleMember = eligibleRecoveryDelegateMembers.some((member) =>
        normalizeAddress(member.address) === normalizedConfiguredDelegate,
      );

      if (!normalizedConfiguredDelegate) {
        return 'Choose a delegate before you start the circle.';
      }

      if (!delegateIsEligibleMember) {
        return (
          <div>
            <p>Your delegate must be a member of the circle, not you, before you start it.</p>
            {eligibleRecoveryDelegateMembers.length > 0 ? (
              <>
                <p className="mt-2 font-medium">Members you can choose:</p>
                <ul className="mt-1 list-disc ps-5 text-sm">
                  {eligibleRecoveryDelegateMembers.map((member) => (
                    <li key={member.address}>{memberText(member.address)}</li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="mt-2 text-sm">Approve members first, then choose one as your delegate.</p>
            )}
          </div>
        );
      }
    }
    
    if (!allDepositsPaid) {
      // Create a list of members who haven't paid their security deposit
      const unpaidMembers = members.filter(m => !m.depositPaid);
      
      return (
        <div>
          <p>Every member must pay their security deposit before you start.</p>
          <p className="mt-2 font-medium">Members missing security deposit:</p>
          <ul className="mt-1 list-disc ps-5 text-sm">
            {unpaidMembers.map(member => (
              <li key={member.address}>{memberText(member.address)}</li>
            ))}
          </ul>
        </div>
      );
    }
    
    if (!isRotationOrderSet(members)) {
      // Find members without rotation positions assigned
      const unpositionedMembers = members.filter(m => m.position === undefined);
      
      return (
        <div>
          <p>Set the rotation order for every member before you start.</p>
          {unpositionedMembers.length > 0 && (
            <>
              <p className="mt-2 font-medium">Members without position:</p>
              <ul className="mt-1 list-disc ps-5 text-sm">
                {unpositionedMembers.map(member => (
                  <li key={member.address}>{memberText(member.address)}</li>
                ))}
              </ul>
            </>
          )}
        </div>
      );
    }
    
    if (migrationRatification && !migrationRatification.matchesRotation) {
      return (
        <div>
          <p>
            The payout order changed after this circle&apos;s history was recorded.
            Members confirmed a different queue, so the record has to be made
            again with the order as it stands now.
          </p>
          <p className="mt-2 text-sm">
            Open Circle history above, start again, and members will be asked to
            confirm the new order.
          </p>
        </div>
      );
    }

    if (migrationRatification && !migrationRatification.isRatified) {
      return (
        <div>
          <p>
            Every member must confirm where this circle currently stands before it
            can start.
          </p>
          <p className="mt-2 font-medium">Still to confirm:</p>
          <ul className="mt-1 list-disc ps-5 text-sm">
            {migrationRatification.pending.map((address) => (
              <li key={address}>{memberText(address)}</li>
            ))}
          </ul>
          <p className="mt-2 text-sm">
            Each member confirms on their own contribute page: paying the security
            deposit counts as confirming, and anyone who already paid sees a
            &ldquo;Yes, this is right&rdquo; button there instead.
          </p>
        </div>
      );
    }

    return "Everything is ready. You can start the circle.";
  };

  // Add a function to resume the cycle
  /**
   * Resumes the circle into the next round.
   *
   * Runs the transaction directly rather than opening a second dialog. The
   * button that reaches here already confirms, with strictly more detail (it
   * spells out that deposits stay in place across laps — since package v7
   * `resume_cycle` no longer clears them); the dialog this used to chain only
   * restated it. Chaining was also what broke it: a dialog opened from inside
   * another dialog's confirm handler is closed again by the dialog that is
   * dismissing itself, so the transaction was never built and every circle
   * stayed stranded paused at the end of a round.
   */
  const handleResumeCycle = async () => {
    if (!circle || !circle.paused) return;

    const toastId = 'resume-cycle';
    try {
      toast.loading('Starting the next lap…', { id: toastId });

      if (!account) {
        toast.error('User account not available. Please log in again.', { id: toastId });
        return;
      }

      const { response, result } = await runSignedTx(() =>
        new ZkLoginClient().resumeCycle(account, circle.id));

      if (!response.ok) {
        console.error('Failed to resume cycle:', result);
        const errorDetail = parseMoveError(result.error || '');
        toast.error(errorDetail.message, { id: toastId });
        return;
      }

      setCircle(prevCircle => prevCircle ? { ...prevCircle, paused: false } : null);
      // runSignedTx waited for the node to index the resume, so this read
      // cannot put "paused" (and the Resume button) back.
      await fetchCircleDetails();

      toast.success('The next lap has started.', { id: toastId });
    } catch (error) {
      console.error('Error resuming cycle:', error);
      toast.error("Couldn't start the next lap.", { id: toastId });
    }
  };

  // ---------------------------------------------------------------------
  // Presentation. The page is a black stage (the circle, where it stands,
  // the one next step) over a paper body where each fact is shown once.
  // The class names below are kept for the safety cards, which are restyled
  // through them and otherwise left as they were.
  // ---------------------------------------------------------------------
  const sectionCardClass = 'scroll-mt-24 border-t border-paper-line py-8';
  const mutedPanelClass = 'py-3';
  const factGridClass = 'grid gap-x-8 divide-y divide-paper-line sm:grid-cols-2 sm:divide-y-0';
  const panelCardClass = 'rounded-2xl bg-white p-4 sm:p-6';
  const tableCardClass = 'overflow-hidden rounded-2xl border border-paper-line bg-white';
  const sectionTitleClass = 'text-[21px] font-semibold leading-tight tracking-tight text-soot';
  const sectionEyebrowClass = 'text-sm font-medium text-soot-2';
  const primaryActionClass = buttonClass({ tone: 'ink', size: 'sm' });
  const secondaryActionClass = buttonClass({ tone: 'quiet', size: 'sm' });
  const warningActionClass = buttonClass({ tone: 'ink', size: 'sm' });
  const dangerActionClass = buttonClass({ tone: 'danger', size: 'sm' });
  const subtleTagClass =
    'inline-flex items-center rounded-full bg-paper-sunk px-3 py-1.5 text-sm font-medium text-soot-2';
  const iconButtonClass =
    'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-soot-2 transition-colors hover:bg-paper-sunk hover:text-soot focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-gold disabled:cursor-not-allowed disabled:opacity-50';
  // One word for where the circle stands, everywhere on this page
  // (circle-lifecycle-label.ts): never "Inactive" for a circle that has not
  // started, is between laps, or was closed.
  const circleStatusLabel = circleLifecycleLabel({
    isActive: circle ? circle.isActive : null,
    pausedAfterCycle: circle ? circle.paused : null,
    currentCycle: circle ? circle.currentCycle : null,
    stopped: recoveryStopped,
    closedByOrganizer: completionRecord !== null,
    checking: !circle || (loadingRecoveryStatus && !recoveryStatusError),
  });
  const circleStatusTone: 'idle' | 'done' | 'attention' | 'danger' =
    circleStatusLabel === 'Active'
      ? 'done'
      : circleStatusLabel === 'Paused between laps'
        ? 'attention'
        : recoveryStopped === true && !completionRecord
          ? 'danger'
          : 'idle';

  // The list and the ring both go round in payout order.
  const membersInPayoutOrder = [...members].sort(
    (a, b) => (a.position ?? Number.MAX_SAFE_INTEGER) - (b.position ?? Number.MAX_SAFE_INTEGER),
  );
  const rotationIsSet = isRotationOrderSet(members);
  const circleRunning = Boolean(circle && circle.isActive && !circle.paused && recoveryStopped !== true);
  // Whose turn it is, from the circle's own pointer.
  const roundPointerKnown = circleRunning && !contributionStatusError && contributionStatus.currentCycle > 0;
  const currentRecipientAddress =
    roundPointerKnown && contributionStatus.currentPosition !== null && contributionStatus.currentPosition !== undefined
      ? contributionStatus.activeMembersInRotation[contributionStatus.currentPosition] ?? null
      : null;
  // Who has paid this round comes from the round panel, which reads the
  // round itself; the member records this page reads do not carry it. Null
  // until the panel has read a round: the rows then say nothing about it.
  // Only while that round is taking payments or waiting to be collected: a
  // finished or refunded round's list would read as the next round's.
  const roundTakingPayments =
    panelRound?.stage === 'in-progress' ||
    panelRound?.stage === 'stalled' ||
    panelRound?.stage === 'full-waiting-for-claim';
  const roundPaidAddresses: ReadonlySet<string> | null = panelRoundPaid && roundTakingPayments
    ? new Set(panelRoundPaid.map((address) => address.toLowerCase()))
    : null;
  const ringSeats: RingSeat[] = circle
    ? (() => {
        const seated = membersInPayoutOrder.filter((member) => member.status === 'active');
        const turnAt = currentRecipientAddress
          ? seated.findIndex((member) => member.address === currentRecipientAddress)
          : -1;
        const lapDone = circle.isActive && circle.paused && recoveryStopped !== true;
        const seats: RingSeat[] = seated.map((member, index) => ({
          id: member.address,
          name: seatName(member.address, {
            memberNames: memberNameMap,
            organizerAddress: circle.admin,
            viewerAddress: userAddress,
            viewerName: account?.name,
          }),
          turn: lapDone
            ? 'collected'
            : turnAt < 0
              ? 'upcoming'
              : index < turnAt
                ? 'collected'
                : index === turnAt
                  ? 'current'
                  : 'upcoming',
          paid:
            roundPaidAddresses && circleRunning && member.address !== currentRecipientAddress
              ? roundPaidAddresses.has(member.address.toLowerCase())
              : undefined,
          you: member.address === userAddress,
        }));
        if (circleNotStarted(circle) && recoveryStopped !== true) {
          for (let seat = seats.length; seat < Math.min(circle.maxMembers, 20); seat++) {
            seats.push({ id: `open-${seat}`, name: '', turn: 'open' });
          }
        }
        return seats;
      })()
    : [];
  const ringLabel = circle
    ? `${circle.name}: ${circle.currentMembers} of ${circle.maxMembers} members.${
        currentRecipientAddress ? ` This round's payout goes to ${memberLabel(currentRecipientAddress).primary}.` : ''
      }${circle.isActive && circle.paused ? ' Everyone has been paid once this lap.' : ''}`
    : '';

  // "Waiting for Paul and Esther": who the circle is waiting on when the next
  // step is not the organizer's. Only from values already read; nothing is
  // said when they were not.
  const nameForSentence = (address: string) =>
    userAddress && address.toLowerCase() === userAddress.toLowerCase() ? 'you' : memberLabel(address).primary;
  const nameList = (names: string[]) =>
    names.length <= 1
      ? names[0] ?? ''
      : names.length === 2
        ? `${names[0]} and ${names[1]}`
        : names.length === 3
          ? `${names[0]}, ${names[1]} and ${names[2]}`
          : `${names[0]}, ${names[1]} and ${names.length - 2} more`;
  const waitingOnLine: string | null = (() => {
    if (!circle || !organizerNextPlan || organizerNextPlan.next.tone !== 'waiting') return null;
    if (organizerNextPlan.next.key === 'deposits') {
      const unpaid = membersInPayoutOrder
        .filter((member) => member.status === 'active' && !member.depositPaid)
        .map((member) => nameForSentence(member.address))
        .sort((a, b) => (a === 'you' ? -1 : b === 'you' ? 1 : 0));
      return unpaid.length > 0 ? `Waiting for ${nameList(unpaid)} to pay the security deposit.` : null;
    }
    if (organizerNextPlan.next.key !== 'round' || !panelRound) return null;
    if (panelRound.stage === 'in-progress' && roundPaidAddresses && roundPointerKnown) {
      const unpaid = contributionStatus.activeMembersInRotation
        .filter((address) => address !== currentRecipientAddress && !roundPaidAddresses.has(address.toLowerCase()))
        .map(nameForSentence)
        .sort((a, b) => (a === 'you' ? -1 : b === 'you' ? 1 : 0));
      return unpaid.length > 0 ? `Waiting for ${nameList(unpaid)} to pay this round’s share.` : null;
    }
    if (panelRound.stage === 'full-waiting-for-claim' && panelRound.recipient) {
      const recipient = members.find(
        (member) => member.address.toLowerCase() === panelRound.recipient!.toLowerCase(),
      );
      if (!recipient || recipient.address === userAddress) return null;
      return `Waiting for ${memberLabel(recipient.address).primary} to collect the pot.`;
    }
    return null;
  })();

  // The second state on a member's row: this round. Nothing before Start,
  // between laps or after a stop: the stage already says where the circle
  // stands. Whose turn it is comes from the circle's pointer; who has paid
  // comes only from the round (roundPaidAddresses above).
  const memberRoundChip = (
    member: Member,
    state: { label: string; isRecipient: boolean },
  ): 'recipient' | 'paid' | 'unpaid' | 'other' | null => {
    if (!circle || recoveryStopped === true || circleNotStarted(circle) || circle.paused) return null;
    if (state.isRecipient) return 'recipient';
    if (state.label === 'Contributed' || state.label === 'Pending contribution') {
      if (!roundPaidAddresses) return null;
      return roundPaidAddresses.has(member.address.toLowerCase()) ? 'paid' : 'unpaid';
    }
    return 'other';
  };

  const openMore = (detailsId: string) => {
    const details = document.getElementById(detailsId);
    if (details instanceof HTMLDetailsElement) details.open = true;
  };
  const inviteLink = circle ? `${window.location.origin}/circle/${circle.id}/join` : '';
  const sheetMember = selectedMobileMember;
  const sheetMemberLabel = sheetMember ? memberLabel(sheetMember.address) : null;

  return (
    <>
      <Screen
        stage={
          <div className="sm:grid sm:grid-cols-[minmax(0,1fr)_13rem] sm:items-start sm:gap-10">
            <div className="min-w-0">
              <StageHeader
                back={{ href: '/dashboard', label: 'Dashboard' }}
                title={!loading && circle ? circle.name : 'Manage Circle'}
                status={
                  !loading && circle ? (
                    <Status onNight tone={circleStatusTone}>
                      {circleStatusLabel}
                    </Status>
                  ) : undefined
                }
              >
                {!loading && circle ? (
                  <p>
                    {tr('manage.header.eyebrow')} · {circle.currentMembers}/{circle.maxMembers} Members ·{' '}
                    <CurrencyDisplay
                      usd={circle.contributionAmountUsd}
                      coin="contribution"
                      sui={circle.contributionAmount}
                      currencyType={circle.currencyType}
                    />{' '}
                    each round
                  </p>
                ) : (
                  <p>{MANAGE_PAGE_INTRO}</p>
                )}
              </StageHeader>
              {!loading && circle && (
                <div className="mt-7">
                  {organizerNextPlan && userAddress && circle.admin === userAddress ? (
                    <OrganizerNextStepCard plan={organizerNextPlan} onAction={handleOrganizerAction} />
                  ) : null}
                  {waitingOnLine ? (
                    <p className="mt-4 flex items-start gap-2 text-[17px] leading-relaxed text-mist" data-testid="organizer-waiting-on">
                      <Clock aria-hidden className="mt-1 h-5 w-5 shrink-0 text-gold" />
                      <span>{waitingOnLine}</span>
                    </p>
                  ) : null}
                </div>
              )}
            </div>
            {!loading && circle && ringSeats.length > 0 ? (
              <div className="mt-8 flex items-center gap-5 sm:mt-1 sm:flex-col sm:items-stretch sm:gap-4">
                <RotationRing seats={ringSeats} label={ringLabel} tone="night" className="!w-36 shrink-0 sm:!w-full">
                  {circle.isActive && circle.paused && recoveryStopped !== true ? (
                    <RingAmount amount={`Lap ${circle.currentCycle}`} note="done" />
                  ) : circleNotStarted(circle) && recoveryStopped !== true ? (
                    <RingAmount amount={`${circle.currentMembers}/${circle.maxMembers}`} note="members" />
                  ) : circleRunning && panelRoundNo !== null ? (
                    <RingAmount amount={`Round ${panelRoundNo}`} />
                  ) : null}
                </RotationRing>
                <div className="min-w-0 sm:text-center">
                  <p className="text-[15px] text-mist-2">Next payout</p>
                  <p className="text-[17px] font-semibold leading-snug text-mist">{nextPayout?.headline}</p>
                  {nextPayout?.detail ? (
                    <p className="mt-1 text-sm leading-snug text-mist-2">{nextPayout.detail}</p>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>
        }
      >
            {loading ? (
              <ManageCircleSkeleton />
            ) : circle ? (
              <div className="[&>*:first-child]:border-t-0 [&>*:first-child]:pt-0">
                {/* One slim jump bar: the page's stops, each said once. */}
                <nav aria-label={tr('manage.jump.eyebrow')} className="-mx-5 pb-6 sm:mx-0">
                  <div className="flex gap-2 overflow-x-auto px-5 pb-1 [scrollbar-width:none] sm:flex-wrap sm:px-0 [&::-webkit-scrollbar]:hidden">
                    {circle.paused && (
                      <JumpChip onClick={() => scrollToManageSection('lap')}>Next lap</JumpChip>
                    )}
                    <JumpChip onClick={() => scrollToManageSection('members')}>
                      People · {circle.currentMembers}/{circle.maxMembers}
                    </JumpChip>
                    <JumpChip
                      onClick={() =>
                        scrollToManageSection(
                          pendingRequests.length > 0 || pendingRequestsError ? 'approvals' : 'invite',
                        )
                      }
                    >
                      {pendingRequestsError
                        ? "Requests · Couldn't load"
                        : pendingRequests.length > 0
                          ? `Requests · ${pendingRequests.length}`
                          : 'Invite'}
                    </JumpChip>
                    <JumpChip onClick={() => scrollToManageSection(circle.isActive ? 'rounds' : 'actions')}>
                      {circle.isActive ? 'Payout flow' : recoveryStopped === true ? 'No longer running' : 'Before you start'}
                    </JumpChip>
                    <JumpChip onClick={() => scrollToManageSection('recovery')}>
                      {safetyTileCopy.eyebrow}: {safetyTileCopy.title}
                    </JumpChip>
                    <JumpChip
                      onClick={() => {
                        openMore('manage-more-details');
                        scrollToManageSection('overview');
                      }}
                    >
                      Circle details
                    </JumpChip>
                    <JumpChip
                      onClick={() => {
                        openMore('manage-more-coin');
                        scrollToManageSection('tools');
                      }}
                    >
                      {ADVANCED_TILE.title}
                    </JumpChip>
                  </div>
                </nav>

                {/* Add the paused status banner */}
                {circle.paused && (
                  <div
                    className={sectionCardClass}
                    ref={(element) => setManageSectionRef('lap', element)}
                  >
                    <SectionHead
                      title="Everyone has been paid once"
                      action={
                        <button
                          onClick={() => void fetchCircleDetails()}
                          className={iconButtonClass}
                          aria-label="Refresh"
                        >
                          <RefreshCw className="h-5 w-5" aria-hidden />
                        </button>
                      }
                    />
                    <p className="max-w-prose text-base leading-relaxed text-soot-2">
                      Every member has collected once in lap {circle.currentCycle}, so the circle is paused. As the organizer, you can:
                    </p>
                    <ul className="mt-3 list-disc space-y-1.5 ps-5 text-base leading-relaxed text-soot">
                      <li>Change the payout order for the next lap</li>
                      <li>Approve waiting members so they get a seat in the next rotation</li>
                      <li>Start the next lap</li>
                      {isCircleWindDownEnabled() && coinTerms && (
                        <li>Close the circle to end it and send every security deposit back</li>
                      )}
                    </ul>
                    <div className="mt-5">
                      <Notice tone="info">
                        Security deposits stay in place between laps. Starting the next lap begins again from the top of
                        the rotation order; members keep their existing deposit and are not asked to pay it again.
                      </Notice>
                    </div>
                    <div className="mt-5 flex flex-col gap-3 sm:flex-row">
                        <button
                          onClick={() => {
                            setConfirmationModal({
                              isOpen: true,
                              title: 'Start the next lap',
                              message: (
                                <div>
                                  <p className="mb-2">Start the next lap now?</p>
                                  <p className="text-amber-600 font-medium">The next lap starts with the first member in the payout order. Security deposits stay in place, so members are not asked to pay them again; only members admitted while the circle was paused still owe theirs.</p>
                                </div>
                              ),
                              onConfirm: () => handleResumeCycle(), // Use the existing handleResumeCycle function
                              confirmText: 'Start the next lap',
                              cancelText: 'Cancel',
                              confirmButtonVariant: 'warning',
                            });
                          }}
                          className={`${buttonClass({ tone: 'ink' })} w-full sm:w-auto`}
                        >
                          <CheckCircle className="mr-2 h-4 w-4" />
                          Start the next lap
                        </button>
                        {isCircleWindDownEnabled() && coinTerms && (
                          <button
                            type="button"
                            onClick={() => void handleCompleteCircle()}
                            disabled={isSubmittingRecoveryAction}
                            className={`${buttonClass({ tone: 'quiet' })} w-full sm:w-auto`}
                          >
                            {isSubmittingRecoveryAction ? 'Closing...' : 'Close the circle'}
                          </button>
                        )}
                    </div>
                  </div>
                )}

                {!circle.isActive && !circle.paused && paidDepositMembers.length > 0 && (
                  <div className={sectionCardClass}>
                    <Notice
                      tone="info"
                      title="Deposit Management"
                      action={
                        <button
                          onClick={() => void fetchCircleDetails()}
                          className={secondaryActionClass}
                        >
                          <RefreshCw className="h-4 w-4" aria-hidden />
                          Refresh
                        </button>
                      }
                    >
                      <p>
                          This circle is inactive. Manage individual member actions from the Members table.
                      </p>
                    </Notice>
                  </div>
                )}

                {/* Members Management */}
                <div className={sectionCardClass} ref={(element) => setManageSectionRef('members', element)}>
                  <SectionHead
                    title="People"
                    count={`${circle.currentMembers}/${circle.maxMembers}`}
                    action={
                      <div className="flex flex-wrap items-center gap-1">
                        {circle.isActive && (
                          <button
                            type="button"
                            onClick={() => fetchContributionStatus()}
                            disabled={loadingContributions}
                            className={iconButtonClass}
                            aria-label="Refresh contribution status"
                          >
                            <RefreshCw className={`h-5 w-5 ${loadingContributions ? 'animate-spin motion-reduce:animate-none' : ''}`} aria-hidden />
                          </button>
                        )}
                      {!isEditingRotation && recoveryStopped !== true && (
                        <Tooltip.Provider>
                          <Tooltip.Root>
                            <Tooltip.Trigger asChild>
                              <div>
                                <button
                                  onClick={() => setIsEditingRotation(true)}
                                  className={secondaryActionClass}
                                  disabled={circle?.isActive && !circle?.paused}
                                >
                                  <ListOrdered size={18} aria-hidden />
                                  Edit Rotation Order
                                </button>
                              </div>
                            </Tooltip.Trigger>
                            {(circle?.isActive && !circle?.paused) && (
                              <Tooltip.Portal>
                                <Tooltip.Content
                                  className="z-[90] max-w-xs rounded-xl bg-soot px-3 py-2 text-sm text-paper shadow-lg"
                                  sideOffset={5}
                                >
                                  <p>Rotation order cannot be modified while the circle is active.</p>
                                  <p className="mt-1 text-mist-2">
                                    The order can only be changed before the circle starts, or between laps while it is paused.
                                  </p>
                                  <Tooltip.Arrow className="fill-soot" />
                                </Tooltip.Content>
                              </Tooltip.Portal>
                            )}
                            {(circle?.paused) && (
                              <Tooltip.Portal>
                                <Tooltip.Content
                                  className="z-[90] max-w-xs rounded-xl bg-soot px-3 py-2 text-sm text-paper shadow-lg"
                                  sideOffset={5}
                                >
                                  <p>You can now edit the payout order for the next lap.</p>
                                  <p className="mt-1 text-mist-2">
                                    After you finish editing, choose Start the next lap to begin it with the new order.
                                  </p>
                                  <Tooltip.Arrow className="fill-soot" />
                                </Tooltip.Content>
                              </Tooltip.Portal>
                            )}
                          </Tooltip.Root>
                        </Tooltip.Provider>
                      )}
                      </div>
                    }
                  />
                  {!isEditingRotation && recoveryStopped !== true && circle.isActive && !circle.paused && (
                    <p className="-mt-1 mb-4 text-sm leading-relaxed text-soot-2">
                      The payout order can be changed before the circle starts, or between laps.
                    </p>
                  )}
                  {circle.isActive && contributionStatusError && (
                    <div className="mb-4">
                      <Notice tone="attention" role="status">
                        Couldn’t read contributions. Refresh to try again.
                      </Notice>
                    </div>
                  )}

                  {/* Add warning message for rotation order when not in edit mode */}
                  {!isEditingRotation && !isRotationOrderSet(members) && (
                    <div className="mb-4">
                      <Notice tone="attention" title="Warning: Rotation order is not properly set">
                        <p>Set the rotation order for every member before you start the circle. Use &quot;Edit Rotation Order&quot; to fix this.</p>
                      </Notice>
                    </div>
                  )}

                  {isEditingRotation ? (
                    <div>
                      {!isRotationOrderSet(members) && (
                        <div className="mb-4">
                          <Notice tone="attention" title="Set the rotation order before you start the circle">
                            <p>The rotation order determines who receives payouts in which order.</p>
                          </Notice>
                        </div>
                      )}
                      <RotationOrderList
                        members={members}
                        adminAddress={circle.admin}
                        currentUserAddress={userAddress || ''}
                        shortenAddress={shortenAddress}
                        memberNames={memberNameMap}
                        currentUserName={account?.name}
                        onSaveOrder={saveRotationOrder}
                        onCancelEdit={() => setIsEditingRotation(false)}
                      />
                    </div>
                  ) : (
                    <ul className="divide-y divide-paper-line">
                      {membersInPayoutOrder.map((member) => {
                        const contributionState = getMemberContributionState(member);
                        const label = memberLabel(member.address);
                        const isOrganizerRow = member.address === circle?.admin;
                        const roundChip = memberRoundChip(member, contributionState);

                        return (
                          <li key={member.address} className="flex items-center gap-3 py-3.5">
                            <PayoutPosition
                              value={member.position !== undefined ? member.position + 1 : '?'}
                              current={roundChip === 'recipient'}
                              unset={!rotationIsSet}
                            />
                            <div className="min-w-0 flex-1">
                              <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                <span className={`text-[17px] font-semibold leading-tight text-soot [overflow-wrap:anywhere] ${label.secondary ? '' : 'font-mono text-[15px]'}`}>
                                  {label.primary}
                                </span>
                                {label.secondary && (
                                  <span dir="ltr" className="hidden font-mono text-sm text-soot-3 sm:inline">{label.secondary}</span>
                                )}
                                {organizerTagShown(isOrganizerRow, label) && (
                                  <span className="rounded-full bg-paper-sunk px-2.5 py-0.5 text-sm font-medium text-soot-2">
                                    Organizer
                                  </span>
                                )}
                                {member.status !== 'active' && (
                                  <span className="rounded-full bg-camwood-50 px-2.5 py-0.5 text-sm font-medium text-camwood-800">
                                    {member.status.charAt(0).toUpperCase() + member.status.slice(1)}
                                  </span>
                                )}
                              </p>
                              <p className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1">
                              {recoveryStopped === true ? (
                                // Sending a deposit back clears the member's
                                // deposit flag, so on a stopped circle the
                                // flag says nothing: "returned" only with a
                                // refund event for this member, else no badge.
                                refundedMemberAddresses.has(member.address.toLowerCase()) && (
                                  <MemberState tone="done">
                                    Deposit returned
                                  </MemberState>
                                )
                              ) : (
                                <MemberState tone={member.depositPaid ? 'done' : 'wait'}>
                                  {member.depositPaid ? 'Deposit paid' : 'Deposit pending'}
                                </MemberState>
                              )}
                              {roundChip === 'recipient' ? (
                                <MemberState
                                  tone={contributionState.tone === 'amber' ? 'attention' : 'turn'}
                                  title={
                                    payoutExpiredFor(member.address)
                                      ? 'Payout expired'
                                      : `Receiving payout (lap ${contributionStatus.currentCycle})`
                                  }
                                >
                                  {contributionState.label}
                                </MemberState>
                              ) : roundChip === 'paid' || roundChip === 'unpaid' ? (
                                <MemberState
                                  tone={roundChip === 'paid' ? 'done' : 'wait'}
                                  title={
                                    roundChip === 'paid'
                                      ? `Contribution made in lap ${contributionStatus.currentCycle}`
                                      : `Contribution pending in lap ${contributionStatus.currentCycle}`
                                  }
                                >
                                  {roundChip === 'paid' ? 'Paid this round' : 'Not yet paid this round'}
                                </MemberState>
                              ) : roundChip === 'other' ? (
                                <MemberState tone="idle" title={contributionState.detail}>{contributionState.label}</MemberState>
                              ) : null}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => setSelectedMobileMember(member)}
                              className={iconButtonClass}
                              aria-label={`Details and actions for ${label.primary}`}
                              aria-haspopup="dialog"
                            >
                              <MoreHorizontal className="h-5 w-5" aria-hidden />
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  {!isEditingRotation && circleRunning && roundPaidAddresses && roundPointerKnown && (
                    <p className="mt-4 text-base leading-relaxed text-soot-2">
                      Contribution Progress (Lap {contributionStatus.currentCycle}):{' '}
                      {
                        contributionStatus.activeMembersInRotation.filter(
                          (address) => address !== currentRecipientAddress && roundPaidAddresses.has(address.toLowerCase()),
                        ).length
                      }
                      /{Math.max(0, contributionStatus.totalActiveInRotation - (currentRecipientAddress ? 1 : 0))}
                    </p>
                  )}
                  {!isEditingRotation && circleRunning && !roundPaidAddresses && (
                    <p className="mt-4 text-base leading-relaxed text-soot-2">
                      Who has paid this round is listed under{' '}
                      <button
                        type="button"
                        onClick={() => scrollToManageSection('rounds')}
                        className="font-semibold text-soot underline decoration-slate-300 underline-offset-4 hover:decoration-soot"
                      >
                        {tr('manage.rounds.title')}
                      </button>
                      .
                    </p>
                  )}
                </div>

                {/* Pending Join Requests Section */}
                {pendingRequestsError && (
                  <div className={sectionCardClass} ref={(element) => setManageSectionRef('approvals', element)}>
                    <SectionHead title="Waiting to join" />
                    <Notice
                      tone="attention"
                      action={
                        <button
                          type="button"
                          onClick={() => fetchPendingRequests()}
                          className={secondaryActionClass}
                        >
                          Try again
                        </button>
                      }
                    >
                      <p role="alert">
                        {pendingRequestsError}
                      </p>
                    </Notice>
                  </div>
                )}
                {pendingRequests.length > 0 && (
                  <div className={sectionCardClass} ref={(element) => setManageSectionRef('approvals', element)}>
                    <SectionHead
                      title="Waiting to join"
                      count={pendingRequests.length}
                      intro="These people asked to join. Approve the ones you know."
                      action={
                        pendingRequests.length > 1 ? (
                          <button
                            onClick={handleBulkApprove}
                            disabled={isApproving || pendingRequests.length === 0}
                            className={secondaryActionClass}
                          >
                            <Check className="h-4 w-4" aria-hidden />
                            Approve All ({pendingRequests.length})
                          </button>
                        ) : undefined
                      }
                    />
                    <ul className="divide-y divide-paper-line">
                      {pendingRequests.map((request) => (
                        <li
                          key={`${request.circle_id}-${request.user_address}`}
                          className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="min-w-0">
                            <p className="text-[17px] font-semibold leading-tight text-soot [overflow-wrap:anywhere]">
                              {request.user_name || 'Unknown User'}
                            </p>
                            <p className="mt-1 text-sm text-soot-2">
                              <span className="font-mono">{shortenAddress(request.user_address)}</span>
                              {' · '}
                              {formatJoinRequestTime(request.created_at) ?? JOIN_REQUEST_TIME_UNKNOWN}
                            </p>
                          </div>
                          <div className="grid shrink-0 grid-cols-2 gap-2 sm:flex">
                            <button
                              onClick={() => handleJoinRequest(request, false)}
                              className={secondaryActionClass}
                              disabled={isApproving}
                            >
                              <X className="h-4 w-4" aria-hidden />
                              Decline
                            </button>
                            <button
                              onClick={() => handleJoinRequest(request, true)}
                              className={primaryActionClass}
                              disabled={isApproving}
                              aria-busy={isApproving || undefined}
                            >
                              {isApproving ? (
                                <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden />
                              ) : (
                                <Check className="h-4 w-4" aria-hidden />
                              )}
                              Approve
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Invite Members */}
                <div className={sectionCardClass} ref={(element) => setManageSectionRef('invite', element)}>
                  <SectionHead
                    title="Invite"
                    intro={
                      pendingRequestsError || pendingRequests.length > 0 || !pendingRequestsChecked
                        ? 'Send this link to anyone you want to bring into the circle.'
                        : 'Nobody is waiting to join. Send this link to anyone you want to bring into the circle.'
                    }
                  />
                  <div className="flex flex-col gap-3 rounded-2xl bg-paper-sunk p-3 sm:flex-row sm:items-center">
                    <label htmlFor="manage-invite-link" className="sr-only">Invite link</label>
                    <input
                      id="manage-invite-link"
                      type="text"
                      readOnly
                      dir="ltr"
                      value={inviteLink}
                      onFocus={(event) => event.currentTarget.select()}
                      className="min-h-[44px] min-w-0 flex-1 truncate rounded-xl border-0 bg-transparent px-2 text-[15px] text-soot focus:outline-none focus:ring-2 focus:ring-gold"
                    />
                    <button
                      onClick={() => {
                        const shareLink = `${window.location.origin}/circle/${circle.id}/join`;
                        void copyTextToClipboard(shareLink).then((outcome) => {
                          if (outcome === 'failed') {
                            toast.error(manualCopyMessage('invite link', shareLink), { duration: 12000 });
                            return;
                          }
                          toast.success('Invite link copied to clipboard');
                        });
                      }}
                      className={`${primaryActionClass} w-full sm:w-auto`}
                    >
                      <Copy className="h-4 w-4" aria-hidden />
                      Copy
                    </button>
                  </div>
                </div>

                {/* Already-running circles: record where the rotation stands
                    before activation, and collect every member's confirmation.
                    Hidden once the circle is live — the contract refuses these
                    calls then, because they move the payout pointer. While a
                    record is waiting on members it stays here, above the round
                    and Start; otherwise it is under More. */}
                {!circle.isActive && migrationRatification ? (
                  <div className={sectionCardClass}>
                    <SectionHead
                      title="Circle history"
                      intro="Moving a group that is already part-way through its rotation? Record where it stands so it carries on from there instead of starting over."
                    />
                    <CircleMigrationPanel
                      members={members}
                      adminAddress={circle.admin}
                      memberNames={memberNameMap}
                      shortenAddress={shortenAddress}
                      ratification={migrationRatification}
                      isBusy={isMigrationBusy || loading}
                      onDeclare={handleDeclareMigrationState}
                      onClear={handleClearMigrationState}
                    />
                  </div>
                ) : null}

                {/* Round Controls — admin-only "Open this round" + KYC gate */}
                {!loading && circle && typeof id === 'string' && userAddress && circle.admin === userAddress ? (
                  <div className={sectionCardClass} ref={(element) => setManageSectionRef('rounds', element)}>
                    <SectionHead title={tr('manage.rounds.title')} intro={tr('manage.rounds.intro')} />
                    {!circle.isActive && recoveryStopped === true ? (
                      <div className="mb-4">
                        <Notice tone="info">
                          <p className="font-semibold">{START_STOPPED_LINE}</p>
                        </Notice>
                      </div>
                    ) : !circle.isActive ? (
                      <div className="mb-4">
                        <Notice tone="attention" title={<>This circle hasn&apos;t started yet.</>}>
                          <div className="mt-1">
                            {getActivationRequirementMessage()}
                          </div>
                          <p className="mt-2 text-sm">
                            Use <span className="font-semibold">Start circle</span> in
                            the Start the circle section below once the conditions above
                            are met.
                          </p>
                        </Notice>
                      </div>
                    ) : null}
                    <CycleEscrowPanel
                      circleId={id}
                      network={getCurrentNetwork() as NetworkType}
                      circleName={circle.name}
                      isAdmin
                      memberNames={memberNameMap}
                      adminAddress={circle.admin}
                      viewerName={account?.name}
                      showAdminOpenButton
                      circleIsActive={circle.isActive && depositsHeldForRounds}
                      autoOpenWhenReady={autoOpenFirstRound}
                      onAutoOpenFired={() => setAutoOpenFirstRound(false)}
                      onRoundStageChange={setPanelRound}
                      onRoundPaidChange={setPanelRoundPaid}
                      onRoundLabelChange={setPanelRoundNo}
                      openCoin={resolveCircleSettlementCoin(circle.autoSwapEnabled)}
                      // A collect that ends the lap pauses the circle, and the
                      // paused banner and Resume Cycle come from this page's
                      // circle state: re-read it without unmounting the panel.
                      onTransactionSettled={() => {
                        void fetchCircleDetails({ quiet: true });
                        void fetchContributionStatus();
                      }}
                    />
                  </div>
                ) : null}

                {/* Circle Management Actions */}
                {/* Starting is the only action here: once the circle runs, the
                    card (and its greyed Start) is not shown at all. */}
                {!circle.isActive ? (
                <div className={sectionCardClass} ref={(element) => setManageSectionRef('actions', element)}>
                  <SectionHead title={tr('manage.start.title')} intro={tr('manage.start.intro')} />
                  {!circle.isActive && recoveryStopped === true ? (
                    <p
                      className="rounded-2xl bg-paper-sunk px-4 py-3.5 text-base text-soot"
                      data-testid="start-stopped"
                    >
                      {START_STOPPED_LINE}
                    </p>
                  ) : (
                    <>
                    {!circle.isActive && delegateStartGate.kind === 'unread' ? (
                      <div
                        className="mb-4 rounded-2xl bg-amber-50 px-4 py-3.5 text-base leading-relaxed text-amber-900"
                        data-testid="start-delegate-unread"
                        role="alert"
                      >
                        <p className="font-semibold">{DELEGATE_SETTINGS_UNREAD.title}</p>
                        <p className="mt-1">{DELEGATE_SETTINGS_UNREAD.body}</p>
                        <button
                          type="button"
                          onClick={() => void fetchRecoveryStatus()}
                          disabled={loadingRecoveryStatus}
                          className={`${secondaryActionClass} mt-3`}
                        >
                          {DELEGATE_SETTINGS_UNREAD.retryLabel}
                        </button>
                      </div>
                    ) : null}
                    {!circle.isActive && delegateStartStep && delegateStartGate.kind === 'step' ? (
                      <div
                        className="mb-4 rounded-2xl bg-amber-50 px-4 py-3.5 text-base leading-relaxed text-amber-900"
                        data-testid="start-delegate-step"
                      >
                        <p className="font-semibold">{delegateStartStep.title}</p>
                        <p className="mt-1">{delegateStartStep.body}</p>
                        <button
                          type="button"
                          onClick={() => followDelegateStartStep(delegateStartStep)}
                          className={`${secondaryActionClass} mt-3`}
                        >
                          {delegateStartStep.action.label}
                        </button>
                      </div>
                    ) : null}
                    <div>
                      <Tooltip.Provider>
                        <Tooltip.Root>
                          <Tooltip.Trigger asChild>
                            <div className="sm:inline-block">
                              <button
                                onClick={handleActivateCircle}
                                className={`${buttonClass({ tone: 'ink' })} w-full sm:w-auto sm:min-w-[14rem]`}
                                disabled={!canActivate}
                              >
                                <Check className="h-5 w-5" aria-hidden />
                                Start circle
                              </button>
                            </div>
                          </Tooltip.Trigger>
                          {circle && !canActivate && (
                            <Tooltip.Portal>
                              <Tooltip.Content
                                className="z-[90] max-w-xs rounded-xl bg-soot px-3 py-2 text-sm text-paper shadow-lg"
                                sideOffset={5}
                              >
                                {getActivationRequirementMessage()}
                                <p className="mt-1 text-mist-2">Current: {circle.currentMembers}/{circle.maxMembers} members</p>
                                <Tooltip.Arrow className="fill-soot" />
                              </Tooltip.Content>
                            </Tooltip.Portal>
                          )}
                        </Tooltip.Root>
                      </Tooltip.Provider>

                    </div>
                    {startBlockedLine ? (
                      <p className="mt-2 text-sm text-slate-600" data-testid="start-blocked-reason">
                        {startBlockedLine}
                      </p>
                    ) : null}
                    </>
                  )}
                </div>
                ) : null}

                <div className={sectionCardClass} ref={(element) => setManageSectionRef('recovery', element)}>
                  {manageSafetyView.kind !== 'full' ? (
                    <div className={safetyCardsOpen ? 'mb-6 border-b border-paper-line pb-6' : undefined}>
                      <SafetySummary
                        view={manageSafetyView}
                        expanded={safetyCardsOpen}
                        onToggle={() => {
                          if (safetyCardsOpen) {
                            setSafetyExpanded(false);
                            setIsEditingRecoveryDelegate(false);
                          } else {
                            setSafetyExpanded(true);
                          }
                        }}
                        onRetry={() => {
                          void fetchRecoveryStatus();
                          void fetchRecoveryExecutionState();
                        }}
                        retrying={loadingRecoveryStatus || loadingRecoveryExecution}
                        detailsId="manage-safety-cards"
                      />
                    </div>
                  ) : null}
                  {safetyCardsOpen ? (
                  <div id="manage-safety-cards">
                  <div className="mb-5 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                    <div>
                      <h2 className={sectionTitleClass}>
                        {completionRecord ? 'Circle closed' : 'Emergency Stop'}
                      </h2>
                      {completionRecord ? (
                        <p className="mt-2 max-w-3xl text-sm leading-6 text-soot-2">
                          The organizer closed this circle on {new Date(completionRecord.completedAtMs).toLocaleDateString()}{' '}
                          after lap {completionRecord.cycleNo}. Every security deposit goes back to the member who paid it,
                          and no new round can be opened.
                        </p>
                      ) : (
                        <p className="mt-2 max-w-3xl text-sm leading-6 text-soot-2">
                          Use this only if something has gone badly wrong. You can ask the members to vote on stopping the
                          circle. If a majority vote yes, the circle can be stopped. {STOP_REFUND_LINE}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <RecoveryStateBadge
                        rawState={recoveryStatus?.rawState}
                        stateLabel={recoveryStateCardLabel(recoveryStatus?.rawState, loadingRecoveryStatus)}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          void fetchRecoveryStatus();
                          void fetchRecoveryExecutionState();
                        }}
                        disabled={loadingRecoveryStatus || loadingRecoveryExecution}
                        className={secondaryActionClass}
                      >
                        <RefreshCw className={`h-4 w-4 ${(loadingRecoveryStatus || loadingRecoveryExecution) ? 'animate-spin' : ''}`} />
                        {loadingRecoveryStatus || loadingRecoveryExecution ? 'Refreshing...' : 'Refresh Recovery'}
                      </button>
                    </div>
                  </div>

                  {(recoveryStatus?.rawState === 2 || recoveryStatus?.rawState === 3) && (
                    <div className={`mb-4 rounded-2xl p-4 text-sm ${
                      recoveryStatus.rawState === 3
                        ? 'bg-emerald-50 text-emerald-900'
                        : 'bg-amber-50 text-amber-900'
                    }`}>
                      <p className="font-medium">
                        {completionRecord ? 'The circle is closed.' : 'The circle has stopped.'}
                      </p>
                      <p className="mt-2 leading-6">
                        {recoveryStatus.rawState === 3
                          ? 'Every recorded security deposit has gone back to the member who paid it.'
                          : 'Refund progress is below.'}
                      </p>
                    </div>
                  )}

                  <div className="space-y-4">
                    <div className={panelCardClass}>
                      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                        <div>
                          <p className={sectionEyebrowClass}>Proposal</p>
                          <h3 className="mt-2 text-lg font-semibold text-soot">
                            {recoveryProposal ? 'Member vote in progress' : 'No stop vote is open'}
                          </h3>
                          <p className="mt-2 text-sm leading-6 text-soot-2">
                            {recoveryProposal
                              ? 'Each member who was active when it was called can vote yes or no, once. The circle can be stopped only if a majority votes yes.'
                              : 'A stop vote lets every member who is active now vote yes or no, once, within seven days.'}
                          </p>
                        </div>
                        {!recoveryProposal && recoveryStatus?.rawState === 0 && (
                          <button
                            type="button"
                            onClick={handleProposeEmergencyStop}
                            disabled={isSubmittingRecoveryAction || loadingRecoveryStatus}
                            className={dangerActionClass}
                          >
                            <AlertTriangle className="h-4 w-4" />
                            Call a stop vote
                          </button>
                        )}
                      </div>

                      {recoveryProposal ? (
                        <div className="mt-5 space-y-4">
                          <div className={factGridClass}>
                            <div className={mutedPanelClass}>
                              <p className={sectionEyebrowClass}>Yes votes</p>
                              <p className="mt-2 text-2xl font-semibold text-soot">{recoveryProposal.yesVotes}</p>
                              <p className="mt-1 text-sm text-soot-2">Need {recoveryProposal.majorityThreshold} to pass</p>
                            </div>
                            <div className={mutedPanelClass}>
                              <p className={sectionEyebrowClass}>No votes</p>
                              <p className="mt-2 text-2xl font-semibold text-soot">{recoveryProposal.noVotes}</p>
                              <p className="mt-1 text-sm text-soot-2">{recoveryVoteCount} votes recorded</p>
                            </div>
                            <div className={mutedPanelClass}>
                              <p className={sectionEyebrowClass}>Eligible voters</p>
                              <p className="mt-2 text-2xl font-semibold text-soot">{recoveryEligibleVoterCount}</p>
                              <p className="mt-1 text-sm text-soot-2">{recoveryProposalUi?.pendingVoteCount ?? 0} votes still pending</p>
                            </div>
                            <div className={mutedPanelClass}>
                              <p className={sectionEyebrowClass}>Deadline</p>
                              <p className="mt-2 text-sm font-semibold text-soot">
                                {formatDate(recoveryProposal.deadline)}
                              </p>
                              <p className="mt-1 text-sm text-soot-2">
                                {recoveryProposalUi?.deadlineSummary
                                  ? recoveryProposalUi.deadlineSummary
                                  : recoveryDeadlinePassed
                                    ? 'Voting window expired'
                                    : `${formatRelativeDuration(recoveryProposal.deadline - now)} remaining`}
                              </p>
                            </div>
                          </div>

                          <div>
                            <div className="mb-2 flex items-center justify-between gap-3">
                              <p className="text-sm font-medium text-soot">Approval progress</p>
                              <p className="text-sm text-soot-2">
                                {recoveryProposal.yesVotes} / {recoveryProposal.majorityThreshold} yes votes
                              </p>
                            </div>
                            <div className="h-3 rounded-full bg-stone-200">
                              <div
                                className={`h-3 rounded-full transition-all duration-500 ${
                                  recoveryProposalPassed
                                    ? 'bg-emerald-500'
                                    : recoveryProposalFailed
                                      ? 'bg-red-500'
                                      : 'bg-amber-500'
                                }`}
                                style={{ width: `${recoveryVoteProgress}%` }}
                              />
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <span className={subtleTagClass}>Proposed by {shortenAddress(recoveryProposal.proposer)}</span>
                            {recoveryProposalPassed && (
                              <span className="inline-flex items-center rounded-full bg-emerald-100 px-3 py-1 text-sm font-medium text-emerald-800">
                                <CheckCircle className="mr-1.5 h-3.5 w-3.5" />
                                Majority reached
                              </span>
                            )}
                            {recoveryProposalFailed && (
                              <span className="inline-flex items-center rounded-full bg-red-100 px-3 py-1 text-sm font-medium text-red-800">
                                <AlertTriangle className="mr-1.5 h-3.5 w-3.5" />
                                Proposal failed
                              </span>
                            )}
                            {currentUserVote && (
                              <span className="inline-flex items-center rounded-full bg-sky-100 px-3 py-1 text-sm font-medium text-sky-800">
                                You voted {currentUserVote.approved ? 'yes' : 'no'}
                              </span>
                            )}
                          </div>

                          {recoveryProposalUi?.resultBannerTone && (
                            <div className={`rounded-2xl p-4 ${
                              recoveryProposalUi.resultBannerTone === 'success'
                                ? 'bg-emerald-50 text-emerald-900'
                                : 'bg-red-50 text-red-900'
                            }`}>
                              <p className="text-sm font-medium">
                                {recoveryProposalUi.resultBannerTitle}
                              </p>
                              <p className="mt-2 text-sm leading-6">
                                {recoveryProposalUi.resultBannerMessage}
                              </p>
                            </div>
                          )}

                          {canCurrentUserVote && (
                            <div className="rounded-2xl bg-paper-sunk p-4">
                              <p className="text-sm font-medium text-soot">Your vote</p>
                              <p className="mt-1 text-sm text-soot-2">
                                Each member votes for themselves. You can&apos;t change your vote afterwards.
                              </p>
                              <div className="mt-4 flex flex-wrap gap-3">
                                <button
                                  type="button"
                                  onClick={() => handleVoteEmergencyStop(true)}
                                  disabled={isSubmittingRecoveryAction}
                                  className={warningActionClass}
                                >
                                  Vote yes
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleVoteEmergencyStop(false)}
                                  disabled={isSubmittingRecoveryAction}
                                  className={secondaryActionClass}
                                >
                                  Vote no
                                </button>
                              </div>
                            </div>
                          )}

                          {!canCurrentUserVote && (
                            <div className={`rounded-2xl p-4 text-sm leading-6 ${
                              recoveryProposalUi?.closedVoteTone === 'success'
                                ? 'bg-emerald-50 text-emerald-900'
                                : recoveryProposalUi?.closedVoteTone === 'danger'
                                  ? 'bg-red-50 text-red-900'
                                  : 'bg-paper-sunk text-soot-2'
                            }`}>
                              {recoveryProposalUi?.closedVoteMessage}
                            </div>
                          )}

                          {canExecuteRecovery && (
                            <div className="rounded-2xl bg-red-50 p-4">
                              <p className="text-sm font-medium text-red-900">Stop the circle</p>
                              <p className="mt-1 text-sm leading-6 text-red-800">
                                The stop vote passed, so the circle can be stopped now. {STOP_REFUND_LINE}
                              </p>
                              <button
                                type="button"
                                onClick={handleExecuteRecovery}
                                // Also gated on the custody wallet having
                                // resolved: the handler builds the refund
                                // transaction against it and bails without it.
                                // An enabled button that always bails is how
                                // this failure hid — the click "worked" and
                                // nothing happened.
                                disabled={
                                  isSubmittingRecoveryAction ||
                                  loadingRecoveryExecution ||
                                  !circle?.custody?.walletId
                                }
                                className={`${dangerActionClass} mt-4`}
                              >
                                <AlertTriangle className="h-4 w-4" />
                                {isSubmittingRecoveryAction ? 'Stopping…' : 'Stop the circle'}
                              </button>
                              {!circle?.custody?.walletId && (
                                <p className="mt-2 text-sm text-red-700/80">
                                  Still finding the circle&rsquo;s wallet, which the stop needs. Refresh if
                                  this persists.
                                </p>
                              )}
                            </div>
                          )}

                          {recoveryProposal.votes.length > 0 && (
                            <div className={tableCardClass}>
                              <div className="border-b border-paper-line px-4 py-3 sm:px-5">
                                <p className="text-sm font-medium text-soot">Recorded votes</p>
                              </div>
                              <div className="divide-y divide-stone-200">
                                {recoveryProposal.votes
                                  .slice()
                                  .sort((left, right) => right.votedAt - left.votedAt)
                                  .slice(0, 6)
                                  .map((vote) => (
                                    <div key={`${vote.voter}-${vote.votedAt}`} className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
                                      <div>
                                        <p className="font-mono text-sm font-medium text-soot">{shortenAddress(vote.voter)}</p>
                                        <p className="mt-1 text-sm text-soot-2">{formatDate(vote.votedAt)}</p>
                                      </div>
                                      <span className={`inline-flex rounded-full px-3 py-1 text-sm font-medium ${
                                        vote.approved ? 'bg-emerald-100 text-emerald-800' : 'bg-stone-100 text-soot'
                                      }`}>
                                        {vote.approved ? 'Approved' : 'Rejected'}
                                      </span>
                                    </div>
                                  ))}
                              </div>
                            </div>
                          )}
                        </div>
                      ) : null}
                    </div>

                    {/* The away period guards a running circle; once it is stopped
                        or closed there is nothing left for it to do. */}
                    {recoveryStopped !== true && (
                    <div className={panelCardClass}>
                      <p className={sectionEyebrowClass}>{ORGANIZER_AWAY_EYEBROW_FOR_ORGANIZER}</p>
                      <h3 className="mt-2 text-lg font-semibold text-soot">
                        {!recoveryStatus
                          ? delegateCopy.summaryTitle
                          : recoveryStatus.autoReleaseEnabled
                            ? organizerAwayTitleForOrganizer(awayDelegate)
                            : 'No delegate for this circle'}
                      </h3>
                      <p className="mt-2 text-sm leading-6 text-soot-2">
                        {!recoveryStatus
                          ? delegateCopy.summaryBody
                          : recoveryStatus.autoReleaseEnabled
                            ? organizerAwayIntroForOrganizer(recoveryStatus.autoReleaseDelayMs, awayDelegate)
                            : delegateCopy.summaryBody}
                      </p>

                      <div className={`mt-5 ${factGridClass}`}>
                        <div className={mutedPanelClass}>
                          <p className={sectionEyebrowClass}>Away period last started</p>
                          <p className="mt-2 text-sm font-semibold text-soot">
                            {recoveryStatus?.autoReleaseEnabled ? formatDate(recoveryStatus.lastAdminHeartbeatAt) : 'Not set up'}
                          </p>
                          <p className="mt-1 text-sm text-soot-2">
                            {recoveryStatus?.autoReleaseEnabled
                              ? autoReleaseReady
                                ? 'Your away period has run out.'
                                : `${formatRelativeDuration(autoReleaseRemainingMs)} left in your away period`
                              : 'This circle has no away period.'}
                          </p>
                        </div>
                        <div className={mutedPanelClass}>
                          <p className={sectionEyebrowClass}>Circle can be stopped from</p>
                          <p className="mt-2 text-sm font-semibold text-soot">
                            {recoveryStatus?.autoReleaseTriggerTime ? formatDate(recoveryStatus.autoReleaseTriggerTime) : 'Not set up'}
                          </p>
                          <p className="mt-1 text-sm text-soot-2">
                            {recoveryStatus?.autoReleaseEnabled
                              ? autoReleaseReady
                                ? 'That time has come. Opening a new round or lap starts a new away period.'
                                : `${formatRelativeDuration(autoReleaseRemainingMs)} from now, unless you open a new round or lap first`
                              : 'This circle has no away period.'}
                          </p>
                        </div>
                        <div className={mutedPanelClass}>
                          <p className={sectionEyebrowClass}>Who can stop it</p>
                          <p className="mt-2 text-sm font-semibold text-soot">
                            {delegateCopy.authorityModeLabel}
                          </p>
                          <p className="mt-1 text-sm text-soot-2">
                            {autoReleaseUi.delegateStatus === 'valid'
                              ? autoReleaseUi.memberFallbackReady
                                ? `Your delegate's 24 hours ended ${autoReleaseUi.memberFallbackUnlockTime ? formatDate(autoReleaseUi.memberFallbackUnlockTime) : 'recently'}, so any other member can stop the circle now.`
                                : `Your delegate, ${memberText(autoReleaseUi.validDelegate || '')}, goes first: only they can act until ${autoReleaseUi.memberFallbackUnlockTime ? formatDate(autoReleaseUi.memberFallbackUnlockTime) : '24 hours after your away period runs out'}. Then any other member can.`
                              : autoReleaseUi.delegateStatus === 'invalid'
                                ? 'Your delegate is no longer a member here, so any other member can act as soon as your away period runs out.'
                                : delegateCopy.authorityModeHint}
                          </p>
                        </div>
                        <div className={mutedPanelClass}>
                          <p className={sectionEyebrowClass}>Your role</p>
                          <p className="mt-2 text-sm font-semibold text-soot">Organizer</p>
                          <p className="mt-1 text-sm text-soot-2">
                            {!recoveryStatus
                              ? 'Checking…'
                              : recoveryStatus.autoReleaseEnabled
                                ? 'Starting the circle, a new round or a new lap starts the away period again. You can’t use this stop yourself.'
                                : 'This circle has no away period, so there’s nothing to keep up here.'}
                          </p>
                        </div>
                      </div>

                      <div className="mt-5 space-y-3">
                        <div className={`rounded-2xl p-4 text-sm ${
                          autoReleaseReady
                            ? 'bg-emerald-50 text-emerald-900'
                            : 'bg-paper-sunk text-soot-2'
                        }`}>
                          <p className="font-medium">
                            {!recoveryStatus
                              ? delegateCopy.summaryTitle
                              : !recoveryStatus.autoReleaseEnabled
                                ? 'No away period for this circle.'
                                : autoReleaseReady
                                  ? 'Your away period has run out.'
                                  : 'Your away period is still running.'}
                          </p>
                          <p className="mt-2 leading-6">
                            {recoveryStatus?.rawState === 2 || recoveryStatus?.rawState === 3
                                ? 'This circle has already been stopped.'
                                : recoveryProposalPassed
                                ? 'The members’ vote to stop the circle has passed, so it can be stopped now.'
                                : !recoveryStatus
                                  ? delegateCopy.summaryBody
                                  : !recoveryStatus.autoReleaseEnabled
                                    ? 'Without a delegate, this circle can be stopped only by a stop vote, if a majority of members vote yes. Nothing here needs you.'
                                    : autoReleaseReady
                                      ? autoReleaseUi.delegateStatus === 'valid' && !autoReleaseUi.memberFallbackReady
                                        ? 'Until you open a new round or lap, your delegate can stop the circle and give everyone their security deposit back. They have the first 24 hours; after that, any other member can.'
                                        : 'Until you open a new round or lap, any other member can stop the circle and give everyone their security deposit back, without a vote.'
                                      : autoReleaseUi.delegateStatus === 'valid'
                                        ? 'The next round or lap you open starts the away period again. If it runs out, your delegate can step in without you doing anything.'
                                        : 'The next round or lap you open starts the away period again. If it runs out, any other member can stop the circle.'}
                          </p>
                        </div>

                        <div className="rounded-2xl bg-paper-sunk p-4">
                          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                            <div>
                              <p className={sectionEyebrowClass}>Your delegate</p>
                              <p className="mt-2 text-sm font-semibold text-soot">
                                {autoReleaseUi.configuredDelegate
                                  ? memberText(autoReleaseUi.configuredDelegate)
                                  : delegateCopy.delegateValueFallback}
                              </p>
                              <p className="mt-1 text-sm text-soot-2">
                                {recoveryDelegateFormDisabledReason
                                  ? recoveryDelegateFormDisabledReason
                                  : autoReleaseUi.delegateStatus === 'valid'
                                    ? 'Gets the first 24 hours to act once your away period runs out. Then any other member can.'
                                    : autoReleaseUi.delegateStatus === 'invalid'
                                      ? 'This person is no longer a member of the circle. Choose another member.'
                                      : delegateCopy.delegateHint}
                              </p>
                            </div>
                            {!isEditingRecoveryDelegate && (
                              <button
                                type="button"
                                onClick={() => setIsEditingRecoveryDelegate(true)}
                                disabled={!canManageRecoveryDelegate || isUpdatingRecoveryDelegate}
                                className={secondaryActionClass}
                              >
                                <Edit3 className="h-4 w-4" />
                                {autoReleaseUi.configuredDelegate ? 'Edit Delegate' : 'Set Delegate'}
                              </button>
                            )}
                          </div>

                          {isEditingRecoveryDelegate ? (
                            <div className="mt-4 space-y-3">
                              <div>
                                <label
                                  htmlFor="manage-recovery-delegate"
                                  className="text-base font-semibold text-soot"
                                >
                                  Delegate
                                </label>
                                <select
                                  id="manage-recovery-delegate"
                                  value={recoveryDelegateDraft}
                                  onChange={(event) => setRecoveryDelegateDraft(event.target.value)}
                                  disabled={!canManageRecoveryDelegate || isUpdatingRecoveryDelegate}
                                  className="mt-2 min-h-[52px] w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-base text-soot outline-none transition focus:border-soot focus:ring-2 focus:ring-gold disabled:cursor-not-allowed disabled:bg-paper-sunk disabled:text-soot-3"
                                >
                                  <option value="">
                                    {eligibleRecoveryDelegateMembers.length > 0
                                      ? 'Choose a member'
                                      : 'No members to choose yet'}
                                  </option>
                                  {showIneligibleRecoveryDelegateOption && normalizedRecoveryDelegateDraft && (
                                    <option value={normalizedRecoveryDelegateDraft}>
                                      {`Current delegate (no longer a member): ${normalizedRecoveryDelegateDraft}`}
                                    </option>
                                  )}
                                  {eligibleRecoveryDelegateMembers.map((member) => (
                                    <option key={member.address} value={member.address}>
                                      {memberText(member.address)}
                                    </option>
                                  ))}
                                </select>
                                <p className={`mt-2 text-sm ${
                                  recoveryDelegateValidationError && normalizedRecoveryDelegateDraft ? 'text-red-600' : 'text-soot-2'
                                }`}>
                                  {recoveryDelegateValidationError && normalizedRecoveryDelegateDraft
                                    ? plainDelegateProblem(recoveryDelegateDraft)
                                    : normalizedRecoveryDelegateDraft
                                      ? recoveryDelegateDraftIsEligibleMember
                                        ? `Selected: ${memberText(normalizedRecoveryDelegateDraft)}`
                                        : `Current delegate: ${memberText(normalizedRecoveryDelegateDraft)}`
                                      : circle?.isActive
                                        ? 'Required: this circle must always have a delegate.'
                                        : delegateCopy.formHint}
                                </p>
                              </div>

                              <div className="flex flex-wrap gap-2">
                                <button
                                  type="button"
                                  onClick={handleUpdateRecoveryDelegate}
                                  disabled={
                                    !canManageRecoveryDelegate
                                    || isUpdatingRecoveryDelegate
                                    || Boolean(recoveryDelegateValidationError)
                                    || !hasRecoveryDelegateDraftChanges
                                  }
                                  className={primaryActionClass}
                                >
                                  {isUpdatingRecoveryDelegate ? 'Saving...' : 'Save Delegate'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setIsEditingRecoveryDelegate(false);
                                    setRecoveryDelegateDraft(recoveryStatus?.nextInCommand ?? '');
                                  }}
                                  disabled={isUpdatingRecoveryDelegate}
                                  className={secondaryActionClass}
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="mt-4 border-t border-paper-line pt-4 text-sm text-soot-2">
                              <p className="font-medium text-soot">
                                {delegateCopy.summaryTitle}
                              </p>
                              <p className="mt-2 leading-6">
                                {autoReleaseUi.configuredDelegate
                                  ? autoReleaseUi.delegateStatus === 'valid'
                                    ? 'If your away period runs out, this person gets the first 24 hours to act. Then any other member can.'
                                    : 'This delegate is no longer a member here, so any other member can act as soon as your away period runs out.'
                                  : delegateCopy.summaryBody}
                              </p>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                    )}
                  </div>

                  {(recoveryExecutionStarted || recoveryStatus?.rawState === 3) && (
                    <div className={`${panelCardClass} mt-4`}>
                      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                        <div>
                          <p className={sectionEyebrowClass}>Execution</p>
                          <h3 className="mt-2 text-lg font-semibold text-soot">Refund progress</h3>
                          <p className="mt-2 text-sm leading-6 text-soot-2">
                            Each refund shows here as it goes through, with a summary when they&apos;re done.
                          </p>
                        </div>
                        <span className={`inline-flex items-center rounded-full px-3 py-1 text-sm font-medium ${
                          recoveryExecutionCompleted
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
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
                          <div className={`mt-5 ${factGridClass}`}>
                            <div className={mutedPanelClass}>
                              <p className={sectionEyebrowClass}>Started</p>
                              <p className="mt-2 text-sm font-semibold text-soot">
                                {formatDate(recoveryExecution.startedAt)}
                              </p>
                              <p className="mt-1 text-sm text-soot-2">
                                by {shortenAddress(recoveryExecution.executor)}
                              </p>
                            </div>
                            <div className={mutedPanelClass}>
                              <p className={sectionEyebrowClass}>Path</p>
                              <p className="mt-2 text-sm font-semibold text-soot">
                                {stopPathLabel(recoveryExecution)}
                              </p>
                              <p className="mt-1 text-sm text-soot-2">
                                {recoveryExecutionCompleted ? 'Finished' : 'Still in progress'}
                              </p>
                            </div>
                            <div className={mutedPanelClass}>
                              <p className={sectionEyebrowClass}>Members refunded</p>
                              <p className="mt-2 text-2xl font-semibold text-soot">
                                {recoveryExecution.refundedMembers} / {recoveryExecution.totalMembers}
                              </p>
                              <p className="mt-1 text-sm text-soot-2">Members with non-zero refunds processed</p>
                            </div>
                            <div className={mutedPanelClass}>
                              <p className={sectionEyebrowClass}>Completed</p>
                              <p className="mt-2 text-sm font-semibold text-soot">
                                {recoveryExecution.completedAt ? formatDate(recoveryExecution.completedAt) : 'Pending'}
                              </p>
                              <p className="mt-1 text-sm text-soot-2">
                                {recoveryStatus?.stateLabel || 'Recovery state unavailable'}
                              </p>
                            </div>
                          </div>

                          <div className="mt-5">
                            <div className="mb-2 flex items-center justify-between gap-3">
                              <p className="text-sm font-medium text-soot">Execution progress</p>
                              <p className="text-sm text-soot-2">
                                {recoveryExecution.refundedMembers} / {Math.max(recoveryExecution.totalMembers, 1)} members
                              </p>
                            </div>
                            <div className="h-3 rounded-full bg-stone-200">
                              <div
                                className={`h-3 rounded-full transition-all duration-500 ${
                                  recoveryExecutionCompleted ? 'bg-emerald-500' : 'bg-amber-500'
                                }`}
                                style={{ width: `${recoveryExecutionProgress}%` }}
                              />
                            </div>
                          </div>

                          <div className={`mt-5 ${factGridClass}`}>
                            {/* Only the circle's own coin, unless the other one was refunded too. */}
                            {(refundCoinIsSui !== false || recoveryExecution.totalSuiRefundRaw > 0n) && (
                            <div className={mutedPanelClass}>
                              <p className={sectionEyebrowClass}>Total SUI refund</p>
                              <p className="mt-2 text-sm font-semibold text-soot">
                                {formatRecoveryAssetAmount(recoveryExecution.totalSuiRefundRaw, 9, 'SUI')}
                              </p>
                            </div>
                            )}
                            {(refundCoinIsSui !== true || recoveryExecution.totalStablecoinRefundRaw > 0n) && (
                            <div className={mutedPanelClass}>
                              <p className={sectionEyebrowClass}>Total stablecoin refund</p>
                              <p className="mt-2 text-sm font-semibold text-soot">
                                {formatRecoveryAssetAmount(
                                  recoveryExecution.totalStablecoinRefundRaw,
                                  recoveryStablecoinMeta.decimals,
                                  recoveryStablecoinMeta.label,
                                )}
                              </p>
                            </div>
                            )}
                          </div>

                          <RecoveryRefundTable
                            refunds={recoveryExecution.memberRefunds}
                            formatDate={formatDate}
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
                            className="mt-5"
                          />
                        </>
                      ) : (
                        <div className="mt-5 rounded-2xl bg-paper-sunk p-4 text-sm leading-6 text-soot-2">
                          The circle has stopped. Its refund details haven&apos;t loaded yet; refresh to try again.
                        </div>
                      )}
                    </div>
                  )}
                  </div>
                  ) : null}
                </div>

                {/* More: details most organizers rarely need */}
                <div className={sectionCardClass}>
                  <SectionHead title="More" />
                  <div>
                    <div ref={(element) => setManageSectionRef('overview', element)} className="scroll-mt-24">
                      <More id="manage-more-details" summary="Circle details">
                        <Facts
                          items={[
                            {
                              label: 'Share each round',
                              value: (
                                <CurrencyDisplay
                                  usd={circle.contributionAmountUsd}
                                  coin="contribution"
                                  sui={circle.contributionAmount}
                                  currencyType={circle.currencyType}
                                  className="font-semibold"
                                />
                              ),
                              note: 'Per member, per round',
                            },
                            {
                              label: 'Security deposit',
                              value: (
                                <CurrencyDisplay
                                  usd={circle.securityDepositUsd}
                                  coin="deposit"
                                  sui={circle.securityDeposit}
                                  currencyType={circle.currencyType}
                                  className="font-semibold"
                                />
                              ),
                            },
                            ...(circle.isActive
                              ? [
                                  {
                                    label: 'Lap',
                                    value: (
                                      <>
                                        Lap {contributionStatusError ? circle.currentCycle : contributionStatus.currentCycle}
                                        {typeof contributionStatus.currentPosition === 'number' && contributionStatus.totalActiveInRotation > 0 && (
                                          <span className="ms-1 font-normal text-soot-2">
                                            (Position {contributionStatus.currentPosition + 1} of {contributionStatus.totalActiveInRotation})
                                          </span>
                                        )}
                                      </>
                                    ),
                                  },
                                ]
                              : []),
                            {
                              label: 'Next payout',
                              value: nextPayout?.headline,
                              note: nextPayout?.detail || undefined,
                            },
                          ]}
                        />
                        <div className="mt-5 border-t border-paper-line pt-5">
                    <div>
                      <div className="flex flex-col gap-4">
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                          <div>
                            <p className={sectionEyebrowClass}>Capacity</p>
                            <div className="mt-3 flex flex-wrap items-center gap-3">
                              <p className="text-lg font-semibold text-soot">
                                {circle.currentMembers} / {circle.maxMembers} members
                              </p>
                              <span className={`inline-flex items-center rounded-full px-3 py-1 text-sm font-medium ${
                                getCircleSizeCategory(isEditingMaxMembers ? Number(newMaxMembersValue) : circle.maxMembers) === 'small'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : getCircleSizeCategory(isEditingMaxMembers ? Number(newMaxMembersValue) : circle.maxMembers) === 'medium'
                                    ? 'bg-sky-100 text-sky-800'
                                    : 'bg-violet-100 text-violet-800'
                              }`}>
                                {getCircleSizeCategory(isEditingMaxMembers ? Number(newMaxMembersValue) : circle.maxMembers) === 'small'
                                  ? 'Small Circle'
                                  : getCircleSizeCategory(isEditingMaxMembers ? Number(newMaxMembersValue) : circle.maxMembers) === 'medium'
                                    ? 'Medium Circle'
                                    : 'Large Circle'}
                              </span>
                            </div>
                          </div>
                          {!circle.isActive && !isEditingMaxMembers && (
                            <button
                              onClick={() => setIsEditingMaxMembers(true)}
                              className={`${secondaryActionClass}`}
                            >
                              <Edit3 size={16} aria-hidden />
                              Edit Max Capacity
                            </button>
                          )}
                        </div>

                        {isEditingMaxMembers ? (
                          <div className="space-y-5">
                            <div className={`flex flex-wrap gap-2 transition-opacity duration-300 ${animateMembers ? 'animate-pulse' : ''}`}>
                              {[...Array(Number(newMaxMembersValue))].map((_, i) => (
                                <div
                                  key={i}
                                  className={`flex h-8 w-8 items-center justify-center rounded-full ${
                                    i < circle.currentMembers
                                      ? 'border-2 border-slate-300 bg-white text-soot'
                                      : 'border border-paper-line bg-stone-100 text-stone-400'
                                  } ${animateMembers ? 'animate-bounce' : ''}`}
                                  style={{ animationDelay: `${i * 50}ms` }}
                                >
                                  <Users size={14} />
                                </div>
                              ))}
                            </div>

                            <div className="space-y-3">
                              <div className="flex flex-wrap items-center justify-between gap-3">
                                <span className="text-sm font-medium text-soot">
                                  {newMaxMembersValue} members maximum
                                </span>
                                <span className="text-sm text-soot-2">
                                  Min {Math.max(3, circle.currentMembers)} / Max 20
                                </span>
                              </div>
                              <input
                                type="range"
                                min={Math.max(3, circle.currentMembers)}
                                max={20}
                                value={newMaxMembersValue}
                                onChange={(e) => {
                                  setNewMaxMembersValue(e.target.value);
                                  setAnimateMembers(true);
                                  setTimeout(() => setAnimateMembers(false), 600);
                                }}
                                className="h-2 w-full cursor-pointer appearance-none rounded-lg bg-stone-200 accent-slate-900"
                              />
                            </div>

                            <div className={`rounded-2xl p-3 text-base ${
                              getCircleSizeCategory(Number(newMaxMembersValue)) === 'small'
                                ? 'bg-emerald-50 text-emerald-800'
                                : getCircleSizeCategory(Number(newMaxMembersValue)) === 'medium'
                                  ? 'bg-sky-50 text-sky-800'
                                  : 'bg-violet-50 text-violet-800'
                            }`}>
                              <p className="font-medium">
                                {recommendedRanges[getCircleSizeCategory(Number(newMaxMembersValue))].label}
                              </p>
                              <p className="mt-1">
                                {recommendedRanges[getCircleSizeCategory(Number(newMaxMembersValue))].description}
                              </p>
                            </div>

                            <div className="flex flex-wrap justify-end gap-3">
                              <button
                                onClick={() => {
                                  setIsEditingMaxMembers(false);
                                  setNewMaxMembersValue(circle.maxMembers);
                                }}
                                disabled={isSavingMaxMembers}
                                className={`${secondaryActionClass}`}
                              >
                                Cancel
                              </button>
                              <button
                                onClick={handleSaveMaxMembers}
                                disabled={isSavingMaxMembers || Number(newMaxMembersValue) === circle.maxMembers}
                                className={`${primaryActionClass}`}
                              >
                                {isSavingMaxMembers ? (
                                  <span className="flex items-center">
                                    <svg className="h-4 w-4 animate-spin" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                                    </svg>
                                    Saving...
                                  </span>
                                ) : 'Save Changes'}
                              </button>
                            </div>
                          </div>
                        ) : (
                          circle.isActive && (
                            <p className="text-sm text-soot-2">Capacity cannot be changed while the circle is active.</p>
                          )
                        )}
                      </div>
                    </div>
                        </div>
                      </More>
                    </div>

                    {/* Circle Token Routing Configuration */}
                    <div ref={(element) => setManageSectionRef('tools', element)} className="scroll-mt-24">
                      <More id="manage-more-coin" summary="Circle coin and wallet">
                        {circle && <CircleRoutingSettings
                          circle={circle}
                          totalLocalDisplay={manageCustodyUsdcTotalLocalDisplay}
                          securityDepositLocalDisplay={manageCustodyUsdcSecurityDepositLocalDisplay}
                          contributionLocalDisplay={manageCustodyUsdcContributionLocalDisplay}
                        />}
                      </More>
                    </div>

                    <More summary="Circle number">
                      <p className="max-w-prose text-base leading-relaxed text-soot-2">
                        The circle&rsquo;s number on the network. Support may ask you for it.
                      </p>
                      <div className="mt-3 flex items-center gap-2 rounded-2xl bg-paper-sunk p-3">
                        <p dir="ltr" className="min-w-0 flex-1 break-all font-mono text-sm text-soot" title={shortenId(id as string)}>
                          {id as string}
                        </p>
                        <button
                          onClick={() => copyToClipboard(id as string, 'id')}
                          className={iconButtonClass}
                          aria-label={copiedId ? 'Copied!' : 'Copy Circle ID'}
                        >
                          {copiedId ? <Check size={20} className="text-leaf-700" aria-hidden /> : <Copy size={20} aria-hidden />}
                        </button>
                      </div>
                    </More>

                    {/* WhatsApp Integration Section */}
                    <More summary="WhatsApp updates">
                      {circle && account && (
                        <WhatsAppCircleIntegration
                          circleId={id as string}
                          adminAddress={userAddress || ''}
                          account={account}
                          isAdmin={Boolean(userAddress && circle.admin === userAddress)}
                          onLinked={(status) => {
                            if (status) {
                              toast.success('Circle linked to WhatsApp!');
                            }
                          }}
                        />
                      )}
                    </More>

                    {!circle.isActive && !migrationRatification ? (
                      <More summary="Bring an existing circle">
                        <p className="mb-4 max-w-prose text-base leading-relaxed text-soot-2">
                          Moving a group that is already part-way through its rotation?
                          Record where it stands so it carries on from there instead of
                          starting over.
                        </p>
                        <CircleMigrationPanel
                          members={members}
                          adminAddress={circle.admin}
                          memberNames={memberNameMap}
                          shortenAddress={shortenAddress}
                          ratification={migrationRatification}
                          isBusy={isMigrationBusy || loading}
                          onDeclare={handleDeclareMigrationState}
                          onClear={handleClearMigrationState}
                        />
                      </More>
                    ) : null}
                  </div>
                </div>

                {/* Smart Goals Section: renders only for a circle with a goal */}
                {circle && typeof id === 'string' && (
                  <MilestonesManageCard
                    className={sectionCardClass}
                    circleId={id}
                    network={getCurrentNetwork() as NetworkType}
                    isAdmin={Boolean(userAddress && circle.admin === userAddress)}
                  />
                )}
              </div>
            ) : loadError ? (
              <EmptyState
                title={<>Couldn&apos;t load this circle just now</>}
                action={
                  <button
                    type="button"
                    onClick={() => {
                      void fetchCircleDetails();
                    }}
                    className={buttonClass({ tone: 'ink' })}
                  >
                    <RefreshCw className="h-5 w-5" aria-hidden />
                    Try again
                  </button>
                }
              >
                <p>
                  The network did not answer when we read this circle. That is not
                  the same as the circle being gone, so try again in a moment.
                </p>
              </EmptyState>
            ) : (
              <EmptyState
                title="Circle not found"
                action={
                  <ButtonLink href="/dashboard" tone="quiet">
                    Back to Dashboard
                  </ButtonLink>
                }
              />
            )}
      </Screen>

      <Sheet
        open={!!sheetMember}
        onClose={() => setSelectedMobileMember(null)}
        title={sheetMemberLabel?.primary ?? ''}
        description={sheetMemberLabel?.secondary ? <span dir="ltr" className="font-mono text-sm">{sheetMemberLabel.secondary}</span> : undefined}
      >
            {sheetMember && sheetMemberLabel && (
              <>
                    <div className="mb-4 flex flex-wrap items-center gap-2">
                      {organizerTagShown(
                        sheetMember.address === circle?.admin,
                        sheetMemberLabel,
                      ) && (
                        <span className="inline-flex rounded-full bg-paper-sunk px-3 py-1 text-sm font-medium text-soot-2">
                          Organizer
                        </span>
                      )}
                      <span className={`inline-flex rounded-full px-3 py-1 text-sm font-medium ${
                        sheetMember.status === 'active'
                          ? 'bg-emerald-100 text-emerald-800'
                          : sheetMember.status === 'suspended'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-red-100 text-red-800'
                      }`}>
                        {sheetMember.status.charAt(0).toUpperCase() + sheetMember.status.slice(1)}
                      </span>
                    </div>

                  {(() => {
                    const contributionState = getMemberContributionState(sheetMember);
                    const roundChip = memberRoundChip(sheetMember, contributionState);
                    return (
                      <Facts
                        items={[
                          {
                            label: 'Payout position',
                            value: sheetMember.position !== undefined ? sheetMember.position + 1 : 'Not set',
                          },
                          {
                            label: 'Security deposit',
                            value:
                              recoveryStopped === true
                                ? refundedMemberAddresses.has(sheetMember.address.toLowerCase())
                                  ? 'Deposit returned'
                                  : '—'
                                : sheetMember.depositPaid
                                  ? 'Paid'
                                  : 'Pending',
                          },
                          ...(circle?.paused && recoveryStopped !== true
                            ? []
                            : roundChip === 'paid' || roundChip === 'unpaid'
                              ? [
                                  {
                                    label: 'Contribution',
                                    value: roundChip === 'paid' ? 'Paid this round' : 'Not yet paid this round',
                                  },
                                ]
                              : roundChip === null && circleRunning
                                ? [
                                    {
                                      label: 'Contribution',
                                      value: (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setSelectedMobileMember(null);
                                            scrollToManageSection('rounds');
                                          }}
                                          className="min-h-[44px] font-semibold underline decoration-slate-300 underline-offset-4 hover:decoration-soot"
                                        >
                                          See {tr('manage.rounds.title')}
                                        </button>
                                      ),
                                      note: 'Who has paid this round is listed there.',
                                    },
                                  ]
                                : [
                                    {
                                      label: 'Contribution',
                                      value: contributionState.label,
                                      note: contributionState.detail,
                                    },
                                  ]),
                          {
                            label: 'Joined',
                            value: sheetMember.joinDate ? formatDate(sheetMember.joinDate) : 'Unknown',
                          },
                        ]}
                      />
                    );
                  })()}

                  {(() => {
                    const memberManagementAction = getMemberManagementAction(sheetMember);

                    if (!memberManagementAction) {
                      return (
                        <p className="mt-5 rounded-2xl bg-paper-sunk px-4 py-3.5 text-base text-soot-2">
                          No member action is currently available for this record.
                        </p>
                      );
                    }

                    return (
                      <div className="mt-5 rounded-2xl bg-paper-sunk p-4">
                        <p className="text-base font-semibold text-soot">Organizer action</p>
                        <p className="mt-1 text-base text-soot-2">
                          {memberManagementAction.helperText}
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedMobileMember(null);
                            memberManagementAction.onClick();
                          }}
                          disabled={memberManagementAction.isDisabled}
                          className={`${buttonClass({ tone: 'ink' })} mt-4 w-full`}
                        >
                          {memberManagementAction.buttonText}
                        </button>
                      </div>
                    );
                  })()}

                  <div className="mt-5">
                    <More summary="Technical details">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className={sectionEyebrowClass}>Member Address</p>
                          <p dir="ltr" className="mt-1 break-all font-mono text-sm text-soot">
                            {sheetMember.address}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => copyPlainText(sheetMember.address, 'Member address copied to clipboard!')}
                          className={iconButtonClass}
                          aria-label="Copy member address"
                        >
                          <Copy className="h-5 w-5" aria-hidden />
                        </button>
                      </div>
                      <div className="mt-4 flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className={sectionEyebrowClass}>Member Contract Address</p>
                          <p dir="ltr" className="mt-1 break-all font-mono text-sm text-soot">
                            {sheetMember.memberObjectId ?? 'Unavailable'}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => sheetMember.memberObjectId
                            ? copyPlainText(sheetMember.memberObjectId, 'Member contract address copied to clipboard!')
                            : undefined}
                          disabled={!sheetMember.memberObjectId}
                          className={iconButtonClass}
                          aria-label="Copy member contract address"
                        >
                          <Copy className="h-5 w-5" aria-hidden />
                        </button>
                      </div>
                    </More>
                  </div>
              </>
            )}
      </Sheet>

      {/* Add the confirmation modal at the end of the component */}
      <ConfirmationModal
        isOpen={confirmationModal.isOpen}
        onClose={() => setConfirmationModal(prev => ({ ...prev, isOpen: false }))}
        onConfirm={() => {
          // Close FIRST, then run the action.
          //
          // Some handlers chain a second confirmation — handleResumeCycle
          // opens one to spell out that resuming resets every member's
          // deposit. Closing afterwards clobbered it: the close ran against
          // the state the handler had just set, so the second dialog opened
          // and shut in the same tick and its transaction was never sent.
          // Resume Cycle therefore did nothing at all, stranding every circle
          // paused at the end of every round.
          //
          // Ordering it this way makes the queued close land first and any
          // dialog the handler opens win, while a handler that opens nothing
          // still just closes.
          setConfirmationModal(prev => ({ ...prev, isOpen: false }));
          confirmationModal.onConfirm();
        }}
        title={confirmationModal.title}
        message={confirmationModal.message}
        confirmText={confirmationModal.confirmText}
        cancelText="Cancel"
        confirmButtonVariant={confirmationModal.confirmButtonVariant}
      />

      {/* Premium upsell when a member-cap change exceeds the caller's plan */}
      <BillingUpsellModal
        open={!!upsell}
        onClose={() => setUpsell(null)}
        feature={upsell?.feature ?? 'maxMembers'}
        message={upsell?.message}
      />
    </>
  );
}
