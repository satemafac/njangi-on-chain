/* eslint-disable */
import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useRouter } from 'next/router';
import { useAuth } from '../contexts/AuthContext';
import Image from 'next/image';
import { SuiClient } from '@mysten/sui/client';
import { Tab } from '@headlessui/react';
import * as Tooltip from '@radix-ui/react-tooltip';
import * as Dialog from '@radix-ui/react-dialog';
import { priceService } from '../services/price-service';
import { toast } from 'react-hot-toast';
import { copyToClipboard as copyTextToClipboard, manualCopyMessage } from '@/lib/copy-to-clipboard';
import { debugLog } from '@/lib/debug-log';
import { Eye, EyeOff, Settings, Trash2, CreditCard, Coins, RefreshCw, Users, X, Copy, Link, AlertCircle, Send, Shield, Clock, CheckCircle, ExternalLink, ArrowRightLeft, ChevronDown, ChevronUp, ScrollText } from 'lucide-react';
import RampPicker from '@/components/RampPicker';
import ReceiveFundsModal from '@/components/ReceiveFundsModal';
import CashOutGuide from '@/components/CashOutGuide';
import NjangiRoundAlerts from '@/components/NjangiRoundAlerts';
import { OtherSignInHint, SignInProviderBadge } from '@/components/SignInProvider';
import NextLink from 'next/link';
import {
  joinRequestPromptFor,
  joinRequestPromptsFor,
  joinRequestPromptText,
  readPendingJoinRequests,
  type PendingJoinRequestsReading,
} from '@/lib/pending-join-requests';
import GoalPoolsSection from '@/components/goals/GoalPoolsSection';
import type { NetworkType } from '@/services/whatsapp-registry-service';
import {
  mapCurrencyCodeToIntent,
  normalizeOnrampProviderFlag,
} from '@/lib/onramp-provider';
import { RAMP_PROVIDER_LABELS, anyRampProviderEnabled, type RampProviderId } from '@/lib/ramp-geo';
import { resolveCircleLifecycleState } from '@/lib/circle-chain';
import { discoverMemberCircleIds, isCurrentMemberOrAdmin } from '@/lib/membership-discovery';
import { isGoneObjectResponse } from '@/lib/sui-read';
import {
  HISTORY_DESCRIPTION,
  HISTORY_EMPTY_TITLE,
  HISTORY_LOAD_FAILED,
  HISTORY_LOADING_OLDER,
  HISTORY_OLDER_LOAD_FAILED,
  HISTORY_RECEIVED_NOT_SHOWN,
  HISTORY_SHOW_OLDER,
  historyOlderNotice,
  historyTransactionFilter,
} from '@/lib/transaction-history-notices';
import { transactionHistoryLabel } from '@/lib/transaction-history-labels';
import {
  NO_OLDER_HISTORY,
  appendOlderHistory,
  olderHistoryAfter,
  type OlderHistory,
} from '@/lib/transaction-history-paging';
import { TRANSACTION_PAGE_LIMIT } from '@/lib/sui-graphql-transactions';
import {
  savedScanCoverage,
  scanRecentTransactions,
  transactionScanNotice,
  type TransactionCircleScan,
  type TransactionScanCoverage,
} from '@/lib/transaction-circle-scan';
import { createReadLimiter, isRateLimitedReadError, isTransientReadError } from '@/lib/read-limiter';
import { cetusService } from '@/lib/cetus-service';
import { ZkLoginClient } from '@/services/zkLoginClient';
import { isSwapsEnabled } from '@/config/feature-flags';
import { getCircleConfigFieldsByObjectId, getCircleConfigObjectId, type CircleConfigFields } from '@/lib/circle-config';
import { recordedCircleAmounts } from '@/lib/circle-amount-display';
import type { CircleCoinTerms } from '@/lib/circle-coin-terms';
import { nextPayoutView } from '@/lib/next-payout';
import { circleStartedFromFields } from '@/lib/cycle-escrow-discovery';
import { useCurrentRounds } from '@/hooks/useCurrentRounds';
import { circleIdSetKey, circlePrimaryAction } from '@/lib/circle-primary-action';
import { useIdKeyedReadings } from '@/hooks/useIdKeyedReadings';
import {
  circleAmountView,
  readCircleCoinTerms,
  readStoredCircleAmounts,
  storeCircleAmounts,
  type StoredCircleAmounts,
} from '@/lib/circle-card-amounts';
import { getReadingSuiClient } from '@/lib/reading-sui-client';
import type { NetworkType as CoinTermsNetworkType } from '@/config/public-env';
import { clearWalletBalanceCache, refreshWalletBalances } from '@/lib/wallet';
import { walletTotalBalance } from '@/lib/address-balance';
import {
  afterBalanceRead,
  isWalletBalanceKnown,
  type WalletBalanceStatus,
} from '@/lib/wallet-balance-status';
import {
  buildWalletCoins,
  findSupportedWalletCoin,
  walletCoinAmount,
  type WalletCoin,
} from '@/lib/wallet-coins';
import { readWalletBalancesViaGraphql, type WalletBalanceReading } from '@/lib/wallet-balances';
import {
  readDynamicFieldsViaGraphql,
  readDynamicFieldsViaJsonRpc,
  type DynamicFieldReading,
} from '@/lib/dynamic-fields-graphql';
import {
  formatBaseUnits,
  formatBaseUnitsForDisplay,
  parseCoinAmount,
  resolveSupportedCoin,
  supportedCoinBySymbol,
  UNSUPPORTED_COIN_LABEL,
} from '@/lib/supported-coins';
import type { FundingBalances } from '@/lib/funds-arrival';
import type { CoinbaseAssetIntent } from '@/types/coinbase-onramp';
import {
  getPackageId,
  getPackageLookupIdsForCurrentNetwork,
  getUserPackageIds,
} from '../services/circle-service';
// Use alias path for the modal import
import ConfirmationModal from '@/components/ConfirmationModal';
import { isNetworkSwitchEnabled } from '@/config/feature-flags';
import { useTranslation } from '@/hooks/useTranslation';
import { useLiveCircleLifecycle } from '@/hooks/useLiveCircleLifecycle';
import { useListedCircleStops } from '@/hooks/useListedCircleStops';
import { useSentJoinRequests } from '@/hooks/useSentJoinRequests';
import { sentJoinRequestText } from '@/lib/sent-join-requests';
import {
  listedCircleStatus,
  withFreshLifecycles,
  type ListedCircleStatusTone,
  type ListedCircleStop,
} from '@/lib/circle-list-status';
import {
  getCurrentNetwork,
  getCurrentNetworkConfig, 
  getNetworkConfig,
  type NetworkConfig,
  getCurrentRpcUrl, 
  getCurrentPackageId,
  setCurrentNetwork
} from '../services/network-config';
import {
  getSuiClientFromPool,
  clearSuiClientPool,
  batchFetchCircleObjects,
  batchQueryEvents,
  getCachedCircleObject,
  setCachedCircleObject,
  clearStaleCircleCache
} from '../services/circle-service';
import {
  getRpcCandidateUrls,
  getSuiRpcErrorMessage,
  isRateLimitedSuiRpcError,
} from '@/services/sui-rpc-failover';
import { resolveCustodyWalletId } from '@/lib/custody-wallet-discovery';
import { isResolvedSuiObjectId } from '@/lib/sui-object-id';
import {
  memberDepositPromptFor,
  memberDepositPromptsFor,
  readMemberDeposit,
  type MemberDepositReading,
} from '@/lib/member-deposit-prompt';
import { circleReadings } from '@/lib/circle-reading-limiter';
import {
  addEventLeads,
  addsNewCircles,
  addReceiptLead,
  circleLeadKey,
  createProgressiveCircleReads,
  emptyCircleLeads,
  mergeCirclesById,
  oncePerKey,
  type CircleLead,
  type ProgressiveCircleReads,
} from '@/lib/progressive-circle-load';
import {
  CIRCLE_LIST_FINDING_BODY,
  CIRCLE_LIST_FINDING_TITLE,
  CIRCLE_LIST_STILL_LOADING,
  circleCountText,
  circleListLoadStatus,
  circleSummaryText,
  circleTotalChipText,
} from '@/lib/circle-list-loading';
import { preloadV2Reads } from '@/lib/v2-read-source';

// Global type declaration for network config
declare global {
  interface Window {
    CURRENT_NETWORK_CONFIG?: {
      rpcUrl: string;
      packageId: string;
      usdcAddress: string;
      networkName: string;
      enoki: {
        apiKey: string | undefined;
        baseUrl: string;
        graphqlUrl: string;
      };
    };
  }
}

// RPC endpoint blacklisting and rotation
interface BlacklistedEndpoint {
  url: string;
  blacklistedUntil: number;
  reason: string;
}

const blacklistedEndpoints = new Map<string, BlacklistedEndpoint>();
const BLACKLIST_DURATION = 10 * 60 * 1000; // 10 minutes

// Helper function to blacklist an RPC endpoint
const blacklistEndpoint = (url: string, reason: string) => {
  const blacklistedUntil = Date.now() + BLACKLIST_DURATION;
  blacklistedEndpoints.set(url, { url, blacklistedUntil, reason });
  console.warn(`🚫 Blacklisted RPC endpoint ${url} until ${new Date(blacklistedUntil).toLocaleTimeString()}: ${reason}`);
};

// Helper function to check if endpoint is blacklisted
const isEndpointBlacklisted = (url: string): boolean => {
  const blacklisted = blacklistedEndpoints.get(url);
  if (!blacklisted) return false;

  if (Date.now() > blacklisted.blacklistedUntil) {
    // Blacklist period expired, remove it
    blacklistedEndpoints.delete(url);
    debugLog(`✅ RPC endpoint ${url} removed from blacklist`);
    return false;
  }

  return true;
};

// Enhanced helper function to get RPC URL with blacklisting and rotation
const getJsonRpcUrl = (fallbackIndex: number = 0, excludeBlacklisted: boolean = true): string => {
  const currentNetwork = getCurrentNetwork();
  let rpcUrls = getRpcCandidateUrls(currentNetwork);

  // Filter out blacklisted endpoints if requested
  if (excludeBlacklisted) {
    const originalLength = rpcUrls.length;
    rpcUrls = rpcUrls.filter(url => !isEndpointBlacklisted(url));

    if (rpcUrls.length === 0) {
      console.warn('⚠️ All RPC endpoints are blacklisted, using original list');
      rpcUrls = getRpcCandidateUrls(currentNetwork);
    } else if (rpcUrls.length < originalLength) {
      debugLog(`📍 Filtered out ${originalLength - rpcUrls.length} blacklisted RPC endpoints`);
    }
  }

  const rpcUrl = rpcUrls[fallbackIndex % rpcUrls.length];

  // Validate URL format
  try {
    new URL(rpcUrl);
    return rpcUrl;
  } catch (error) {
    console.error('Invalid RPC URL:', rpcUrl);
    // Try next fallback
    if (fallbackIndex < rpcUrls.length - 1) {
      return getJsonRpcUrl(fallbackIndex + 1, excludeBlacklisted);
    }
    // Final fallback based on network
    return getRpcCandidateUrls(currentNetwork)[0];
  }
};

const isNetworkTransportError = (error: unknown): boolean => {
  const errorMessage = getSuiRpcErrorMessage(error);
  return (
    errorMessage.includes('Failed to fetch') ||
    errorMessage.includes('Network request failed') ||
    errorMessage.includes('fetch failed')
  );
};

const isObjectNotFoundError = (error: unknown): boolean => {
  const errorMessage = getSuiRpcErrorMessage(error);
  return (
    errorMessage.includes('not found') ||
    errorMessage.includes('does not exist') ||
    errorMessage.includes('Object does not exist') ||
    errorMessage.includes('404')
  );
};

const isCrossPackageQueryError = (error: unknown): boolean => {
  const errorMessage = getSuiRpcErrorMessage(error);
  return (
    errorMessage.includes('Could not find the referenced transaction events') ||
    errorMessage.includes('referenced transaction') ||
    (errorMessage.includes('TransactionDigest') && errorMessage.includes('not found'))
  );
};

// Some transactions in a user's history (e.g. system txs, or txs whose effects
// a given fullnode hasn't fully materialized) have empty effects. Asking that
// node for balance/object changes then fails with an InvalidParams error. This
// is a data condition, not a bug — degrade the affected page gracefully rather
// than surfacing it as a runtime error overlay.
const isEmptyEffectsError = (error: unknown): boolean => {
  const errorMessage = getSuiRpcErrorMessage(error).toLowerCase();
  return (
    errorMessage.includes('unable to derive balance/object changes because effect is empty') ||
    errorMessage.includes('effect is empty')
  );
};

const isGracefulDashboardQueryError = (error: unknown): boolean => (
  isRateLimitedSuiRpcError(error) ||
  isNetworkTransportError(error) ||
  isObjectNotFoundError(error) ||
  isCrossPackageQueryError(error) ||
  isEmptyEffectsError(error)
);

// Global request queue and rate limiting
interface QueuedRequest {
  apiCall: () => Promise<any>;
  operationName: string;
  priority: number; // Lower numbers = higher priority
  resolve: (value: any) => void;
  reject: (error: Error) => void;
}

class RateLimitedRequestQueue {
  private queue: QueuedRequest[] = [];
  private activeRequests = 0;
  private readonly maxConcurrent = 2; // Allow 2 concurrent requests with official RPC
  private readonly baseDelay = 1000; // 1 second delay - official RPC is more lenient
  private lastRequestTime = 0;
  private globalPauseUntil = 0; // Global pause timestamp
  private readonly GLOBAL_PAUSE_DURATION = 30000; // 30 second pause after 429
  
  async enqueue<T>(
    apiCall: () => Promise<T>,
    operationName: string,
    priority: number = 5
  ): Promise<T> {
    return new Promise((resolve, reject) => {
      this.queue.push({
        apiCall,
        operationName,
        priority,
        resolve,
        reject
      });

      // Sort by priority (lower numbers first)
      this.queue.sort((a, b) => a.priority - b.priority);

      // Trigger queue processing - catch to prevent unhandled rejections
      this.processQueue().catch(e => console.error('Error starting queue processing:', e));
    });
  }
  
  // Method to trigger global pause when 429 occurs
  private triggerGlobalPause() {
    this.globalPauseUntil = Date.now() + this.GLOBAL_PAUSE_DURATION;
    console.warn(`🚫 Global API pause triggered for ${this.GLOBAL_PAUSE_DURATION / 1000} seconds due to 429 error`);
  }

  private async processQueue() {
    // Wrap entire method to ensure errors never escape to global handler
    try {
      // Check if we're in a global pause period
      const now = Date.now();
      if (now < this.globalPauseUntil) {
        const remainingPause = this.globalPauseUntil - now;
        debugLog(`⏸️ Global pause active, waiting ${Math.ceil(remainingPause / 1000)}s before processing requests`);
        setTimeout(() => this.processQueue().catch(() => {}), Math.min(remainingPause, 5000));
        return;
      }

      if (this.activeRequests >= this.maxConcurrent || this.queue.length === 0) {
        return;
      }

      const request = this.queue.shift()!;
      this.activeRequests++;

      try {
        // Ensure minimum delay between requests
        const timeSinceLastRequest = Date.now() - this.lastRequestTime;
        const remainingDelay = this.baseDelay - timeSinceLastRequest;

        if (remainingDelay > 0) {
          await new Promise(resolve => setTimeout(resolve, remainingDelay));
        }

        this.lastRequestTime = Date.now();

        // Execute the API call - any error will be caught below
        const result = await request.apiCall();
        request.resolve(result);
      } catch (error) {
        // Check if this is a 429 error and trigger global pause
        if (isRateLimitedSuiRpcError(error)) {
          this.triggerGlobalPause();
        }

        // Reject the promise - caller's try-catch will handle it
        request.reject(error as Error);
      } finally {
        this.activeRequests--;
        // Process next request - wrap in catch to prevent unhandled rejections
        setTimeout(() => this.processQueue().catch(e => console.error('Queue processing error:', e)), 500);
      }
    } catch (outerError) {
      // Ultimate safety net - log but never throw
      console.error('CRITICAL: Unhandled error in processQueue:', outerError);
    }
  }
}

const globalRequestQueue = new RateLimitedRequestQueue();

// NJA-4877: the circle load's GraphQL list reads (the transaction scan's pages
// and the per-package wallet lookups) go through this limiter, not the queue
// above. The queue's spacing was most of the load's time, and its 429 pause
// never saw a GraphQL 429. Here reads start at once, four at a time, and only
// a failed read waits: a rate-limited one 1 s, 3 s, then 6 s (the public
// GraphQL service's limit was seen to outlast 4 s), one that failed in transit
// (a 5xx, a dropped connection, a timeout) 1 s, then 3 s, as the queue's
// retries let one blip pass. One still failing after that fails: the scan
// ends as a degraded load, never as a shorter history.
const circleListReads = createReadLimiter({
  concurrency: 4,
  backoffMs: [1000, 3000, 6000],
  isRateLimited: isRateLimitedReadError,
  isTransient: isTransientReadError,
  transientBackoffMs: [1000, 3000],
});

// The first load's per-package event queries (CircleCreated, MemberJoined,
// MemberRemoved over every package of the lineage) go through the same
// limiter (NJA-4877). On their own they retried after 0.5 s and 1 s, shorter
// than the GraphQL service's limit lasts, so a first load in a browser ended
// with packages unread. batchQueryEvents is told to try once: the limiter
// does the retrying.
const withCircleListEventReads = (client: SuiClient): SuiClient =>
  ({
    queryEvents: (input: Parameters<SuiClient['queryEvents']>[0]) =>
      circleListReads.run(() => client.queryEvents(input)),
  }) as unknown as SuiClient;

// Cache for getUserPackageIds to avoid repeated expensive queries
const userPackageIdsCache = new Map<string, { 
  packageIds: string[], 
  timestamp: number 
}>();
const PACKAGE_IDS_CACHE_TTL = 5 * 60 * 1000; // 5 minutes cache

// Cached version of getUserPackageIds
const getCachedUserPackageIds = async (userAddress: string): Promise<string[]> => {
  const cacheKey = userAddress;
  const cached = userPackageIdsCache.get(cacheKey);
  const now = Date.now();
  
  // Return cached result if still valid
  if (cached && (now - cached.timestamp < PACKAGE_IDS_CACHE_TTL)) {
    debugLog(`🎯 Using cached package IDs for user ${userAddress.slice(0, 6)}...`);
    return cached.packageIds;
  }
  
  // Fetch fresh package IDs
  debugLog(`🔍 Fetching fresh package IDs for user ${userAddress.slice(0, 6)}...`);
  try {
    const packageIds = await getUserPackageIds(userAddress);
    
    // Cache the result
    userPackageIdsCache.set(cacheKey, {
      packageIds,
      timestamp: now
    });
    
    return packageIds;
  } catch (error) {
    console.warn('Error getting user package IDs, using fallback:', error);
    // Fall back to the full current-network lineage, not just one package ID.
    return getPackageLookupIdsForCurrentNetwork(getPackageId());
  }
};

// Enhanced retry function with 429 rate limiting detection, RPC rotation, and blacklisting
const retryApiCall = async (
  apiCall: () => Promise<any>,
  maxRetries: number = 3,
  baseDelay: number = 1000,
  operationName: string = 'API call',
  priority: number = 5,
  currentRpcUrl?: string,
  gracefulFailure: boolean = false // If true, return null instead of throwing for expected errors
): Promise<any> => {
  let lastError: Error | null = null;
  let lastExpectedHandledError = false;
  let rpcRotationAttempted = false;

  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      debugLog(`${operationName} attempt ${attempt + 1}/${maxRetries}`);

      // Use the rate-limited queue for all requests
      const result = await globalRequestQueue.enqueue(apiCall, operationName, priority);

      if (attempt > 0) {
        debugLog(`${operationName} succeeded after ${attempt + 1} attempts`);
      }
      return result;
    } catch (error) {
      lastError = error as Error;
      const errorMessage = getSuiRpcErrorMessage(error);

      // Enhanced error categorization with 429 detection and multi-package support
      const isRateLimited = isRateLimitedSuiRpcError(error);
      const isNetworkError = isNetworkTransportError(error);
      const isObjectNotFound = isObjectNotFoundError(error);
      const isCrossPackageError = isCrossPackageQueryError(error);
      const isEmptyEffects = isEmptyEffectsError(error);
      const isExpectedHandledError =
        gracefulFailure || isRateLimited || isNetworkError || isObjectNotFound || isCrossPackageError || isEmptyEffects;
      lastExpectedHandledError = isExpectedHandledError;

      if (isExpectedHandledError) {
        console.warn(`${operationName} failed (attempt ${attempt + 1}): ${errorMessage}`);
      } else {
        console.error(`${operationName} failed (attempt ${attempt + 1}):`, error);
      }

      // Handle 429 errors with blacklisting and RPC rotation
      if (isRateLimited) {
        // Blacklist the current RPC endpoint if we know which one it is
        if (currentRpcUrl) {
          blacklistEndpoint(currentRpcUrl, '429 Rate Limited');
        }

        // On the first 429 error, try rotating to a different RPC endpoint
        if (!rpcRotationAttempted && attempt < maxRetries - 1) {
          rpcRotationAttempted = true;
          debugLog(`🔄 ${operationName} - Attempting RPC rotation due to 429 error`);

          // Get a different RPC URL (blacklisted ones will be filtered out)
          const newRpcUrl = getJsonRpcUrl(1, true); // Start from index 1 to get different URL
          if (newRpcUrl !== currentRpcUrl) {
            debugLog(`🌍 ${operationName} - Switching RPC from ${currentRpcUrl} to ${newRpcUrl}`);

            // Create new API call with different RPC URL
            // Note: This requires the apiCall to be re-created with new RPC URL
            // For now, we'll still apply the delay but this gives us the framework for RPC switching
          }
        }

        // Exponential backoff for rate limiting: 10s, 30s, 90s, 300s (5 min)
        if (attempt < maxRetries - 1) {
          const rateLimitDelays = [10000, 30000, 90000, 300000];
          const delay = rateLimitDelays[Math.min(attempt, rateLimitDelays.length - 1)];

          console.warn(`${operationName} - Rate limited (429). Waiting ${delay}ms before retry ${attempt + 2}/${maxRetries}`);
          await new Promise(resolve => setTimeout(resolve, delay));
          continue;
        }
      }

      // Network mismatch detection - if object not found, it might be on different network
      if (isObjectNotFound) {
        console.warn(`${operationName} - Object not found, might be network mismatch. Skipping retries.`);
        throw new Error(`Network mismatch: Object not found on current network (${getCurrentNetwork()})`);
      }

      // Cross-package error detection - transaction events from different package deployment
      if (isCrossPackageError) {
        console.warn(`${operationName} - Cross-package error detected. This might be from a different package deployment. Skipping retries.`);
        throw new Error(`Cross-package error: Referenced transaction events not found with current package ID (this is expected for multi-package queries)`);
      }

      // Handle other network errors with standard exponential backoff
      if (attempt < maxRetries - 1 && (isNetworkError) && !isObjectNotFound && !isCrossPackageError) {
        const delay = baseDelay * Math.pow(2, attempt) + Math.random() * 500; // Reduced jitter
        debugLog(`Retrying ${operationName} in ${delay}ms...`);
        await new Promise(resolve => setTimeout(resolve, delay));
      } else if (attempt === maxRetries - 1) {
        if (lastExpectedHandledError) {
          console.warn(`${operationName} failed after ${maxRetries} attempts`);
        } else {
          console.error(`${operationName} failed after ${maxRetries} attempts`);
        }
        break;
      } else {
        // Non-retryable error, don't retry
        debugLog(`${operationName} - Non-retryable error, stopping attempts`);
        break;
      }
    }
  }

  // Handle graceful failure mode for cross-package queries
  if (gracefulFailure && lastError) {
    // These are expected errors for cross-package/cross-network queries and
    // supplementary lookups that should not break the whole dashboard load.
    if (isGracefulDashboardQueryError(lastError)) {
      debugLog(`${operationName} - Graceful failure: returning empty result for expected cross-package error`);
      return { data: [] }; // Return empty result instead of throwing
    }
  }

  throw lastError || new Error(`${operationName} failed after ${maxRetries} attempts`);
};

// Badge colours for listedCircleStatus's tones (here, not in src/lib, which
// Tailwind does not scan).
const LISTED_CIRCLE_STATUS_CLASS: Record<ListedCircleStatusTone, string> = {
  active: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  inactive: 'border-amber-200 bg-amber-50 text-amber-700',
  unknown: 'border-stone-200 bg-stone-100 text-slate-600',
};

// Circle type definition
interface Circle {
  id: string;
  name: string;
  admin: string;
  contributionAmount: number;
  contributionAmountUsd: number; // This will now represent local currency amount
  currencyType?: string; // Add currency type field
  securityDeposit: number;
  securityDepositUsd: number; // This will now represent local currency amount
  cycleLength: number;
  cycleDay: number;
  maxMembers: number;
  currentMembers: number;
  nextPayoutTime: number;
  memberStatus: 'active' | 'suspended' | 'exited';
  isAdmin: boolean;
  isActive: boolean;
  /**
   * Paused circles are ACTIVE but not collecting this round. Dropping this
   * made a paused circle render as plain "Active" and let round alerts
   * prompt "you have a share to pay" for a circle that is not collecting.
   */
  isPausedAfterCycle?: boolean;
  currentCycle?: number;
  /**
   * For a circle that has not started: whether it was stopped before Start,
   * as read after paint (useListedCircleStops). 'pending' until the read is
   * back, null when it failed. Never saved: the saved list takes only the
   * lifecycle fields.
   */
  stopped?: ListedCircleStop;
  walletId?: string; // Add optional wallet ID
  createdAt?: number; // Add creation timestamp for better sorting
  transactionDigest?: string; // Add transaction digest for reference
  packageId?: string; // Package ID used to create this circle (for cross-version compatibility)
  /**
   * The circle's own recorded amounts and currency as read (CircleConfig,
   * then its creation record), for the cards' amounts (circle-card-amounts.ts).
   * Absent on a circle cached before they were stored: read as not recorded.
   */
  recordedAmounts?: StoredCircleAmounts;
}

// Type definitions for SUI event payloads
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

// Enhanced MemberJoined event interface with comprehensive member information
interface MemberJoinedEvent {
  circle_id: string;
  member: string;
  position?: number;
  member_status?: number;                 // Optional on older deployments
  currency_type?: string;                 // Currency code (e.g., "USD", "XAF", "NGN")
  contribution_amount_local?: string;     // Contribution amount in local currency
  security_deposit_local?: string;        // Security deposit in local currency
  deposit_paid?: boolean;                 // Whether the member has paid their deposit
  joined_at?: string;                     // Timestamp when member joined (as string from blockchain)
}

// MemberRemoved event interface - emitted when admin removes a member
interface MemberRemovedEvent {
  circle_id: string;
  member: string;
  removed_by: string;
  deposit_returned: boolean;
  deposit_amount: string;
  timestamp: string;
}

const mergeDiscoveredCircleEvents = (primaryEvents: any[], supplementalEvents: any[]): any[] => {
  const mergedEvents = new Map<string, any>();

  const getEventKey = (event: any): string => {
    const txDigest = event?.id?.txDigest;
    const eventSeq = event?.id?.eventSeq;
    if (txDigest && eventSeq != null) {
      return `${txDigest}:${eventSeq}`;
    }

    const eventType = typeof event?.type === 'string' ? event.type : 'unknown';
    const circleId = (event?.parsedJson as { circle_id?: string } | undefined)?.circle_id ?? 'unknown';
    return `${eventType}:${circleId}:${event?.timestampMs ?? ''}`;
  };

  for (const event of [...primaryEvents, ...supplementalEvents]) {
    mergedEvents.set(getEventKey(event), event);
  }

  return Array.from(mergedEvents.values()).sort(
    (left, right) => Number(right?.timestampMs || 0) - Number(left?.timestampMs || 0),
  );
};

interface CustodyDepositedEvent {
  circle_id: string;
  member: string;
  amount: string;
  operation_type: number;
  wallet_id: string;
}

// Add these type definitions at the top of the file with other interfaces
interface TransactionBlock {
  transactions?: Array<{
    kind: string;
    target: string;
    arguments: Array<{
      kind: string;
      index: number;
      type: string;
      value: string;
    }>;
  }>;
  moveCall?: {
    packageObjectId: string;
    module: string;
    function: string;
    typeArguments: string[];
    arguments: string[];
  };
}

interface TransactionOptions {
  showEffects: boolean;
  showEvents: boolean;
}

interface TransactionBlockPayload {
  transactionBlock: TransactionBlock;
  options: TransactionOptions;
}

type HistoryDirection = 'received' | 'sent' | 'mixed' | 'neutral';

interface TransactionHistoryAmount {
  coinType: string;
  symbol: string;
  formattedAmount: string;
  rawAmount: bigint;
  direction: 'received' | 'sent';
}

interface TransactionHistoryItem {
  digest: string;
  timestamp: Date;
  type: string;
  direction: HistoryDirection;
  sentAmounts: TransactionHistoryAmount[];
  receivedAmounts: TransactionHistoryAmount[];
  status: 'Success' | 'Failed';
  gasFee: number;
  explorerUrl: string;
}

// One page of an address's transactions: the reads hold at most 50
// (sui-graphql-transactions.ts). Older ones come a page at a time from
// "Show older transactions" (NJA-4877).
const HISTORY_FETCH_LIMIT = TRANSACTION_PAGE_LIMIT;

// SUI and the network's USDC by exact type (src/lib/supported-coins.ts).
// Every other coin is shown by name with no amount: it used to get 6 decimals
// whatever it really had.
const getHistoryTokenMetadata = (
  coinType: string,
  networkConfig: NetworkConfig,
): { symbol: string; decimals: number | null } => {
  const coin = resolveSupportedCoin(coinType, networkConfig.enoki.network);
  if (coin) {
    return { symbol: coin.symbol, decimals: coin.decimals };
  }
  const name = coinType.split('::').pop()?.toUpperCase() || 'TOKEN';
  return { symbol: `${name} (${UNSUPPORTED_COIN_LABEL})`, decimals: null };
};

// Up to 4 decimals, exactly; a nonzero amount below that reads "< 0.0001".
const formatHistoryTokenAmount = (rawAmount: bigint, decimals: number | null): string => {
  if (decimals === null) return '';
  return formatBaseUnitsForDisplay(rawAmount, decimals, 4) ?? '';
};

const getNetGasFeeMist = (tx: any): bigint => {
  const gasUsed = tx.effects?.gasUsed;
  if (!gasUsed) {
    return BigInt(0);
  }

  const computationCost = BigInt(gasUsed.computationCost || 0);
  const storageCost = BigInt(gasUsed.storageCost || 0);
  const storageRebate = BigInt(gasUsed.storageRebate || 0);

  return computationCost + storageCost - storageRebate;
};

const getHistoryExplorerUrl = (network: 'mainnet' | 'testnet', digest: string): string =>
  `https://explorer.sui.io/txblock/${digest}?network=${network}`;

const extractMoveCalls = (
  tx: any,
): Array<{ module: string; functionName: string; typeArguments: string[] }> => {
  const transactions = tx.transaction?.data?.transaction?.transactions ?? [];

  return transactions.flatMap((entry: any) => {
    const moveCall = entry?.MoveCall;
    if (!moveCall) {
      return [];
    }

    return [{
      module: moveCall.module,
      functionName: moveCall.function,
      typeArguments: moveCall.type_arguments || moveCall.typeArguments || [],
    }];
  });
};

const extractFallbackAmountsFromEvents = (
  tx: any,
  userAddress: string,
  networkConfig: NetworkConfig,
  moveCalls: Array<{ module: string; functionName: string; typeArguments: string[] }>,
): Array<{ coinType: string; rawAmount: bigint }> => {
  const fallbackAmounts: Array<{ coinType: string; rawAmount: bigint }> = [];
  const normalizedUserAddress = userAddress.toLowerCase();
  const primaryTypeArg = moveCalls.find((call) => call.typeArguments.length > 0)?.typeArguments[0];
  const usesStablecoinPath = moveCalls.some(
    (call) =>
      call.functionName.includes('stablecoin') ||
      call.typeArguments.some((typeArg) => typeArg === networkConfig.coinTypes.USDC),
  );
  const defaultCoinType = primaryTypeArg ||
    (usesStablecoinPath ? networkConfig.coinTypes.USDC : networkConfig.coinTypes.SUI);

  for (const event of tx.events || []) {
    const eventType = typeof event.type === 'string' ? event.type : '';
    const parsedJson = event.parsedJson as Record<string, unknown> | undefined;
    if (!parsedJson) {
      continue;
    }

    const eventMember = typeof parsedJson.member === 'string'
      ? parsedJson.member.toLowerCase()
      : null;
    const rawAmount = parsedJson.amount != null ? BigInt(String(parsedJson.amount)) : BigInt(0);
    if (rawAmount === BigInt(0)) {
      continue;
    }

    if (
      eventType.includes('SecurityDepositReturned') &&
      eventMember === normalizedUserAddress
    ) {
      fallbackAmounts.push({
        coinType: defaultCoinType,
        rawAmount,
      });
      continue;
    }

    if (
      eventType.includes('CustodyDeposited') &&
      eventMember === normalizedUserAddress
    ) {
      fallbackAmounts.push({
        coinType:
          parsedJson.coin_type === 'stablecoin'
            ? networkConfig.coinTypes.USDC
            : defaultCoinType,
        rawAmount: -rawAmount,
      });
    }
  }

  return fallbackAmounts;
};

const buildHistoryAmounts = (
  tx: any,
  userAddress: string,
  networkConfig: NetworkConfig,
): {
  sentAmounts: TransactionHistoryAmount[];
  receivedAmounts: TransactionHistoryAmount[];
} => {
  const normalizedUserAddress = userAddress.toLowerCase();
  const moveCalls = extractMoveCalls(tx);
  const userBalanceChanges = Array.isArray(tx.balanceChanges)
    ? tx.balanceChanges
        .filter((change: any) => change.owner?.AddressOwner?.toLowerCase() === normalizedUserAddress)
        .map((change: any) => ({
          coinType: change.coinType,
          rawAmount: BigInt(change.amount),
        }))
    : [];

  const netGasFeeMist = getNetGasFeeMist(tx);
  const adjustedBalanceChanges = [...userBalanceChanges];

  if (netGasFeeMist > BigInt(0)) {
    const negativeSuiIndex = adjustedBalanceChanges.findIndex(
      (change) =>
        change.coinType === networkConfig.coinTypes.SUI &&
        change.rawAmount < BigInt(0),
    );

    if (negativeSuiIndex >= 0) {
      adjustedBalanceChanges[negativeSuiIndex] = {
        ...adjustedBalanceChanges[negativeSuiIndex],
        rawAmount: adjustedBalanceChanges[negativeSuiIndex].rawAmount + netGasFeeMist,
      };
    }
  }

  const meaningfulChanges = adjustedBalanceChanges.filter(
    (change) => change.rawAmount !== BigInt(0),
  );

  const fallbackChanges =
    meaningfulChanges.length > 0
      ? meaningfulChanges
      : extractFallbackAmountsFromEvents(tx, userAddress, networkConfig, moveCalls);

  const sentAmounts = fallbackChanges
    .filter((change) => change.rawAmount < BigInt(0))
    .map((change) => {
      const metadata = getHistoryTokenMetadata(change.coinType, networkConfig);
      const absoluteAmount = change.rawAmount * BigInt(-1);

      return {
        coinType: change.coinType,
        symbol: metadata.symbol,
        formattedAmount: formatHistoryTokenAmount(absoluteAmount, metadata.decimals),
        rawAmount: absoluteAmount,
        direction: 'sent' as const,
      };
    });

  const receivedAmounts = fallbackChanges
    .filter((change) => change.rawAmount > BigInt(0))
    .map((change) => {
      const metadata = getHistoryTokenMetadata(change.coinType, networkConfig);

      return {
        coinType: change.coinType,
        symbol: metadata.symbol,
        formattedAmount: formatHistoryTokenAmount(change.rawAmount, metadata.decimals),
        rawAmount: change.rawAmount,
        direction: 'received' as const,
      };
    });

  return { sentAmounts, receivedAmounts };
};

// The words live in transaction-history-labels.ts, where they are tested.
const getTransactionHistoryLabel = (
  tx: any,
  direction: HistoryDirection,
): string =>
  transactionHistoryLabel({
    functions: extractMoveCalls(tx).map((call) => `${call.module}::${call.functionName}`),
    eventTypes: (tx.events || []).map((event: any): string => String(event.type || '')),
    direction,
  });

type HistoryNetwork = 'mainnet' | 'testnet';

interface HistoryPageRead {
  data: any[];
  failed: boolean;
  /** Older transactions exist than the ones in `data` (NJA-4877). */
  hasNextPage: boolean;
  nextCursor: string | null;
}

// One page of the address's transactions, newest first, tried on each RPC
// candidate in turn. `cursor` reads on past a page the history already shows.
const queryHistoryWithFallback = async (
  filter: { FromAddress: string },
  operationName: string,
  network: HistoryNetwork,
  cursor: string | null,
): Promise<HistoryPageRead> => {
  const rpcCandidates = Array.from(new Set([
    getCurrentRpcUrl(),
    ...getRpcCandidateUrls(network),
  ].filter(Boolean)));
  let lastErrorMessage = 'Unknown error';

  for (const rpcUrl of rpcCandidates) {
    try {
      const client = getSuiClientFromPool(rpcUrl);
      const response = await retryApiCall(
        () => client.queryTransactionBlocks({
          filter,
          options: {
            showInput: true,
            showEvents: true,
            showEffects: true,
            showObjectChanges: false,
            showBalanceChanges: true
          },
          cursor,
          limit: HISTORY_FETCH_LIMIT,
          order: 'descending'
        }),
        2,
        1000,
        operationName,
        5,
        rpcUrl,
        false,
      );

      return {
        data: response?.data ?? [],
        failed: false,
        hasNextPage: response?.hasNextPage === true,
        nextCursor: typeof response?.nextCursor === 'string' ? response.nextCursor : null,
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      lastErrorMessage = errorMessage;

      if (
        error instanceof TypeError ||
        errorMessage.includes('Failed to fetch') ||
        errorMessage.includes('Network request failed')
      ) {
        blacklistEndpoint(rpcUrl, `${operationName} failed: ${errorMessage}`);
      }

      console.warn(`${operationName} failed on ${rpcUrl}: ${errorMessage}`);
    }
  }

  console.warn(`${operationName} failed on all RPC endpoints: ${lastErrorMessage}`);
  return { data: [], failed: true, hasNextPage: false, nextCursor: null };
};

// The history entries of one page: newest first, each transaction once.
const toTransactionHistoryItems = (
  transactions: any[],
  userAddress: string,
  network: HistoryNetwork,
): TransactionHistoryItem[] => {
  const activeNetworkConfig = getCurrentNetworkConfig();
  const mergedTransactions = new Map<string, any>();
  for (const tx of transactions) {
    if (!mergedTransactions.has(tx.digest)) {
      mergedTransactions.set(tx.digest, tx);
    }
  }

  return Array.from(mergedTransactions.values())
    .sort((a, b) => Number(b.timestampMs || 0) - Number(a.timestampMs || 0))
    .slice(0, HISTORY_FETCH_LIMIT)
    .map((tx: any): TransactionHistoryItem => {
      const timestamp = tx.timestampMs ? new Date(Number(tx.timestampMs)) : new Date();
      const { sentAmounts, receivedAmounts } = buildHistoryAmounts(
        tx,
        userAddress,
        activeNetworkConfig,
      );

      const direction: HistoryDirection =
        sentAmounts.length > 0 && receivedAmounts.length > 0
          ? 'mixed'
          : receivedAmounts.length > 0
            ? 'received'
            : sentAmounts.length > 0
              ? 'sent'
              : 'neutral';

      return {
        digest: tx.digest,
        timestamp,
        type: getTransactionHistoryLabel(tx, direction),
        direction,
        sentAmounts,
        receivedAmounts,
        status: tx.effects?.status?.status === 'success' ? 'Success' : 'Failed',
        gasFee: Number(getNetGasFeeMist(tx)) / 1_000_000_000,
        explorerUrl: getHistoryExplorerUrl(network, tx.digest),
      };
    });
};

// Declare global wallet type - updated to include all possible wallet objects
declare global {
  interface Window {
    suiWallet?: {
      // Original API methods
      constructTransaction?: (txData: {
        kind: string;
        data: {
          packageObjectId: string;
          module: string;
          function: string;
          typeArguments: string[];
          arguments: string[];
          gasBudget: number;
        }
      }) => unknown;
      
      signAndExecuteTransaction?: (tx: {
        transaction: unknown;
      }) => Promise<Record<string, unknown>>;
      
      // New API methods
      signAndExecuteTransactionBlock?: (tx: TransactionBlockPayload) => Promise<Record<string, unknown>>;
      
      signTransactionBlock?: (tx: {
        transactionBlock: TransactionBlock;
        options?: {
          showEffects?: boolean;
          showEvents?: boolean;
        };
      }) => Promise<unknown>;
      
      // General connection methods that might be required
      hasPermissions?: () => Promise<boolean>;
      requestPermissions?: () => Promise<boolean>;
      getAccounts?: () => Promise<string[]>;
    };
    
    // Alternative wallet object names used by different SUI wallet versions
    sui?: typeof Window.prototype.suiWallet;
    suix?: typeof Window.prototype.suiWallet;
    ethos?: typeof Window.prototype.suiWallet;
    suiet?: typeof Window.prototype.suiWallet;
    martian?: typeof Window.prototype.suiWallet;
  }
}

// Update the TokenIcon component to use existing SVG files for SUI and USDC
// Skeleton loading component for circle cards
const CircleCardSkeleton = () => (
  <div className="animate-pulse rounded-[28px] border border-stone-200 bg-white p-6 shadow-[0_18px_50px_-38px_rgba(15,23,42,0.35)]">
    <div className="flex items-start justify-between gap-4">
      <div className="space-y-3">
        <div className="h-4 w-20 rounded-full bg-stone-200"></div>
        <div className="h-7 w-48 rounded-full bg-stone-200"></div>
        <div className="h-4 w-32 rounded-full bg-stone-200"></div>
      </div>
      <div className="h-9 w-24 rounded-full bg-stone-200"></div>
    </div>
    <div className="mt-8 grid grid-cols-2 gap-4">
      {Array.from({ length: 4 }).map((_, index) => (
        <div key={index} className="rounded-2xl border border-stone-100 bg-stone-50 p-4">
          <div className="h-3 w-20 rounded-full bg-stone-200"></div>
          <div className="mt-3 h-5 w-28 rounded-full bg-stone-200"></div>
        </div>
      ))}
    </div>
    <div className="mt-6 flex gap-3">
      <div className="h-10 w-24 rounded-full bg-stone-200"></div>
      <div className="h-10 w-28 rounded-full bg-stone-200"></div>
    </div>
  </div>
);

const TokenIcon = ({ symbol }: { symbol: string }) => {
  // Define the path to each token icon
  const iconPath = (tokenSymbol: string): string => {
    const normalizedSymbol = tokenSymbol.toLowerCase();
    
    // Use existing SVG files for SUI and USDC
    if (normalizedSymbol === 'sui') {
      return '/images/sui-sui-logo.svg';
    }
    
    if (normalizedSymbol === 'usdc') {
      return '/images/usd-coin-usdc-logo.svg';
    }
    
    // For other tokens, use the assets/icons directory
    const supportedTokens = ['usdt', 'btc', 'eth'];
    if (supportedTokens.includes(normalizedSymbol)) {
      return `/assets/icons/${normalizedSymbol}.svg`;
    }
    
    // Return the unknown token icon for any unsupported token
    return '/assets/icons/unknown.svg';
  };
  
  return (
    <img 
      src={iconPath(symbol)}
      alt={`${symbol} icon`}
      className="h-5 w-5"
      loading="lazy"
      style={{ objectFit: 'contain' }}
      onError={(e) => {
        // Fallback if the image fails to load
        console.error(`Failed to load icon for ${symbol}`);
        (e.target as HTMLImageElement).src = '/assets/icons/unknown.svg';
      }}
    />
  );
};

// Define types for SUI object field values
type SuiValue = string | number | boolean | null | undefined | SuiValue[] | Record<string, unknown>;

// Define an interface for the object data structure
interface EnhancedObjectData {
  data?: {
    objectId?: string;
    content?: {
      fields: Record<string, SuiValue>;
      [key: string]: unknown;
    };
    dynamicFields?: Array<{
      name?: string;
      type?: string;
      objectId?: string;
      content?: {
        fields?: Record<string, SuiValue>;
      };
      value?: Record<string, SuiValue>;
    }>;
    [key: string]: unknown;
  };
  transactionInput?: {
    cycle_day?: number;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

// Define type for transaction input data
interface TransactionInputData {
  cycle_day?: number;
  [key: string]: unknown;
}

// Add transfer-related interfaces
interface TransferFormData {
  recipientAddress: string;
  amount: string;
  selectedToken: string;
  memo?: string;
}

interface TransferValidation {
  isValid: boolean;
  errors: {
    recipientAddress?: string;
    amount?: string;
    balance?: string;
    general?: string;
  };
  warnings: {
    highValue?: string;
    newAddress?: string;
    testnet?: string;
  };
}

interface RecentContact {
  address: string;
  name?: string;
  lastUsed: number;
  frequency: number;
}

type CircleViewKey = 'all' | 'admin' | 'member';

// Add caching interfaces and constants at the top after other interfaces
interface CachedData<T> {
  data: T;
  timestamp: number;
  version: string;
}


// Cache configuration - optimized for better user experience and network consistency
const CACHE_CONFIG = {
  CIRCLES_TTL: 10 * 60 * 1000, // 10 minutes for circles data (synchronized for consistency)
  EVENTS_TTL: 15 * 60 * 1000, // 15 minutes for events data (reduced for fresher data)
  API_RESPONSE_TTL: 10 * 60 * 1000, // 10 minutes for individual API responses (synchronized)
  VERSION: '1.0.4' // Increment when data structure changes - updated for the circles' recorded amounts
};

// Enhanced cache keys with network fingerprinting to prevent cross-network contamination
const getCacheKey = (userAddress: string, type: string, identifier?: string) => {
  const currentNetwork = getCurrentNetwork();
  const networkConfig = getCurrentNetworkConfig();
  // Create a network fingerprint using package ID and RPC URL hash
  const networkFingerprint = btoa(`${networkConfig.packageId}-${networkConfig.rpcUrl}`).slice(0, 8);
  const base = `njangi_cache_${currentNetwork}_${networkFingerprint}_${userAddress}_${type}`;
  return identifier ? `${base}_${identifier}` : base;
};

// Cache utilities
const setCacheItem = (key: string, data: any) => {
  try {
    const cacheItem: CachedData<any> = {
      data,
      timestamp: Date.now(),
      version: CACHE_CONFIG.VERSION
    };
    localStorage.setItem(key, JSON.stringify(cacheItem));
  } catch (error) {
    console.warn('Failed to cache data:', error);
  }
};

// Rewrites a saved entry's data and keeps its time and version: for a
// correction to part of what was saved, which must not make the rest of the
// entry look newer than it is (NJA-4877).
const updateCachedData = <T,>(key: string, update: (data: T) => T): void => {
  try {
    const cached = localStorage.getItem(key);
    if (!cached) return;
    const cacheItem: CachedData<T> = JSON.parse(cached);
    if (cacheItem.version !== CACHE_CONFIG.VERSION) return;
    const data = update(cacheItem.data);
    if (data === cacheItem.data) return;
    localStorage.setItem(key, JSON.stringify({ ...cacheItem, data }));
  } catch (error) {
    console.warn('Failed to update cached data:', error);
  }
};

const getCacheItem = (key: string, ttl: number = CACHE_CONFIG.CIRCLES_TTL): any | null => {
  try {
    const cached = localStorage.getItem(key);
    if (!cached) return null;
    
    const cacheItem: CachedData<any> = JSON.parse(cached);
    
    // Check version compatibility
    if (cacheItem.version !== CACHE_CONFIG.VERSION) {
      debugLog('Cache version mismatch, invalidating:', { expected: CACHE_CONFIG.VERSION, found: cacheItem.version });
      localStorage.removeItem(key);
      return null;
    }
    
    // Enhanced network validation - check if key matches current network context
    const currentNetwork = getCurrentNetwork();
    const networkConfig = getCurrentNetworkConfig();
    const expectedFingerprint = btoa(`${networkConfig.packageId}-${networkConfig.rpcUrl}`).slice(0, 8);
    
    if (!key.includes(`${currentNetwork}_${expectedFingerprint}`)) {
      debugLog('Network fingerprint mismatch, invalidating cache:', { key: key.slice(0, 50) + '...', currentNetwork, expectedFingerprint });
      localStorage.removeItem(key);
      return null;
    }
    
    // Check if cache is still valid
    if (Date.now() - cacheItem.timestamp > ttl) {
      localStorage.removeItem(key);
      return null;
    }
    
    return cacheItem.data;
  } catch (error) {
    console.warn('Failed to retrieve cached data:', error);
    localStorage.removeItem(key);
    return null;
  }
};

const isCacheStale = (key: string, ttl: number = CACHE_CONFIG.CIRCLES_TTL): boolean => {
  try {
    const cached = localStorage.getItem(key);
    if (!cached) return true;
    
    const cacheItem: CachedData<any> = JSON.parse(cached);
    return Date.now() - cacheItem.timestamp > ttl;
  } catch (error) {
    return true;
  }
};

// Enhanced cache clearing with network fingerprint awareness
const clearUserCache = (userAddress: string, network?: string) => {
  const keysToRemove: string[] = [];
  const targetNetwork = network || getCurrentNetwork();
  
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && key.includes('njangi_cache_')) {
      // Clear all njangi cache for the user, including old fingerprint formats
      if (key.includes(`_${userAddress}_`) || key.includes(`${targetNetwork}_`)) {
        keysToRemove.push(key);
      }
    }
  }
  keysToRemove.forEach(key => localStorage.removeItem(key));
  debugLog(`🗑️ Enhanced cache clear: Removed ${keysToRemove.length} cached items for ${targetNetwork} network`);
};
// New function to clear stale cache entries across all users and networks
const clearStaleCache = () => {
  const keysToRemove: string[] = [];
  const currentTime = Date.now();
  
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && key.startsWith('njangi_cache_')) {
      try {
        const cached = localStorage.getItem(key);
        if (cached) {
          const cacheItem: CachedData<any> = JSON.parse(cached);
          // Remove if version mismatch or very old (24 hours)
          if (cacheItem.version !== CACHE_CONFIG.VERSION || 
              currentTime - cacheItem.timestamp > 24 * 60 * 60 * 1000) {
            keysToRemove.push(key);
          }
        }
      } catch (error) {
        // If can't parse, remove it
        keysToRemove.push(key);
      }
    }
  }
  
  keysToRemove.forEach(key => localStorage.removeItem(key));
  if (keysToRemove.length > 0) {
    debugLog(`🧹 Cleaned up ${keysToRemove.length} stale cache entries`);
  }
};

// Enhanced circuit breaker state management with 429-specific handling
const circuitBreakers = new Map<string, {
  failures: number;
  rateLimitFailures: number; // Track 429 errors separately
  lastFailureTime: number;
  lastRateLimitTime: number; // Track last 429 error
  state: 'closed' | 'open' | 'half-open' | 'rate_limited';
  consecutiveRateLimits: number;
}>();

const CIRCUIT_BREAKER_CONFIG = {
  failureThreshold: 3, // Reduced threshold for faster response
  rateLimitThreshold: 2, // Threshold for 429 errors
  timeoutWindow: 60000, // 1 minute
  retryDelay: 30000, // 30 seconds for regular errors
  rateLimitDelay: 120000, // 2 minutes for rate limit recovery
  rateLimitExtendedTtl: 30 * 60 * 1000 // 30 minutes cache TTL during rate limiting
};

// Enhanced API response caching with 429-aware circuit breaker
// NJA-4877: a reload inside the circle list's cache lifetime shows the saved
// list without scanning, so circleScanCoverage was never set and a capped
// account lost its "most recent N transactions" notice until the next fetch.
// The coverage comes from the saved scan instead. It is read with twice the
// list's lifetime: the scan is saved a moment before the list it fed.
const savedCircleScanCoverage = (userAddress: string): TransactionScanCoverage | null =>
  savedScanCoverage(getCacheItem(getCacheKey(userAddress, 'transactionCircleScan'), CACHE_CONFIG.CIRCLES_TTL * 2));

const cachedApiCall = async (
  cacheKey: string,
  apiCall: () => Promise<any>,
  ttl: number = CACHE_CONFIG.API_RESPONSE_TTL
): Promise<any> => {
  // Try to get from cache first
  const cached = getCacheItem(cacheKey, ttl);
  if (cached) {
    return cached;
  }
  
  // Check circuit breaker state
  const circuitKey = `circuit_${cacheKey.split('_')[0]}`; // Group by operation type
  const circuitState = circuitBreakers.get(circuitKey) || {
    failures: 0,
    rateLimitFailures: 0,
    lastFailureTime: 0,
    lastRateLimitTime: 0,
    state: 'closed' as const,
    consecutiveRateLimits: 0
  };
  
  const now = Date.now();
  
  // Enhanced circuit breaker logic with 429 handling
  if (circuitState.state === 'rate_limited') {
    if (now - circuitState.lastRateLimitTime < CIRCUIT_BREAKER_CONFIG.rateLimitDelay) {
      console.warn(`Circuit breaker RATE_LIMITED for ${circuitKey}, using extended cache if available`);
      // Use much longer TTL for rate-limited scenarios
      const staleCache = getCacheItem(cacheKey, CIRCUIT_BREAKER_CONFIG.rateLimitExtendedTtl);
      if (staleCache) {
        debugLog(`Using extended cache data for rate-limited ${circuitKey}`);
        return staleCache;
      }
      throw new Error(`Rate limited: Service temporarily unavailable for ${circuitKey}. Try again in ${Math.ceil((CIRCUIT_BREAKER_CONFIG.rateLimitDelay - (now - circuitState.lastRateLimitTime)) / 1000)}s`);
    } else {
      // Move to half-open state
      circuitState.state = 'half-open';
      circuitState.consecutiveRateLimits = 0;
      debugLog(`Rate limit recovery: Circuit breaker moving to HALF-OPEN state for ${circuitKey}`);
    }
  } else if (circuitState.state === 'open') {
    if (now - circuitState.lastFailureTime < CIRCUIT_BREAKER_CONFIG.retryDelay) {
      console.warn(`Circuit breaker OPEN for ${circuitKey}, using stale cache if available`);
      const staleCache = getCacheItem(cacheKey, ttl * 3);
      if (staleCache) {
        debugLog(`Using stale cache data for ${circuitKey}`);
        return staleCache;
      }
      throw new Error(`Circuit breaker open: Service temporarily unavailable for ${circuitKey}`);
    } else {
      circuitState.state = 'half-open';
      debugLog(`Circuit breaker moving to HALF-OPEN state for ${circuitKey}`);
    }
  }
  
  try {
    // Make API call
    const result = await apiCall();
    
    // Success - reset circuit breaker
    if (circuitState.failures > 0 || circuitState.rateLimitFailures > 0) {
      debugLog(`Circuit breaker SUCCESS - resetting for ${circuitKey}`);
      circuitState.failures = 0;
      circuitState.rateLimitFailures = 0;
      circuitState.consecutiveRateLimits = 0;
      circuitState.state = 'closed';
      circuitBreakers.set(circuitKey, circuitState);
    }
    
    // Cache successful result
    setCacheItem(cacheKey, result);
    return result;
  } catch (error) {
    // Enhanced error categorization
    const isRateLimited = error instanceof Error && 
      (error.message.includes('429') || error.message.includes('Too Many Requests') || 
       error.message.includes('rate limit'));
    
    if (isRateLimited) {
      // Handle rate limiting separately
      circuitState.rateLimitFailures++;
      circuitState.consecutiveRateLimits++;
      circuitState.lastRateLimitTime = now;
      
      if (circuitState.rateLimitFailures >= CIRCUIT_BREAKER_CONFIG.rateLimitThreshold) {
        circuitState.state = 'rate_limited';
        console.warn(`Circuit breaker RATE_LIMITED for ${circuitKey} after ${circuitState.rateLimitFailures} 429 errors`);
      }
    } else {
      // Handle regular errors
      circuitState.failures++;
      circuitState.lastFailureTime = now;
      
      if (circuitState.failures >= CIRCUIT_BREAKER_CONFIG.failureThreshold) {
        circuitState.state = 'open';
        console.warn(`Circuit breaker OPENED for ${circuitKey} after ${circuitState.failures} failures`);
      }
    }
    
    circuitBreakers.set(circuitKey, circuitState);
    
    // Try to return stale cache as fallback
    const fallbackTtl = isRateLimited ? CIRCUIT_BREAKER_CONFIG.rateLimitExtendedTtl : ttl * 5;
    const staleCache = getCacheItem(cacheKey, fallbackTtl);
    if (staleCache) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      debugLog(`Using ${isRateLimited ? 'extended' : 'emergency'} stale cache for ${circuitKey} due to ${isRateLimited ? '429' : 'error'}:`, errorMessage);
      return staleCache;
    }
    
    throw error;
  }
};

// Circle ID validation helper - checks if circle exists on current network
const validateCircleOnNetwork = async (circleId: string, client: SuiClient): Promise<boolean> => {
  try {
    // Use a more lightweight validation approach
    const response = await client.getObject({
      id: circleId,
      options: { 
        showType: true,
        showOwner: false,
        showContent: false,
        showDisplay: false
      }
    });
    
    // Check if object exists and has the right type
    return !!(response.data && 
             response.data.type && 
             response.data.type.includes('njangi_circles::Circle'));
  } catch (error) {
    // For any error, assume the circle doesn't exist on this network
    debugLog(`Circle ${circleId} validation failed on ${getCurrentNetwork()}: ${error instanceof Error ? error.message : 'Unknown error'}`);
    return false;
  }
};

// Batch validation for multiple circle IDs with rate limiting
const validateCirclesOnNetwork = async (circleIds: string[], client: SuiClient): Promise<string[]> => {
  debugLog(`Validating ${circleIds.length} circles on ${getCurrentNetwork()} network...`);
  
  // Validate in smaller batches to avoid overwhelming the RPC
  const batchSize = 3;
  const validCircleIds: string[] = [];
  
  for (let i = 0; i < circleIds.length; i += batchSize) {
    const batch = circleIds.slice(i, i + batchSize);
    
    const validationPromises = batch.map(async (circleId, index) => {
      // Add small delay to avoid rate limiting
      await new Promise(resolve => setTimeout(resolve, index * 100));
      
      try {
        const isValid = await validateCircleOnNetwork(circleId, client);
        return isValid ? circleId : null;
      } catch (error) {
        debugLog(`Validation failed for circle ${circleId}:`, error);
        return null;
      }
    });
    
    const results = await Promise.allSettled(validationPromises);
    const batchValidIds = results
      .filter((result): result is PromiseFulfilledResult<string> => 
        result.status === 'fulfilled' && result.value !== null)
      .map(result => result.value);
    
    validCircleIds.push(...batchValidIds);
    
    // Add delay between batches
    if (i + batchSize < circleIds.length) {
      await new Promise(resolve => setTimeout(resolve, 200));
    }
  }
  
  const filteredCount = circleIds.length - validCircleIds.length;
  if (filteredCount > 0) {
    debugLog(`Filtered out ${filteredCount} circles not available on ${getCurrentNetwork()} network`);
  }
  
  return validCircleIds;
};

type DashboardOnrampStatus =
  | 'idle'
  | 'success'
  | 'pending'
  | 'failed'
  | 'cancelled';

interface ParsedOnrampResult {
  hasOnrampParams: boolean;
  provider: string;
  status: DashboardOnrampStatus;
  rawStatus?: string;
  transactionId?: string;
  assetIntent?: CoinbaseAssetIntent;
}

function readQueryValue(
  value: string | string[] | undefined,
): string | undefined {
  if (Array.isArray(value)) {
    return value[0];
  }
  return value;
}

function normalizeOnrampStatus(
  value: string | undefined,
): DashboardOnrampStatus {
  const normalized = value?.trim().toLowerCase();
  if (!normalized) {
    return 'pending';
  }
  if (
    normalized === 'success' ||
    normalized === 'completed' ||
    normalized === 'complete'
  ) {
    return 'success';
  }
  if (normalized === 'failed' || normalized === 'error') {
    return 'failed';
  }
  if (normalized === 'cancelled' || normalized === 'canceled') {
    return 'cancelled';
  }
  if (normalized === 'pending' || normalized === 'processing') {
    return 'pending';
  }
  return 'pending';
}

function normalizeOnrampAssetIntent(
  value: string | undefined,
): CoinbaseAssetIntent | undefined {
  const normalized = value?.trim().toUpperCase();
  if (normalized === 'SUI') {
    return 'SUI';
  }
  if (normalized === 'USDC' || normalized === 'USDC_ON_SUI') {
    return 'USDC_ON_SUI';
  }
  return undefined;
}

function parseOnrampResultFromQuery(
  query: Record<string, string | string[] | undefined>,
): ParsedOnrampResult {
  const provider = readQueryValue(
    query.onrampProvider ?? query.provider,
  )?.trim().toLowerCase();
  const statusValue = readQueryValue(
    query.onrampStatus ?? query.status ?? query.result,
  );
  const transactionId = readQueryValue(
    query.onrampTxId ?? query.transactionId ?? query.transaction_id ?? query.txId,
  );
  const assetIntentValue = readQueryValue(
    query.onrampAssetIntent ?? query.assetIntent ?? query.asset,
  );

  const hasOnrampParams = Boolean(
    provider === 'coinbase' ||
      query.onrampProvider !== undefined ||
      query.onrampStatus !== undefined ||
      query.onrampTxId !== undefined ||
      query.assetIntent !== undefined ||
      query.transactionId !== undefined ||
      query.transaction_id !== undefined,
  );

  return {
    hasOnrampParams,
    provider: provider || 'coinbase',
    status: normalizeOnrampStatus(statusValue),
    rawStatus: statusValue,
    transactionId,
    assetIntent: normalizeOnrampAssetIntent(assetIntentValue),
  };
}

function stripOnrampQueryParams(
  query: Record<string, string | string[] | undefined>,
): Record<string, string | string[] | undefined> {
  const nextQuery = { ...query };
  const keysToRemove = [
    'onrampProvider',
    'onrampStatus',
    'onrampTxId',
    'onrampAssetIntent',
    'provider',
    'status',
    'result',
    'transactionId',
    'transaction_id',
    'txId',
    'assetIntent',
    'asset',
  ];
  for (const key of keysToRemove) {
    delete nextQuery[key];
  }
  return nextQuery;
}

const onrampProviderFlag = normalizeOnrampProviderFlag(
  process.env.NEXT_PUBLIC_ONRAMP_PROVIDER,
);

// NJA-4877: with every ramp provider off (production funds by exchange
// transfer only), "Buy crypto" led to a picker with nothing in it. Every
// buy entry point then offers "Add funds", the exchange-transfer sheet.
const BUY_CRYPTO_OFFERED = anyRampProviderEnabled();

type SwapDirection = 'SUI_TO_USDC' | 'USDC_TO_SUI';

const MANUAL_SWAP_SLIPPAGE = 0.5;
const MANUAL_SWAP_SUI_GAS_BUFFER = 0.02;

const getManualSwapDecimals = (symbol: 'SUI' | 'USDC') => (symbol === 'SUI' ? 4 : 2);

const formatManualSwapAmount = (amount: number, symbol: 'SUI' | 'USDC') =>
  `${amount.toFixed(getManualSwapDecimals(symbol))} ${symbol}`;

const getManualSwapBalance = (coins: WalletCoin[], symbol: 'SUI' | 'USDC') =>
  walletCoinAmount(findSupportedWalletCoin(coins, symbol)) ?? 0;

const formatManualSwapPercent = (value: number) => `${value.toFixed(2)}%`;

export default function Dashboard() {
  debugLog('🚨 DASHBOARD COMPONENT RENDERING');
  const router = useRouter();
  const { isAuthenticated, isLoading: isAuthLoading, userAddress, account, deleteCircle: authDeleteCircle, sendTokens } = useAuth();
  const { t } = useTranslation();
  debugLog('🚨 DASHBOARD userAddress:', userAddress, 'isAuthenticated:', isAuthenticated);

  // Every circle read loads @mysten/sui 2.x; fetch it now, with the page's
  // first GraphQL reads, instead of after them (v2-read-source.ts).
  useEffect(() => {
    preloadV2Reads();
  }, []);
  
  // Suppress "Failed to fetch" errors from deleted packages in Next.js error overlay
  useEffect(() => {
    const suppressPackageErrors = (event: PromiseRejectionEvent) => {
      const error = event.reason;
      const errorMsg = error instanceof Error ? error.message : String(error);
      
      // Suppress "Failed to fetch" errors from querying deleted package IDs
      // These are expected after package upgrades when old packages are deleted
      if (errorMsg.includes('Failed to fetch') || 
          errorMsg.includes('Network request failed')) {
        debugLog('🔇 Suppressed expected error from deleted package query');
        event.preventDefault(); // Prevent Next.js error overlay from showing
        return;
      }
    };

    window.addEventListener('unhandledrejection', suppressPackageErrors);
    return () => window.removeEventListener('unhandledrejection', suppressPackageErrors);
  }, []);
  
  const [balance, setBalance] = useState<string>('0');
  // One row per exact coin type (src/lib/wallet-coins.ts); only SUI and the
  // network's USDC carry decimals.
  const [allCoins, setAllCoins] = useState<WalletCoin[]>([]);
  // Whether `balance` / `allCoins` are a real reading; their initial zeros are
  // not one (src/lib/wallet-balance-status.ts).
  const [walletBalanceStatus, setWalletBalanceStatus] = useState<WalletBalanceStatus>('loading');
  const walletBalanceKnown = isWalletBalanceKnown(walletBalanceStatus);
  const walletStatusText =
    walletBalanceStatus === 'loading' ? 'Loading balances…' : "Balance couldn't be loaded";
  const [showFullAddress, setShowFullAddress] = useState(false);
  const [isReceiveOpen, setIsReceiveOpen] = useState(false);
  const [isCashOutOpen, setIsCashOutOpen] = useState(false);
  const [showToast, setShowToast] = useState(false);
  
  // Enhanced circles state with caching
  // How much of the user's own history the transaction scan read (NJA-4876).
  const [circleScanCoverage, setCircleScanCoverage] = useState<TransactionScanCoverage | null>(null);
  const [circles, setCircles] = useState<Circle[]>(() => {
    if (typeof window !== 'undefined' && userAddress) {
      const cacheKey = getCacheKey(userAddress, 'circles');
      const cached = getCacheItem(cacheKey, CACHE_CONFIG.CIRCLES_TTL) as Circle[] | null;
      if (cached) {
        debugLog('Loaded circles from cache on init:', cached.length);
        return cached;
      }
    }
    return [];
  });
  
  const [loading, setLoading] = useState(true);
  // The running load's early circle reads (progressive-circle-load.ts): closed
  // when the full load sets the list, or when another load starts.
  const activeCircleReads = useRef<ProgressiveCircleReads<CircleLead> | null>(null);
  // The list as last rendered, and whether the running load showed early
  // cards it did not hold. A load that stops (fails) after that leaves a list
  // that is not the user's circles: circleListStopped keeps its counts from
  // reading as totals until a load finishes (circle-list-loading.ts).
  const renderedCircles = useRef<Circle[]>([]);
  const unconfirmedCircleCards = useRef(false);
  // True while the list on screen is the saved one and no load has run since:
  // only then can it predate an answer to a join request (sent-join-requests.ts).
  const circlesShownFromFreshCache = useRef(false);
  const [circleListStopped, setCircleListStopped] = useState(false);
  useEffect(() => {
    renderedCircles.current = circles;
  }, [circles]);
  const [isBackgroundRefreshing, setIsBackgroundRefreshing] = useState(false);
  // Goes up once each time a read of the circle list finishes with circles
  // (first load, background refresh, Refresh, Retry). The round strip scans
  // again then, even when the circles are the same ones: it no longer
  // rescans on every render (round-scan-key.ts).
  const [circlesReadCount, setCirclesReadCount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  
  // Enhanced error and loading states
  const [networkError, setNetworkError] = useState<{
    type: 'network_mismatch' | 'connection_failed' | 'service_unavailable' | null;
    message: string;
    canRetry: boolean;
    retryCount: number;
  }>({
    type: null,
    message: '',
    canRetry: false,
    retryCount: 0
  });
  
  const [loadingProgress, setLoadingProgress] = useState<{
    stage: 'network_validation' | 'fetching_events' | 'fetching_metadata' | 'validating_circles' | 'processing_circles' | 'completed';
    current: number;
    total: number;
    message: string;
  }>({
    stage: 'network_validation',
    current: 0,
    total: 0,
    message: 'Initializing...'
  });
  const [suiPrice, setSuiPrice] = useState<number | null>(null);
  const [isPriceLoading, setIsPriceLoading] = useState(true);
  const [deleteableCircles, setDeleteableCircles] = useState<Set<string>>(new Set());
  const [isDeleting, setIsDeleting] = useState<string | null>(null);
  const [isJoinDialogOpen, setIsJoinDialogOpen] = useState(false);
  const [circleIdInput, setCircleIdInput] = useState('');
  const [copiedCircleId, setCopiedCircleId] = useState<string | null>(null);
  const [showTestnetBanner, setShowTestnetBanner] = useState(() => getCurrentNetwork() === 'testnet');
  
  // Network configuration state - use centralized config
  const [network, setNetwork] = useState<'testnet' | 'mainnet'>(() => getCurrentNetwork());
  const [rpcUrl, setRpcUrl] = useState<string>(() => getCurrentRpcUrl());
  const [packageId, setPackageId] = useState<string>(() => getCurrentPackageId());

  // Progressive loading and pagination state
  const [displayedCirclesCount, setDisplayedCirclesCount] = useState(3); // For UI display - start small
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [circleSortOrder, setCircleSortOrder] = useState<'newest' | 'oldest'>('newest');
  const [circleViewIndex, setCircleViewIndex] = useState(0);
  const [circleJumpSelections, setCircleJumpSelections] = useState<Record<CircleViewKey, string>>({
    all: '',
    admin: '',
    member: '',
  });
  const [collapsedMobileCircleSections, setCollapsedMobileCircleSections] = useState<Record<CircleViewKey, boolean>>({
    all: true,
    admin: true,
    member: true,
  });
  const [pendingCircleJump, setPendingCircleJump] = useState<{
    viewKey: CircleViewKey;
    circleId: string;
  } | null>(null);
  const [highlightedCircleRefKey, setHighlightedCircleRefKey] = useState<string | null>(null);
  const [selectedMobileCircleSnapshot, setSelectedMobileCircle] = useState<Circle | null>(null);
  // The sheet shows the circle as the list has it now, not as it was when
  // tapped, so its status changes with the card's.
  const selectedMobileCircle = selectedMobileCircleSnapshot
    ? circles.find((circle) => circle.id === selectedMobileCircleSnapshot.id) ?? selectedMobileCircleSnapshot
    : null;
  // The list may be a saved copy: read each circle's lifecycle again after
  // paint, so the card, row, sheet and jump list say what the chain says.
  // A circle whose read failed is 'unknown' here and shows "Status unknown".
  const liveLifecycle = useLiveCircleLifecycle(circles, setCircles, network);
  // A circle that has not started can also have been stopped before Start:
  // its stop state is read and laid on the record (listed-circle-stops.ts),
  // so the card, row, sheet and jump list never call it "Not started yet"
  // on a guess.
  useListedCircleStops(circles, setCircles, network);
  // NJA-4877: what the fresh read found goes into the saved list too, so a
  // reload inside the list's lifetime paints the status as last read, not
  // as saved. Only circles already saved change, only their lifecycle
  // fields, and the entry keeps its time: the rest of it is as old as it was.
  useEffect(() => {
    if (!userAddress) return;
    const freshlyRead = circles.filter((circle) => liveLifecycle[circle.id] === 'read');
    if (freshlyRead.length === 0) return;
    updateCachedData<Circle[]>(getCacheKey(userAddress, 'circles'), (saved) =>
      Array.isArray(saved) ? withFreshLifecycles(saved, freshlyRead) : saved,
    );
  }, [circles, liveLifecycle, userAddress]);
  const [isMobileWalletDetailsOpen, setIsMobileWalletDetailsOpen] = useState(false);
  const [isMobileWalletHoldingsOpen, setIsMobileWalletHoldingsOpen] = useState(false);
  const circleCardRefs = useRef(new Map<string, HTMLElement>());
  const circlePortfolioSectionRef = useRef<HTMLElement | null>(null);
  const CIRCLES_PER_PAGE = 6; // For UI display
  const INITIAL_LOAD_SIZE = 9999; // Fetch ALL circles across all packages (no artificial limit)
  const LOAD_MORE_SIZE = 3; // Load 3 more circles each time
  
  // Cursor state for real pagination
  const [paginationState, setPaginationState] = useState<{
    adminCursor?: string;
    memberCursor?: string;
    hasMoreAdmin: boolean;
    hasMoreMember: boolean;
    totalFetched: number;
  }>({
    hasMoreAdmin: false,
    hasMoreMember: false,
    totalFetched: 0
  });
  
  // Ref to track last validation toast timestamp (prevent duplicate toasts)
  const lastValidationToastRef = useRef<number>(0);
  const TOAST_DEBOUNCE_MS = 10000; // Only show validation toast once every 10 seconds

  // Geo-aware onramp dialog state (RampPicker handles provider selection)
  const [isCoinbaseLauncherOpen, setIsCoinbaseLauncherOpen] = useState(false);
  const [coinbaseAssetIntent, setCoinbaseAssetIntent] =
    useState<CoinbaseAssetIntent>('USDC_ON_SUI');
  const [onrampResultStatus, setOnrampResultStatus] =
    useState<DashboardOnrampStatus>('idle');
  const [onrampResultMessage, setOnrampResultMessage] = useState<string | null>(
    null,
  );
  const [isOnrampResultRefreshing, setIsOnrampResultRefreshing] = useState(false);
  const [swapDirection, setSwapDirection] = useState<SwapDirection>('SUI_TO_USDC');
  const [swapAmount, setSwapAmount] = useState('');
  const [swapQuote, setSwapQuote] = useState<{
    amountOut: number;
    priceImpact: number;
  } | null>(null);
  const [isSwapQuoteLoading, setIsSwapQuoteLoading] = useState(false);
  const [swapQuoteError, setSwapQuoteError] = useState<string | null>(null);
  const [isSwapSubmitting, setIsSwapSubmitting] = useState(false);
  const [lastSwapDigest, setLastSwapDigest] = useState<string | null>(null);
  const [isManualSwapOpen, setIsManualSwapOpen] = useState(false);
  const [circlesMissingReceipts, setCirclesMissingReceipts] = useState<
    Array<{ packageId: string; circleId: string }>
  >([]);
  const [isRestoringCircles, setIsRestoringCircles] = useState(false);

  // Keep the confirmation modal state
  const [isConfirmModalOpen, setIsConfirmModalOpen] = useState(false);
  const [confirmModalProps, setConfirmModalProps] = useState<{
    title: string;
    message: string | React.ReactNode;
    onConfirm: () => void;
    confirmText?: string;
    confirmButtonVariant?: 'primary' | 'danger' | 'warning';
  } | null>(null);

  // Add transfer-related state
  const [isTransferDialogOpen, setIsTransferDialogOpen] = useState(false);
  const [transferForm, setTransferForm] = useState<TransferFormData>({
    recipientAddress: '',
    amount: '',
    selectedToken: 'SUI',
    memo: ''
  });
  const [transferValidation, setTransferValidation] = useState<TransferValidation>({
    isValid: false,
    errors: {},
    warnings: {}
  });
  const [isTransferring, setIsTransferring] = useState(false);
  const [recentContacts, setRecentContacts] = useState<RecentContact[]>([]);
  const [showAdvancedOptions, setShowAdvancedOptions] = useState(false);
  const [transferStep, setTransferStep] = useState<'form' | 'review' | 'confirm' | 'success'>('form');
  const [transferResult, setTransferResult] = useState<{ digest?: string; error?: string } | null>(null);
  const [gasError, setGasError] = useState<string | null>(null);

  // Add transaction history state
  const [isTransactionHistoryOpen, setIsTransactionHistoryOpen] = useState(false);
  const [transactionHistory, setTransactionHistory] = useState<TransactionHistoryItem[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  // NJA-4877: older transactions than the page shows, and the "Show older" read.
  const [olderHistory, setOlderHistory] = useState<OlderHistory>(NO_OLDER_HISTORY);
  const [isLoadingOlderHistory, setIsLoadingOlderHistory] = useState(false);
  const [olderHistoryError, setOlderHistoryError] = useState<string | null>(null);
  const historyLoad = useRef(0);

  // Add currency selection state
  // Initialize selectedCurrency from localStorage or default to 'USD'
  const [selectedCurrency, setSelectedCurrency] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      const storedCurrency = localStorage.getItem('selectedCurrency');
      if (storedCurrency) {
        return storedCurrency;
      }
    }
    return 'USD';
  });
  const [convertedBalances, setConvertedBalances] = useState<Record<string, number>>({});
  const [totalWalletLocalValue, setTotalWalletLocalValue] = useState<number>(0); // New state for total wallet value

  // Add balance visibility state
  const [balanceVisible, setBalanceVisible] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const stored = localStorage.getItem('balanceVisible');
      return stored !== null ? JSON.parse(stored) : true; // Default to visible
    }
    return true;
  });

  // Toggle balance visibility and persist to localStorage
  const toggleBalanceVisibility = () => {
    const newVisibility = !balanceVisible;
    setBalanceVisible(newVisibility);
    if (typeof window !== 'undefined') {
      localStorage.setItem('balanceVisible', JSON.stringify(newVisibility));
    }
  };

  // Helper function to display balance or hidden text
  const formatBalanceDisplay = (balance: string | number, isMainBalance = false) => {
    if (balanceVisible) {
      return typeof balance === 'string' ? balance : balance.toString();
    }
    return isMainBalance ? '••••••' : '••••';
  };

  const activeSwapNetwork = network === 'mainnet' ? 'mainnet' : 'testnet';
  const swapNetworkConfig = getNetworkConfig(activeSwapNetwork);
  const sourceSymbol: 'SUI' | 'USDC' = swapDirection === 'SUI_TO_USDC' ? 'SUI' : 'USDC';
  const targetSymbol: 'SUI' | 'USDC' = swapDirection === 'SUI_TO_USDC' ? 'USDC' : 'SUI';
  const sourceCoinType =
    sourceSymbol === 'SUI' ? swapNetworkConfig.coinTypes.SUI : swapNetworkConfig.coinTypes.USDC;
  const targetCoinType =
    targetSymbol === 'SUI' ? swapNetworkConfig.coinTypes.SUI : swapNetworkConfig.coinTypes.USDC;
  const sourceBalance = getManualSwapBalance(allCoins, sourceSymbol);
  const targetBalance = getManualSwapBalance(allCoins, targetSymbol);
  const maxSwapAmount =
    sourceSymbol === 'SUI'
      ? Math.max(0, sourceBalance - MANUAL_SWAP_SUI_GAS_BUFFER)
      : sourceBalance;
  const parsedSwapAmount = Number.parseFloat(swapAmount);
  const hasValidSwapAmount = Number.isFinite(parsedSwapAmount) && parsedSwapAmount > 0;
  const hasEnoughSourceBalance = hasValidSwapAmount && parsedSwapAmount <= maxSwapAmount;

  // useEffect to calculate total wallet value when convertedBalances changes
  useEffect(() => {
    if (convertedBalances && Object.keys(convertedBalances).length > 0) {
      const totalValue = Object.values(convertedBalances).reduce((sum, value) => {
        return sum + (value || 0); // Ensure value is a number, default to 0 if undefined/null
      }, 0);
      setTotalWalletLocalValue(totalValue);
    } else {
      setTotalWalletLocalValue(0); // Default to 0 if no converted balances
    }
  }, [convertedBalances]);

  const closeCoinbaseLauncher = () => {
    setIsCoinbaseLauncherOpen(false);
  };

  // Opens the geo-aware onramp dialog. The RampPicker inside selects and
  // orders providers for the user's region (2026-06 GTM audit: no more
  // hardcoded Coinbase + country="US").
  const openBuyFlow = (currencyCode: string = 'usdc') => {
    const assetIntent = mapCurrencyCodeToIntent(currencyCode);

    if (!userAddress) {
      toast.error('Wallet address is unavailable. Please sign in and retry.');
      return;
    }

    if (!BUY_CRYPTO_OFFERED) {
      setIsReceiveOpen(true);
      return;
    }

    debugLog('Buy button clicked', { currencyCode, assetIntent });
    setCoinbaseAssetIntent(assetIntent);
    setIsCoinbaseLauncherOpen(true);
  };

  // From the picker when it has no provider for this region: the
  // exchange-transfer sheet instead of a dead end.
  const openAddFundsFromPicker = () => {
    closeCoinbaseLauncher();
    setIsReceiveOpen(true);
  };

  const handleRampLaunched = (provider: RampProviderId) => {
    toast.success(`Opening ${RAMP_PROVIDER_LABELS[provider]} checkout...`);
    closeCoinbaseLauncher();
  };

  const handleRampProviderError = (provider: RampProviderId, error: Error) => {
    // The picker promotes the next provider itself; this is observability.
    console.warn('[onramp][dashboard] provider unavailable', provider, error.message);
  };

  const handleCoinbaseCancel = () => {
    closeCoinbaseLauncher();
  };

  useEffect(() => {
    if (isAuthLoading) {
      debugLog("Auth state is still hydrating, waiting before redirect check");
      return;
    }

    if (!isAuthenticated) {
      debugLog("User not authenticated, redirecting to home");
      router.replace('/');
    } else {
      debugLog("User is authenticated:", userAddress);
    }
  }, [isAuthenticated, isAuthLoading, router, userAddress]);

  // Initialize network preference from localStorage
  useEffect(() => {
    if (typeof window !== 'undefined') {
      // The stored choice counts only while NEXT_PUBLIC_NETWORK_SWITCH_ENABLED
      // is on. While it is off the deployment's NEXT_PUBLIC_SUI_NETWORK is the
      // only network (product rule); the key is left in place, and the default
      // branch below follows the configured network.
      const savedNetwork = isNetworkSwitchEnabled()
        ? (localStorage.getItem('sui-network') as 'testnet' | 'mainnet' | null)
        : null;
      debugLog('🌍 Dashboard: Initializing network configuration...', { savedNetwork, currentNetwork: network });
      
      if (savedNetwork && savedNetwork !== network) {
        // Update centralized network configuration
        debugLog('🌍 Dashboard: Setting network from localStorage:', savedNetwork);
        setCurrentNetwork(savedNetwork);
        
        // Wait for network config to be updated then update local state
        const updatedConfig = getCurrentNetworkConfig();
        debugLog('🌍 Dashboard: Updated network config:', { 
          network: savedNetwork, 
          rpcUrl: updatedConfig.rpcUrl,
          packageId: updatedConfig.packageId 
        });
        
        setNetwork(savedNetwork);
        setRpcUrl(updatedConfig.rpcUrl);
        setPackageId(updatedConfig.packageId);
        setShowTestnetBanner(savedNetwork === 'testnet');
        
        // Update global window configuration for consistency
        if (typeof window !== 'undefined') {
          window.CURRENT_NETWORK_CONFIG = {
            rpcUrl: updatedConfig.rpcUrl,
            packageId: updatedConfig.packageId,
            usdcAddress: updatedConfig.coinTypes.USDC,
            networkName: savedNetwork,
            enoki: {
              // The Enoki private key is server-only (used solely by
              // /api/zkLogin). Never expose it on the client — all Enoki
              // calls happen server-side, so the browser config carries an
              // empty key.
              apiKey: '',
              baseUrl: updatedConfig.enoki.network === 'mainnet' ? 'https://enoki.mystenlabs.com' : 'https://enoki.testnet.mystenlabs.com',
              graphqlUrl: updatedConfig.enoki.network === 'mainnet' ? 'https://enoki.mystenlabs.com/v1/graphql' : 'https://enoki.testnet.mystenlabs.com/v1/graphql'
            }
          };
        }
        
        debugLog(`✅ Dashboard: Network configuration loaded: ${savedNetwork}`);
      } else {
        // Ensure centralized config is initialized with current network
        debugLog('🌍 Dashboard: Using default network:', network);
        setCurrentNetwork(network);
        
        // Ensure local state matches centralized config
        const currentConfig = getCurrentNetworkConfig();
        setNetwork(getCurrentNetwork());
        setRpcUrl(currentConfig.rpcUrl);
        setPackageId(currentConfig.packageId);
        setShowTestnetBanner(getCurrentNetwork() === 'testnet');
        
        // Update global window configuration for consistency
        if (typeof window !== 'undefined') {
          window.CURRENT_NETWORK_CONFIG = {
            rpcUrl: currentConfig.rpcUrl,
            packageId: currentConfig.packageId,
            usdcAddress: currentConfig.coinTypes.USDC,
            networkName: getCurrentNetwork(),
            enoki: {
              // Server-only key — see the note above; never exposed client-side.
              apiKey: '',
              baseUrl: currentConfig.enoki.network === 'mainnet' ? 'https://enoki.mystenlabs.com' : 'https://enoki.testnet.mystenlabs.com',
              graphqlUrl: currentConfig.enoki.network === 'mainnet' ? 'https://enoki.mystenlabs.com/v1/graphql' : 'https://enoki.testnet.mystenlabs.com/v1/graphql'
            }
          };
        }
        
        debugLog('✅ Dashboard: Default network configuration set:', { 
          network: getCurrentNetwork(), 
          rpcUrl: currentConfig.rpcUrl,
          packageId: currentConfig.packageId 
        });
      }
    }
  }, []); // Run only once on mount

  // Initialize cache cleanup on component mount
  useEffect(() => {
    if (typeof window !== 'undefined') {
      // Clean up stale cache entries on app start
      clearStaleCache();
    }
  }, []); // Run only once on mount

  // Network switch cleanup - clear connection pool when network changes
  useEffect(() => {
    return () => {
      clearSuiClientPool();
      clearStaleCircleCache();
    };
  }, [network]);

  // Network config is handled by centralized service - no need for manual updates

  // Add refresh balance state
  const [isRefreshingBalance, setIsRefreshingBalance] = useState(false);

  // Extract fetchBalance into a reusable function
  const fetchBalance = useCallback(async (showFailureToast: boolean = false) => {
    if (!userAddress) return false;

    const activeNetwork = getCurrentNetwork();
    const activeNetworkConfig = getCurrentNetworkConfig();
    const rpcCandidates = Array.from(new Set([
      activeNetworkConfig.rpcUrl,
      ...getRpcCandidateUrls(activeNetwork),
    ].filter(Boolean)));

    let lastErrorMessage = 'Unknown error';

    // Sui GraphQL first: every JSON-RPC endpoint can refuse at once (NJA-2830)
    // while GraphQL still answers. A failed, malformed or partial GraphQL read
    // throws and falls to the JSON-RPC candidates below; it never reads as zero.
    let graphqlBalances: WalletBalanceReading[] | null = null;
    let graphqlErrorMessage = 'Unknown error';
    try {
      graphqlBalances = await readWalletBalancesViaGraphql(activeNetwork, userAddress);
    } catch (error) {
      graphqlErrorMessage = error instanceof Error ? error.message : String(error);
      console.warn(`GraphQL balance read failed on ${activeNetwork}, trying JSON-RPC: ${graphqlErrorMessage}`);
    }

    if (graphqlBalances) {
      // Same per-coin handling as the JSON-RPC read: keyed by exact coin type.
      const processedCoins = buildWalletCoins(graphqlBalances, activeNetwork);

      setBalance(findSupportedWalletCoin(processedCoins, 'SUI')?.balance || '0');
      setAllCoins(processedCoins);
      setWalletBalanceStatus((prev) => afterBalanceRead(prev, true));
      debugLog('Wallet balances by coin type (GraphQL):', processedCoins);
      return true;
    }

    for (const activeRpcUrl of rpcCandidates) {
      try {
        const client = getSuiClientFromPool(activeRpcUrl);

        debugLog(`🔍 Fetching wallet balances from ${activeNetwork} RPC...`, {
          rpcUrl: activeRpcUrl,
          packageId: activeNetworkConfig.packageId,
          network: activeNetwork,
        });

        const chainBalances = await client.getAllBalances({
          owner: userAddress,
        });

        // Keyed by exact coin type. Merging by struct name summed any
        // package's `::usdc::USDC` into the real USDC row.
        const processedCoins = buildWalletCoins(chainBalances, activeNetwork);

        setBalance(findSupportedWalletCoin(processedCoins, 'SUI')?.balance || '0');
        setAllCoins(processedCoins);
        setWalletBalanceStatus((prev) => afterBalanceRead(prev, true));
        debugLog('Wallet balances by coin type:', processedCoins);
        return true;
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        lastErrorMessage = errorMessage;

        if (
          error instanceof TypeError ||
          errorMessage.includes('Failed to fetch') ||
          errorMessage.includes('Network request failed')
        ) {
          blacklistEndpoint(activeRpcUrl, `Balance fetch failed: ${errorMessage}`);
        }

        console.warn(`Balance fetch failed on ${activeRpcUrl}: ${errorMessage}`);
      }
    }

    console.warn(`Unable to fetch wallet balances on ${activeNetwork}. GraphQL: ${graphqlErrorMessage}. JSON-RPC: ${lastErrorMessage}`);
    setWalletBalanceStatus((prev) => afterBalanceRead(prev, false));
    if (showFailureToast) {
      toast.error(`Failed to refresh balance on ${activeNetwork}`);
    }
    return false;
  }, [userAddress]);

  // Live SUI and USDC balances (base units) for the Receive modal's arrival
  // watcher, read directly so a CEX transfer is noticed the moment it lands.
  // Both coins: the guide sends some members to withdraw SUI instead, and
  // the old USDC-only read divided by 1e6 for every coin.
  const pollFundingBalances = useCallback(async (): Promise<FundingBalances> => {
    if (!userAddress) throw new Error('Not signed in');
    const activeNetwork = getCurrentNetwork();
    const sui = supportedCoinBySymbol('SUI', activeNetwork);
    const usdc = supportedCoinBySymbol('USDC', activeNetwork);
    if (!sui || !usdc) throw new Error(`USDC is not configured for ${activeNetwork}`);
    const client = getSuiClientFromPool(getCurrentNetworkConfig().rpcUrl);
    const [suiBalance, usdcBalance] = await Promise.all([
      client.getBalance({ owner: userAddress, coinType: sui.coinType }),
      client.getBalance({ owner: userAddress, coinType: usdc.coinType }),
    ]);
    // Coins plus address balance: a transfer sent with send_funds lands there.
    return { SUI: walletTotalBalance(suiBalance), USDC: walletTotalBalance(usdcBalance) };
  }, [userAddress]);

  // When funds land, re-read the wallet. One identity per wallet, like
  // pollFundingBalances: the sheet restarts its poll whenever either callback
  // changes, and an inline arrow restarted it on every dashboard render.
  const handleFundsArrived = useCallback(() => {
    void fetchBalance();
  }, [fetchBalance]);

  // Handle manual balance refresh
  const handleRefreshBalance = async () => {
    setIsRefreshingBalance(true);
    try {
      if (userAddress) {
        clearWalletBalanceCache(userAddress);
      }
      const didRefresh = await fetchBalance(true);
      if (didRefresh) {
        toast.success('Balance refreshed successfully');
      }
    } catch (error) {
      console.error('Error refreshing balance:', error);
      toast.error('Failed to refresh balance');
    } finally {
      setIsRefreshingBalance(false);
    }
  };

  useEffect(() => {
    // Another account or network: the previous reading is not this wallet's.
    setBalance('0');
    setAllCoins([]);
    setWalletBalanceStatus('loading');
    void fetchBalance(false);
  }, [userAddress, network, fetchBalance]);

  useEffect(() => {
    if (!userAddress || !hasValidSwapAmount) {
      setSwapQuote(null);
      setSwapQuoteError(null);
      setIsSwapQuoteLoading(false);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setIsSwapQuoteLoading(true);
      setSwapQuoteError(null);

      try {
        cetusService.init(userAddress, activeSwapNetwork);
        const nextQuote = await cetusService.getSwapEstimate(
          sourceCoinType,
          targetCoinType,
          parsedSwapAmount,
        );

        if (!nextQuote) {
          throw new Error('No swap route is available right now.');
        }

        if (!cancelled) {
          setSwapQuote({
            amountOut: Number.parseFloat(nextQuote.amountOut),
            priceImpact: nextQuote.priceImpact,
          });
        }
      } catch (error) {
        if (!cancelled) {
          setSwapQuote(null);
          setSwapQuoteError(
            error instanceof Error ? error.message : 'Unable to calculate a live quote.',
          );
        }
      } finally {
        if (!cancelled) {
          setIsSwapQuoteLoading(false);
        }
      }
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    activeSwapNetwork,
    hasValidSwapAmount,
    parsedSwapAmount,
    sourceCoinType,
    targetCoinType,
    userAddress,
  ]);

  const applySwapQuickAmount = (ratio: number) => {
    if (maxSwapAmount <= 0) {
      setSwapAmount('');
      return;
    }

    const nextAmount = maxSwapAmount * ratio;
    setSwapAmount(nextAmount.toFixed(getManualSwapDecimals(sourceSymbol)));
  };

  const handleManualSwap = async () => {
    if (!account || !userAddress) {
      toast.error('Your session is not ready yet. Please try again.');
      return;
    }

    if (!hasValidSwapAmount) {
      toast.error('Enter an amount before swapping.');
      return;
    }

    if (!walletBalanceKnown) {
      toast.error("We couldn't load your balance. Refresh it and try again.");
      return;
    }

    if (!hasEnoughSourceBalance) {
      toast.error(`You need more ${sourceSymbol} to complete this swap.`);
      return;
    }

    setIsSwapSubmitting(true);

    try {
      cetusService.init(userAddress, activeSwapNetwork);
      const payload = await cetusService.getSwapTransactionPayload(
        sourceCoinType,
        targetCoinType,
        parsedSwapAmount,
        MANUAL_SWAP_SLIPPAGE,
      );

      if (!payload) {
        throw new Error('Unable to prepare the swap transaction.');
      }

      toast.loading(`Swapping ${sourceSymbol} to ${targetSymbol}...`, {
        id: 'dashboard-manual-swap',
      });

      // Signed in the browser. `getSwapTransactionPayload` already built and
      // serialized the routing transaction here, so the bytes never leave the
      // client and the server has no part in authorizing the swap.
      const result = await new ZkLoginClient().sendPrebuiltTransactionBytes(
        account,
        payload,
        activeSwapNetwork,
      );

      setLastSwapDigest(result.digest || null);
      if (userAddress) {
        clearWalletBalanceCache(userAddress);
      }
      await fetchBalance();
      setSwapAmount('');
      setSwapQuote(null);
      setSwapQuoteError(null);

      toast.success(`Swap complete. ${targetSymbol} balance is refreshing.`, {
        id: 'dashboard-manual-swap',
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Swap failed.';
      toast.error(message, { id: 'dashboard-manual-swap' });
    } finally {
      setIsSwapSubmitting(false);
    }
  };

  // Fetch SUI price - only on page load, no interval
  useEffect(() => {
    if (isAuthLoading || !isAuthenticated) {
      return;
    }

    const fetchPrice = async () => {
      setIsPriceLoading(true);
      try {
        // Force a refresh of the price to get the latest data
        const price = await priceService.forceRefreshPrice();
        setSuiPrice(price);
        
        // Only show an error if we truly failed to resolve any price.
        if (price === null || priceService.getFetchStatus() === 'error') {
          toast.error(
            'Unable to fetch latest SUI price. Some values may not be displayed accurately.',
            {
              duration: 4000,
              position: 'bottom-center',
              icon: '⚠️',
              style: {
                border: '1px solid #F87171',
                padding: '16px',
                color: '#991B1B',
              },
            }
          );
        }
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        console.warn(`Error in price fetch flow: ${errorMessage}`);
        setSuiPrice(null);
      } finally {
        setIsPriceLoading(false);
      }
    };

    fetchPrice();
  }, [isAuthLoading, isAuthenticated]);

  // Save selectedCurrency to localStorage when it changes
  useEffect(() => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('selectedCurrency', selectedCurrency);
    }
  }, [selectedCurrency]);

  // Update converted balances when currency or balances change
  useEffect(() => {
    const updateConvertedBalances = async () => {
      try {
        if (!suiPrice) return;

        const newConvertedBalances: Record<string, number> = {};
        
        // Convert SUI balance
        const suiBalance = Number(balance) / 1000000000;
        const suiPriceInCurrency = await priceService.getSUIPriceInCurrency(selectedCurrency);
        if (suiPriceInCurrency) {
          newConvertedBalances.SUI = suiBalance * suiPriceInCurrency;
        }

        // Convert other token balances. Only SUI and USDC have known decimals
        // and prices; an unsupported coin is never valued.
        for (const coin of allCoins) {
          const tokenBalance = walletCoinAmount(coin);
          if (!coin.supported || tokenBalance === null) continue;

          if (coin.symbol === 'SUI') {
            newConvertedBalances[coin.symbol] = newConvertedBalances.SUI || 0;
          } else if (coin.symbol === 'USDC') {
            // USDC is pegged to USD, so we convert from USD to target currency
            const convertedValue = await priceService.convertFromUSD(tokenBalance, selectedCurrency);
            newConvertedBalances[coin.symbol] = convertedValue;
          }
        }

        setConvertedBalances(newConvertedBalances);
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        console.warn(`Failed to update converted balances: ${errorMessage}`);
      }
    };

    updateConvertedBalances();
  }, [selectedCurrency, suiPrice, balance, allCoins]);
  // Convert SUI amount to selected currency using price service
  // Process circle data correctly after the contract restructuring
  const processCircleObject = async (objectData: EnhancedObjectData, userAddress: string, circleCreationData?: CircleCreatedEvent, client?: SuiClient, transactionTimestamp?: number, transactionDigest?: string, readConfig?: (configObjectId: string) => Promise<CircleConfigFields | null>) => {
    // Use optional chaining and nullish coalescing for safer access
    if (!objectData?.data?.content?.fields) { 
      console.warn('Invalid object data structure or missing fields', objectData);
      return null;
    }

    const fields = objectData.data.content.fields as Record<string, unknown>;
    debugLog('Processing circle object fields:', fields);

    // Extract basic circle information safely
    const circleId = objectData.data.objectId ?? 'unknown-id'; // Provide fallback
    const name = (fields.name as string) ?? ''; // Type assertion with fallback
    const admin = (fields.admin as string) ?? ''; // Type assertion with fallback
    const currentMembers = Number(fields.current_members ?? 0); // Use nullish coalescing
    const nextPayoutTime = Number(fields.next_payout_time ?? 0); // Use nullish coalescing
    const lifecycle = resolveCircleLifecycleState(fields);
    
    // Initialize config values with default values
    const configValues = {
      contributionAmount: 0,
      contributionAmountUsd: 0,
      securityDeposit: 0,
      securityDepositUsd: 0,
      cycleLength: 0,
      cycleDay: 0,  // Default to day 0 (Monday)
      maxMembers: 3, // Default, will be overridden by config or event
    };

    // Extract from transaction inputs if available (check types safely)
    // Deprioritize creation event for max_members, as it can be updated
    if (circleCreationData) {
      debugLog('Using creation event data for circle:', circleId);
      configValues.contributionAmount = Number(circleCreationData.contribution_amount ?? 0) / 1e9;
      configValues.contributionAmountUsd = Number(circleCreationData.contribution_amount_local ?? 0) / 100;
      configValues.securityDepositUsd = Number(circleCreationData.security_deposit_local ?? 0) / 100;
      configValues.cycleLength = Number(circleCreationData.cycle_length ?? 0);
      // DO NOT set maxMembers from creation event here, prioritize dynamic field
    }

    // Next, try to extract values from dynamic fields safely
    const dynamicFields = objectData.data.dynamicFields || [];
    debugLog('Dynamic fields for circle:', dynamicFields);

    const configObjectId = getCircleConfigObjectId(dynamicFields);
    // The CircleConfig as read, for the recorded amounts below.
    let readConfigFields: Record<string, unknown> | null = null;
    if (configObjectId && client) {
      debugLog('Found CircleConfig field:', configObjectId);

      // Throws when the config can't be read. Falling through to the
      // defaults below would show a 3-member cap and zero amounts as this
      // circle's real terms; the caller counts the circle as unreadable.
      // The circle load passes readConfig, which reads each config once per
      // load (a circle found twice, by receipt and by event, read it twice).
      const configFields = await (readConfig
        ? readConfig(configObjectId)
        : getCircleConfigFieldsByObjectId(client, configObjectId));
      if (!configFields) {
        throw new Error(`CircleConfig ${configObjectId} could not be read`);
      }
      readConfigFields = configFields;

      debugLog('CircleConfig fields:', configFields);

      if ('max_members' in configFields) {
        configValues.maxMembers = Number(configFields.max_members);
        debugLog('Successfully extracted max_members from fetched object:', configValues.maxMembers);
      }
      if ('contribution_amount' in configFields) {
        configValues.contributionAmount = Number(configFields.contribution_amount) / 1e9;
      }
      if ('contribution_amount_local' in configFields) {
        configValues.contributionAmountUsd = Number(configFields.contribution_amount_local) / 100;
      }
      if ('security_deposit' in configFields) {
        configValues.securityDeposit = Number(configFields.security_deposit) / 1e9;
      }
      if ('security_deposit_local' in configFields) {
        configValues.securityDepositUsd = Number(configFields.security_deposit_local) / 100;
      }
      if ('cycle_length' in configFields) {
        configValues.cycleLength = Number(configFields.cycle_length);
      }
      if ('cycle_day' in configFields) {
        configValues.cycleDay = Number(configFields.cycle_day);
        debugLog('Found cycle_day in fetched object:', configValues.cycleDay);
      }
    }
    
    // Direct field access with safe checks and type assertions (as fallbacks)
    configValues.contributionAmount = Number(fields.contribution_amount ?? configValues.contributionAmount * 1e9) / 1e9;
    configValues.securityDeposit = Number(fields.security_deposit ?? configValues.securityDeposit * 1e9) / 1e9;
    configValues.contributionAmountUsd = Number(fields.contribution_amount_local ?? configValues.contributionAmountUsd * 100) / 100;
    configValues.securityDepositUsd = Number(fields.security_deposit_local ?? configValues.securityDepositUsd * 100) / 100;
    configValues.cycleLength = Number(fields.cycle_length ?? configValues.cycleLength);
    // Only update cycleDay from direct field if it wasn't found elsewhere
    if (configValues.cycleDay === 0 && fields.cycle_day !== undefined) { 
        configValues.cycleDay = Number(fields.cycle_day ?? 0); 
        debugLog('Found cycle_day in direct fields:', configValues.cycleDay);
    }
    // Ensure maxMembers is not overwritten by direct field if already set from config
    if (configValues.maxMembers === 3 && fields.max_members !== undefined) { // Check if it's still the default
        configValues.maxMembers = Number(fields.max_members ?? configValues.maxMembers);
        debugLog('Updated maxMembers from direct field as fallback:', configValues.maxMembers);
    }
    // If CircleCreatedEvent had a value and dynamic field didn't, use it as a last resort (should be rare)
    else if (circleCreationData && circleCreationData.max_members && configValues.maxMembers === 3) {
        configValues.maxMembers = Number(circleCreationData.max_members);
        debugLog('Updated maxMembers from CircleCreatedEvent as last resort:', configValues.maxMembers);
    }

    debugLog('Final config values for circle:', circleId, configValues);

    // The circle's own recorded amounts and currency as read, for the cards:
    // its CircleConfig (the circle object's fields when it has none), then
    // its creation record. Missing or malformed stays unknown: never 0 or
    // USD (circle-amount-display.ts).
    const recordedAmounts = storeCircleAmounts(
      recordedCircleAmounts({
        config: readConfigFields ?? fields,
        creationEvent: circleCreationData ?? null,
        transactionInput: circleCreationData
          ? {
              contribution_amount_local: circleCreationData.contribution_amount_local,
              security_deposit_local: circleCreationData.security_deposit_local,
            }
          : null,
      }),
    );

    // Ensure circleId is a string before returning
    const finalCircleId = typeof circleId === 'string' ? circleId : 'invalid-id';

    // Extract package ID from object type (format: 0x<packageId>::module::Type)
    let extractedPackageId: string | undefined;
    if (objectData?.data?.type && typeof objectData.data.type === 'string') {
      debugLog(`🔍 Attempting to extract package ID from type: ${objectData.data.type}`);
      const typeMatch = objectData.data.type.match(/^(0x[a-fA-F0-9]+)::/);
      if (typeMatch) {
        extractedPackageId = typeMatch[1];
        debugLog(`✅ Successfully extracted package ID ${extractedPackageId} from circle ${finalCircleId}`);
      } else {
        console.warn(`⚠️ Failed to match package ID pattern in type string: ${objectData.data.type}`);
      }
    } else {
      console.warn(`⚠️ Cannot extract package ID - type field missing or invalid for circle ${finalCircleId}`, {
        hasData: !!objectData?.data,
        hasType: !!objectData?.data?.type,
        typeOf: typeof objectData?.data?.type
      });
    }

    return {
      id: finalCircleId, // Use validated ID
      name: name,
      admin: admin,
      contributionAmount: configValues.contributionAmount,
      contributionAmountUsd: configValues.contributionAmountUsd,
      currencyType: circleCreationData?.currency_type || 'USD', // Add currency type with fallback
      recordedAmounts,
      securityDeposit: configValues.securityDeposit,
      securityDepositUsd: configValues.securityDepositUsd,
      cycleLength: configValues.cycleLength,
      cycleDay: configValues.cycleDay,
      maxMembers: configValues.maxMembers,
      currentMembers: currentMembers,
      nextPayoutTime: nextPayoutTime,
      memberStatus: 'active' as const,
      isAdmin: admin === userAddress,
      isActive: lifecycle.isActive,
      // resolveCircleLifecycleState returns all three; listing only
      // isActive silently dropped the other two (the shape-4 bug).
      isPausedAfterCycle: lifecycle.isPausedAfterCycle,
      currentCycle: lifecycle.currentCycle,
      createdAt: transactionTimestamp, // Add creation timestamp
      transactionDigest: transactionDigest, // Add transaction digest for reference
      packageId: extractedPackageId // Store package ID for this circle
    };
  };

  // Event-driven circle fetching functions - much more efficient than transaction scanning
  
  // Progressive loading: Query initial user circles across all package IDs (fast load)
  const queryInitialUserCircles = useCallback(async (
    client: SuiClient,
    userAddress: string,
    defaultPackageId: string,
    limit: number = 5,
    /** Gets the user's created-circle events early, before the scan ends. */
    onEarlyEvents?: (events: any[]) => void
  ): Promise<{
    circles: any[];
    adminCursor?: string;
    memberCursor?: string;
    hasMoreAdmin: boolean;
    hasMoreMember: boolean;
    /** true = scan failed; empty `circles` means unknown, not none. */
    degraded?: boolean;
  }> => {
    // Wrap entire function to prevent any errors from escaping
    try {
      debugLog(`🚀 Multi-package fast initial load: Querying ${limit} most recent circles for user...`);

      const results = {
        circles: [] as any[],
        adminCursor: undefined as string | undefined,
        memberCursor: undefined as string | undefined,
        hasMoreAdmin: false,
        hasMoreMember: false,
        // true = the scan failed; an empty `circles` means "unknown", not
        // "this user has none". Callers must not persist or render it as
        // an absence.
        degraded: false,
      };

      try {
      // The circle events of the current network's package lineage are read
      // at once. Packages this user used outside it (older deployments) come
      // from a walk of their history, several seconds on a phone, and are read
      // when it answers; the lineage scan no longer waits for it. The three
      // event types are read together. Same packages, same events as before.
      const eventClient = withCircleListEventReads(client);
      const scanCircleEvents = (packageIdsToCheck: string[]) =>
        Promise.all([
          batchQueryEvents(
            packageIdsToCheck,
            'CircleCreated',
            eventClient,
            {
              maxConcurrent: 5,
              limit: 1000,
              order: 'descending',
              throwOnFailure: true,
              maxAttempts: 1,
              onProgress: (processed, total) => {
                debugLog(`Admin events: ${processed}/${total} packages queried`);
              }
            }
          ),
          batchQueryEvents(
            packageIdsToCheck,
            'MemberJoined',
            eventClient,
            {
              maxConcurrent: 5,
              limit: 1000,
              order: 'descending',
              throwOnFailure: true,
              maxAttempts: 1,
            }
          ),
          // 🔴 CRITICAL FIX: MemberRemoved events filter out circles where the user was removed
          batchQueryEvents(
            packageIdsToCheck,
            'MemberRemoved',
            eventClient,
            {
              maxConcurrent: 5,
              limit: 1000,
              order: 'descending',
              throwOnFailure: true,
              maxAttempts: 1,
            }
          ),
        ]);
      const isUserAdminEvent = (event: any) =>
        (event.parsedJson as CircleCreatedEvent)?.admin === userAddress;

      const lineagePackageIds = Array.from(new Set(getPackageLookupIdsForCurrentNetwork(defaultPackageId)));
      const lineageScan = scanCircleEvents(lineagePackageIds);
      // The circles this user created are offered as soon as the lineage
      // answers; the page checks each one before it shows it.
      lineageScan
        .then(([createdEvents]) => onEarlyEvents?.(createdEvents.filter(isUserAdminEvent)))
        .catch(() => {
          // Awaited below, where a failed scan makes the load degraded.
        });

      debugLog('🔍 Getting user package IDs...');
      const lineageSet = new Set(lineagePackageIds);
      const otherPackageIds = Array.from(new Set(await getCachedUserPackageIds(userAddress)))
        .filter((packageId) => !lineageSet.has(packageId));
      debugLog(`Found ${lineagePackageIds.length + otherPackageIds.length} package IDs for user/network:`, [...lineagePackageIds, ...otherPackageIds]);
      const [lineageEvents, otherEvents] = await Promise.all([
        lineageScan,
        otherPackageIds.length > 0 ? scanCircleEvents(otherPackageIds) : Promise.resolve([[], [], []] as any[][]),
      ]);
      const adminEventsData = [...lineageEvents[0], ...otherEvents[0]];
      const memberEventsData = [...lineageEvents[1], ...otherEvents[1]];
      const memberRemovedEventsData = [...lineageEvents[2], ...otherEvents[2]];

      const allAdminEvents: any[] = [];
      const allMemberEvents: any[] = [];

      // Filter for user's admin circles
      const userAdminEvents = adminEventsData.filter(isUserAdminEvent);

      allAdminEvents.push(...userAdminEvents);
      debugLog(`✅ Found ${userAdminEvents.length} admin circles across all packages`);

      // Filter for user's member circles
      const userMemberEvents = memberEventsData.filter((event: any) => {
        const parsedEvent = event.parsedJson as MemberJoinedEvent;
        return parsedEvent?.member === userAddress;
      });

      debugLog(`✅ Found ${userMemberEvents.length} member circles across all packages`);

      // Filter for circles where THIS user was removed
      const userRemovedEvents = memberRemovedEventsData.filter((event: any) => {
        const parsedEvent = event.parsedJson as MemberRemovedEvent;
        return parsedEvent?.member === userAddress;
      });
      
      // Create a map of circle IDs to their LATEST removal timestamp
      // This allows us to check if user was re-added AFTER being removed
      const removedFromCircles = new Map<string, number>();
      for (const event of userRemovedEvents) {
        const parsedEvent = event.parsedJson as MemberRemovedEvent;
        const timestamp = Number(event.timestampMs || 0);
        if (parsedEvent?.circle_id) {
          const existingTimestamp = removedFromCircles.get(parsedEvent.circle_id) || 0;
          if (timestamp > existingTimestamp) {
            removedFromCircles.set(parsedEvent.circle_id, timestamp);
            debugLog(`⛔ User was removed from circle: ${parsedEvent.circle_id} at ${new Date(timestamp).toISOString()}`);
          }
        }
      }
      debugLog(`⛔ User has removal records from ${removedFromCircles.size} circles`);
      
      // Find the LATEST MemberJoined event for each circle (for re-add detection)
      const latestJoinTimestamp = new Map<string, number>();
      for (const event of userMemberEvents) {
        const parsedEvent = event.parsedJson as MemberJoinedEvent;
        const timestamp = Number(event.timestampMs || 0);
        if (parsedEvent?.circle_id) {
          const existingTimestamp = latestJoinTimestamp.get(parsedEvent.circle_id) || 0;
          if (timestamp > existingTimestamp) {
            latestJoinTimestamp.set(parsedEvent.circle_id, timestamp);
          }
        }
      }
      
      // Filter out circles where user was removed AND NOT re-added after
      // Note: We DON'T filter admin events - admins can remove themselves from the rotation but still own the circle
      const filteredMemberEvents = userMemberEvents.filter((event: any) => {
        const parsedEvent = event.parsedJson as MemberJoinedEvent;
        const circleId = parsedEvent?.circle_id;
        if (circleId && removedFromCircles.has(circleId)) {
          const removalTime = removedFromCircles.get(circleId) || 0;
          const latestJoinTime = latestJoinTimestamp.get(circleId) || 0;
          
          // If the most recent join is AFTER the most recent removal, user was re-added
          if (latestJoinTime > removalTime) {
            debugLog(`✅ User was re-added to circle ${circleId} (joined: ${new Date(latestJoinTime).toISOString()}, removed: ${new Date(removalTime).toISOString()})`);
            return true; // Keep this circle - user was re-added
          }
          
          debugLog(`🚫 Filtering out circle ${circleId} - user was removed and not re-added`);
          return false;
        }
        return true;
      });
      
      debugLog(`✅ After filtering removed members: ${filteredMemberEvents.length} member circles (was ${userMemberEvents.length})`);
      allMemberEvents.push(...filteredMemberEvents);
      
      // Sort all admin events by timestamp (most recent first) and add ALL of them
      allAdminEvents.sort((a, b) => (b.timestampMs || 0) - (a.timestampMs || 0));
      results.circles.push(...allAdminEvents);
      results.hasMoreAdmin = false; // We're fetching all admin circles
      
      debugLog(`🔍 Debug: Total admin events found: ${allAdminEvents.length}, adding ALL`);
      debugLog(`🔍 Debug: INITIAL_LOAD_SIZE limit = ${limit}`);
      debugLog(`🔍 Debug: Results.circles length after admin events: ${results.circles.length}`);

      // Sort all member events by timestamp and add ALL of them
      allMemberEvents.sort((a, b) => (b.timestampMs || 0) - (a.timestampMs || 0));
      results.circles.push(...allMemberEvents);
      results.hasMoreMember = false; // We're fetching all member circles
      
      debugLog(`Total member events found: ${allMemberEvents.length}, adding ALL`);
      
      
      // Final sort of all circles by timestamp
      results.circles.sort((a, b) => (b.timestampMs || 0) - (a.timestampMs || 0));
      
      } catch (error) {
        console.error('Error in multi-package fast initial circle loading:', error);
        // Do NOT report this as a clean empty result. An empty list is a
        // factual claim ("you have joined no circles") that the dashboard
        // renders with a Join/Create empty state and then PERSISTS to
        // localStorage. The outer handler already knows how to keep cached
        // circles and show a network banner — it just never got the chance,
        // because this catch made a total failure look like success.
        results.degraded = true;
      }

      debugLog(`🚀 Multi-package fast initial load completed: ${results.circles.length} circles found`);
      return results;
    } catch (outerError) {
      // Absolute final safety net - ensure function never throws
      console.error('CRITICAL: Unhandled error in queryInitialUserCircles:', outerError);
      return {
        circles: [],
        adminCursor: undefined,
        memberCursor: undefined,
        hasMoreAdmin: false,
        hasMoreMember: false,
        degraded: true,
      };
    }
  }, []);
  // Progressive loading: Query more user circles across all packages (pagination)
  // Note: Simplified multi-package approach without cursors for now
  const queryMoreUserCircles = useCallback(async (
    client: SuiClient,
    userAddress: string,
    defaultPackageId: string,
    adminCursor?: string,
    memberCursor?: string,
    limit: number = 10
  ): Promise<{
    circles: any[];
    adminCursor?: string;
    memberCursor?: string;
    hasMoreAdmin: boolean;
    hasMoreMember: boolean;
  }> => {
    debugLog(`📖 Multi-package loading more circles: limit=${limit}`);
    
    const results = {
      circles: [] as any[],
      adminCursor: undefined as string | undefined,
      memberCursor: undefined as string | undefined,
      hasMoreAdmin: false,
      hasMoreMember: false
    };
    
    try {
      const packageIdsToCheck = Array.from(new Set([
        ...getPackageLookupIdsForCurrentNetwork(defaultPackageId),
        ...(await getCachedUserPackageIds(userAddress)),
      ]));
      debugLog(`Loading more circles across ${packageIdsToCheck.length} packages`);
      
      // Collect more events across all package IDs
      const allAdminEvents: any[] = [];
      const allMemberEvents: any[] = [];
      
      // Query each package ID for more admin events
      for (const packageId of packageIdsToCheck) {
        try {
          debugLog(`Querying more admin events for package ${packageId}`);

          try {
            const adminResponse = await retryApiCall(
              // NOTE: Sui JSON-RPC `queryEvents` takes a SINGLE filter — there
              // is no AND-combinator to pair MoveEventType with Sender, so we
              // can't server-side-scope this to the user here. Admin-circle
              // discovery is instead handled scalably by getUserPackageIds via
              // `queryTransactionBlocks({ filter: { FromAddress } })`, which IS
              // server-side-filtered to the user's own transactions.
              () => client.queryEvents({
                query: { MoveEventType: `${packageId}::njangi_circles::CircleCreated` },
                limit: 1000,
                order: 'descending'
              }),
              1,
              500,
              `queryEvents CircleCreated more pkg ${packageId}`,
              2,
              undefined,
              true // gracefulFailure
            );

            if (adminResponse?.data && adminResponse.data.length > 0) {
              const userAdminEvents = adminResponse.data.filter((event: any) => {
                const parsedEvent = event.parsedJson as CircleCreatedEvent;
                return parsedEvent?.admin === userAddress;
              });

              // Add package info to each event
              userAdminEvents.forEach((event: any) => {
                event._packageId = packageId;
              });

              if (userAdminEvents.length > 0) {
                allAdminEvents.push(...userAdminEvents);
                debugLog(`✅ Found ${userAdminEvents.length} more admin circles in package ${packageId}`);
              }
            }
          } catch (queryError) {
            const errorMsg = queryError instanceof Error ? queryError.message : String(queryError);
            if (!errorMsg.includes('Failed to fetch')) {
              console.warn(`⚠️ Query failed for package ${packageId}:`, errorMsg.substring(0, 100));
            }
          }
        } catch (outerError) {
          console.error(`❌ Unexpected error for package ${packageId}:`, outerError);
        }
      }
      
      // Query each package ID for more member events
      for (const packageId of packageIdsToCheck) {
        try {
          debugLog(`Querying more member events for package ${packageId}`);

          try {
            const memberResponse = await retryApiCall(
              () => client.queryEvents({
                query: { MoveEventType: `${packageId}::njangi_circles::MemberJoined` },
                limit: 1000,
                order: 'descending'
              }),
              1,
              500,
              `queryEvents MemberJoined more pkg ${packageId}`,
              2,
              undefined,
              true // gracefulFailure
            );

            if (memberResponse?.data && memberResponse.data.length > 0) {
              const userMemberEvents = memberResponse.data.filter((event: any) => {
                const parsedEvent = event.parsedJson as MemberJoinedEvent;
                return parsedEvent?.member === userAddress;
              });

              // Add package info to each event
              userMemberEvents.forEach((event: any) => {
                event._packageId = packageId;
              });

              if (userMemberEvents.length > 0) {
                allMemberEvents.push(...userMemberEvents);
                debugLog(`✅ Found ${userMemberEvents.length} more member circles in package ${packageId}`);
              }
            }
          } catch (queryError) {
            const errorMsg = queryError instanceof Error ? queryError.message : String(queryError);
            if (!errorMsg.includes('Failed to fetch')) {
              console.warn(`⚠️ Member query failed for package ${packageId}:`, errorMsg.substring(0, 100));
            }
          }
        } catch (outerError) {
          console.error(`❌ Unexpected error for package ${packageId}:`, outerError);
        }
      }
      
      // Combine and sort all events by timestamp
      const allEvents = [...allAdminEvents, ...allMemberEvents];
      allEvents.sort((a, b) => (b.timestampMs || 0) - (a.timestampMs || 0));
      
      // Return all events - no slicing limits with official Sui RPC
      results.circles = allEvents;
      
      // No artificial limits - always return false for hasMore since we fetch all
      results.hasMoreAdmin = false;
      results.hasMoreMember = false;
      
      debugLog(`📖 Multi-package load more completed: ${results.circles.length} additional circles found across ${packageIdsToCheck.length} packages`);
      
    } catch (error) {
      console.error('Error in multi-package loading more circles:', error);
      // Don't throw, return what we have
    }
    
    return results;
  }, []);
  
  // Fast wallet events lookup across all packages (only for circles we've found)
  const queryWalletEventsForCircles = useCallback(async (
    client: SuiClient,
    defaultPackageId: string,
    circleIds: string[],
    userAddress: string
  ): Promise<any[]> => {
    // Wrap entire function to prevent any errors from escaping
    try {
      if (circleIds.length === 0) return [];

      debugLog(`💰 Multi-package querying wallet events for ${circleIds.length} circles...`);

      try {
      const packageIdsToCheck = Array.from(new Set([
        ...getPackageLookupIdsForCurrentNetwork(defaultPackageId),
        ...(await getCachedUserPackageIds(userAddress)),
      ]));
      
      // NJA-4877: one lookup per package, all started together through the
      // circle-list limiter (they used to run one after another through the
      // page queue, about a second each). A package whose lookup fails, after
      // the limiter's waits for a 429 or a failure in transit, adds no wallet ids;
      // it is skipped, never read as "no wallets". Only the delete flow uses
      // a circle's wallet id, and it resolves a missing one itself.
      const lookups = await Promise.all(packageIdsToCheck.map(async (packageId) => {
        try {
          const response = await circleListReads.run(() => client.queryEvents({
            query: { MoveEventType: `${packageId}::njangi_custody::CustodyWalletCreated` },
            limit: 1000,
            order: 'descending'
          }));
          const relevantWalletEvents = (response?.data ?? []).filter((event: any) => {
            const eventJson = event.parsedJson as { circle_id?: string };
            return eventJson?.circle_id && circleIds.includes(eventJson.circle_id);
          });
          // Add package info to each event
          relevantWalletEvents.forEach((event: any) => {
            event._packageId = packageId;
          });
          debugLog(`💰 Found ${relevantWalletEvents.length} relevant wallet events in package ${packageId}`);
          return relevantWalletEvents;
        } catch (error) {
          const errorMsg = getSuiRpcErrorMessage(error);
          if (isGracefulDashboardQueryError(error) && !isRateLimitedReadError(error)) {
            debugLog(`💰 Package ${packageId} not accessible, skipping wallet events...`);
          } else {
            console.warn(`💰 Wallet events for package ${packageId} couldn't be read, skipping them:`, errorMsg.substring(0, 100));
          }
          return [] as any[];
        }
      }));
      const allRelevantWalletEvents: any[] = lookups.flat();
      
        debugLog(`💰 Total relevant wallet events found: ${allRelevantWalletEvents.length} across ${packageIdsToCheck.length} packages`);
        return allRelevantWalletEvents;

      } catch (error) {
        console.warn('Wallet event enrichment failed, continuing without it:', error);
        return [];
      }
    } catch (outerError) {
      // Absolute final safety net - ensure function never throws
      console.warn('Wallet event enrichment hit an unexpected error, continuing without it:', outerError);
      return [];
    }
  }, []);
  
  // Batch validate circle objects with rate limiting
  const batchValidateCircles = useCallback(async (circleIds: string[], client: SuiClient): Promise<string[]> => {
    debugLog(`Batch validating ${circleIds.length} circles on ${getCurrentNetwork()} network...`);
    
    const batchSize = 3; // Small batches to avoid overwhelming RPC
    const validCircleIds: string[] = [];
    
    for (let i = 0; i < circleIds.length; i += batchSize) {
      const batch = circleIds.slice(i, i + batchSize);
      
      const validationPromises = batch.map(async (circleId, index) => {
        // Stagger requests within batch to avoid rate limiting
        await new Promise(resolve => setTimeout(resolve, index * 150));
        
        try {
          const isValid = await validateCircleOnNetwork(circleId, client);
          return isValid ? circleId : null;
        } catch (error) {
          debugLog(`Validation failed for circle ${circleId}:`, error);
          return null;
        }
      });
      
      const results = await Promise.allSettled(validationPromises);
      const batchValidIds = results
        .filter((result): result is PromiseFulfilledResult<string> => 
          result.status === 'fulfilled' && result.value !== null)
        .map(result => result.value);
      
      validCircleIds.push(...batchValidIds);
      
      // Delay between batches to ensure rate limiting compliance
      if (i + batchSize < circleIds.length) {
        await new Promise(resolve => setTimeout(resolve, 500));
      }
    }
    
    const filteredCount = circleIds.length - validCircleIds.length;
    if (filteredCount > 0) {
      debugLog(`Filtered out ${filteredCount} circles not available on ${getCurrentNetwork()} network`);
    }
    
    return validCircleIds;
  }, []);
  // Fetch recent transaction history for display
  const fetchTransactionHistory = useCallback(async () => {
    if (!userAddress) return [];

    const currentHistoryNetwork: HistoryNetwork = network === 'mainnet' ? 'mainnet' : 'testnet';
    // A new first page: an older page still loading belongs to the old list,
    // and so does an earlier first page still loading (another account or
    // network). Only the latest load writes the list, its paging, the error
    // and the loading state.
    historyLoad.current += 1;
    const load = historyLoad.current;

    setIsLoadingHistory(true);
    setHistoryError(null);
    setOlderHistory(NO_OLDER_HISTORY);
    setOlderHistoryError(null);
    setIsLoadingOlderHistory(false);

    try {
      // NJA-4876: only the transactions this address made can be read. The
      // reads serve `FromAddress` alone; the received-transactions query this
      // made too threw every time, silently. The dialog says what the list
      // leaves out (transaction-history-notices.ts).
      const sentResponse = await queryHistoryWithFallback(
        historyTransactionFilter(userAddress),
        'fetchSentTransactionHistory',
        currentHistoryNetwork,
        null,
      );
      if (load !== historyLoad.current) return [];

      if (sentResponse.failed) {
        setTransactionHistory([]);
        setHistoryError(HISTORY_LOAD_FAILED);
        return [];
      }

      const processedTransactions = toTransactionHistoryItems(
        sentResponse.data,
        userAddress,
        currentHistoryNetwork,
      );

      setTransactionHistory(processedTransactions);
      // NJA-4877: a page holds 50; when older ones exist, the list says so
      // and offers them, instead of stopping as if it were complete.
      setOlderHistory(olderHistoryAfter(sentResponse));
      return processedTransactions;
    } catch (error) {
      console.error('Error fetching transaction history:', error);
      if (load !== historyLoad.current) return [];
      setTransactionHistory([]);
      setHistoryError(HISTORY_LOAD_FAILED);
      return [];
    } finally {
      if (load === historyLoad.current) setIsLoadingHistory(false);
    }
  }, [userAddress, network]);

  // "Show older transactions": the next page, added under the list. A failed
  // read keeps the list and the button, and says so.
  const loadOlderTransactions = useCallback(async () => {
    if (!userAddress || olderHistory.kind !== 'more' || olderHistory.cursor === null) return;

    const load = historyLoad.current;
    const currentHistoryNetwork: HistoryNetwork = network === 'mainnet' ? 'mainnet' : 'testnet';
    setIsLoadingOlderHistory(true);
    setOlderHistoryError(null);

    try {
      const olderResponse = await queryHistoryWithFallback(
        historyTransactionFilter(userAddress),
        'fetchOlderTransactionHistory',
        currentHistoryNetwork,
        olderHistory.cursor,
      );
      if (load !== historyLoad.current) return;

      if (olderResponse.failed) {
        setOlderHistoryError(HISTORY_OLDER_LOAD_FAILED);
        return;
      }

      const olderTransactions = toTransactionHistoryItems(
        olderResponse.data,
        userAddress,
        currentHistoryNetwork,
      );
      setTransactionHistory((shown) => appendOlderHistory(shown, olderTransactions));
      setOlderHistory(olderHistoryAfter(olderResponse));
    } catch (error) {
      console.error('Error fetching older transaction history:', error);
      if (load === historyLoad.current) setOlderHistoryError(HISTORY_OLDER_LOAD_FAILED);
    } finally {
      if (load === historyLoad.current) setIsLoadingOlderHistory(false);
    }
  }, [userAddress, network, olderHistory]);

  // Extract circle events from contract-specific transactions
  const extractCircleEventsFromTransactions = useCallback(async (transactions: any[], userAddress: string) => {
    const circleEvents: any[] = [];
    const memberEvents: any[] = [];
    const custodyDepositedEvents: any[] = [];
    const activationEvents: any[] = [];
    const walletEvents: any[] = [];
    
    debugLog(`Extracting circle-related events from ${transactions.length} contract-specific transactions...`);
    
    for (const tx of transactions) {
      // Since we already filtered for contract-specific transactions, 
      // we can directly process the events without additional function checking
      if (tx.events && tx.events.length > 0) {
        for (const event of tx.events) {
          const eventWithTimestamp = {
            ...event,
            timestampMs: event.timestampMs ?? tx.timestampMs,
          };

          // Parse event types and filter for relevant ones
          if (event.type && event.parsedJson) {
            if (event.type.includes('CircleCreated')) {
              const eventData = event.parsedJson as CircleCreatedEvent;
              if (eventData.admin === userAddress) {
                circleEvents.push(eventWithTimestamp);
              }
            } else if (event.type.includes('MemberJoined')) {
              const eventData = event.parsedJson as MemberJoinedEvent;
              if (eventData.member === userAddress) {
                memberEvents.push(eventWithTimestamp);
              }
            } else if (event.type.includes('CustodyDeposited')) {
              const eventData = event.parsedJson as CustodyDepositedEvent;
              if (eventData.member === userAddress) {
                custodyDepositedEvents.push(eventWithTimestamp);
              }
            } else if (event.type.includes('CircleActivated')) {
              // CircleActivated events are relevant for all users to know activation status
              activationEvents.push(eventWithTimestamp);
            } else if (event.type.includes('CustodyWalletCreated')) {
              // Wallet creation events are useful for mapping circle IDs to wallet IDs
              walletEvents.push(eventWithTimestamp);
            }
          }
        }
      }
    }
    
    debugLog(`Extracted events - CircleCreated: ${circleEvents.length}, MemberJoined: ${memberEvents.length}, CustodyDeposited: ${custodyDepositedEvents.length}, CircleActivated: ${activationEvents.length}, WalletCreated: ${walletEvents.length}`);
    
    return {
      circleEvents,
      memberEvents,
      custodyDepositedEvents,
      activationEvents,
      walletEvents
    };
  }, []);

  // NJA-4876: the scan stops after a fixed number of pages and now says so
  // (stoppedAtCap, transactionsChecked) instead of only warning in the
  // console; the circle list shows it (transaction-circle-scan.ts).
  // NJA-4877: each page is read through the circle-list limiter, not the page
  // queue (9 s of spacing for ten pages). A page that can't be read, after
  // the limiter's waits for a 429 or a failure in transit, fails the scan, and
  // the load ends degraded. The queue's graceful mode answered such a page with
  // an empty list, which the scan took for the end of the history.
  const queryUserCircleEventsFromTransactions = useCallback(async (
    client: SuiClient,
    userAddress: string
  ): Promise<TransactionCircleScan<any>> => {
    const scan = await scanRecentTransactions<any>((cursor) =>
      circleListReads.run(() => client.queryTransactionBlocks({
        filter: { FromAddress: userAddress },
        cursor,
        limit: 1000,
        order: 'descending',
        options: { showEvents: true }
      })),
    );

    const relevantTransactions = scan.transactions.filter((tx: any) =>
      Array.isArray(tx?.events) &&
      tx.events.some((event: any) =>
        typeof event?.type === 'string' &&
        event.type.includes('::njangi_circles::')
      )
    );

    if (scan.stoppedAtCap) {
      console.warn(`Stopped transaction-based circle discovery after ${scan.transactionsChecked} transactions for ${userAddress}`);
    }

    const { circleEvents, memberEvents } = await extractCircleEventsFromTransactions(
      relevantTransactions,
      userAddress,
    );

    return {
      events: mergeDiscoveredCircleEvents(circleEvents, memberEvents),
      stoppedAtCap: scan.stoppedAtCap,
      transactionsChecked: scan.transactionsChecked,
    };
  }, [extractCircleEventsFromTransactions]);
  // Helper function to get all user addresses (current implementation returns single address)
  // TODO: Extend this to support multiple addresses per user across different OAuth providers
  const getAllUserAddresses = useCallback(async (): Promise<string[]> => {
    // Current implementation only returns the single authenticated address
    // In the future, this could be extended to:
    // 1. Query a user profile service to get linked addresses
    // 2. Check for addresses generated from different OAuth providers
    // 3. Query transaction history to identify related addresses
    
    if (!userAddress) {
      return [];
    }
    
    // For now, return only the current user address
    // This can be extended to return multiple addresses when user profile linking is implemented
    return [userAddress];
  }, [userAddress]);

  const fetchUserCircles = useCallback(async (forceRefresh: boolean = false) => {
    debugLog('🔍 DEBUG: fetchUserCircles starting...', { forceRefresh, userAddress: userAddress?.slice(0, 6) + '...' });
    debugLog('🔍 DEBUG: Full userAddress =', userAddress);

    if (!userAddress) {
      debugLog('No user address, skipping fetch');
      return;
    }

    const cacheKey = getCacheKey(userAddress, 'circles');
    const isInitialLoadWithCache = circles.length > 0;
    const cacheStale = isCacheStale(cacheKey, CACHE_CONFIG.CIRCLES_TTL);
    
    debugLog('Cache status:', { 
      isInitialLoadWithCache, 
      cacheStale, 
      forceRefresh,
      circlesLength: circles.length 
    });
    
    // Early return if we have fresh cached data and not forcing refresh
    if (!forceRefresh && isInitialLoadWithCache && !cacheStale) {
      circlesShownFromFreshCache.current = true;
      console.log('Using fresh cached data, skipping fetch');
      const savedCoverage = savedCircleScanCoverage(userAddress);
      if (savedCoverage) setCircleScanCoverage(savedCoverage);
      setLoading(false);
      return;
    }
    
    // This load reads the list: whatever it shows answers the join requests
    // sent so far.
    circlesShownFromFreshCache.current = false;

    // If we have cached data but it's stale, show cached data and refresh in background
    if (!forceRefresh && isInitialLoadWithCache && cacheStale) {
      debugLog('Cache is stale, refreshing in background...');
      setIsBackgroundRefreshing(true);
    } else if (!isInitialLoadWithCache) {
      // No cached data, show loading
      setLoading(true);
    }
    setError('');
    setNetworkError({ type: null, message: '', canRetry: false, retryCount: 0 });
    setLoadingProgress({ stage: 'network_validation', current: 0, total: 0, message: 'Validating network configuration...' });

    // This load's early circle reads; a load still running from before stops showing circles.
    activeCircleReads.current?.close();
    let earlyCircleReads: ProgressiveCircleReads<CircleLead> | null = null;
    unconfirmedCircleCards.current = false;
    // True when this load is still the latest and showed cards it never confirmed.
    const stoppedWithUnconfirmedCards = () =>
      earlyCircleReads !== null &&
      activeCircleReads.current === earlyCircleReads &&
      unconfirmedCircleCards.current;

    try {
      // Validate network configuration before proceeding
      const currentRpcUrl = getCurrentRpcUrl();
      const currentPackageId = getCurrentPackageId();
      const currentNetwork = getCurrentNetwork();
      
      debugLog('🌍 fetchUserCircles: Network validation:', { 
        currentNetwork, 
        currentRpcUrl, 
        currentPackageId,
        localRpcUrl: rpcUrl 
      });
      
      // Ensure we have valid network configuration
      if (!currentRpcUrl || !currentPackageId) {
        throw new Error(`Invalid network configuration for ${currentNetwork}: missing RPC URL or package ID`);
      }
      
      // Use official Sui RPC for circle fetching to avoid rate limits
      const rpcCandidates = getRpcCandidateUrls(currentNetwork);
      debugLog('🌍 fetchUserCircles: Using shared RPC candidates:', rpcCandidates);

      // Use the first shared candidate and let the pooled client transport fail over.
      const client = getSuiClientFromPool(rpcCandidates[0]);

      // NJA-4877: each circle is shown as soon as it is read, instead of after
      // every source and lookup below has finished (30-55 s for an organizer
      // with 31 circles). The early cards are a preview: the full load below
      // still decides the final list and is the only thing saved. Both read a
      // circle through readCircleCard, once per lead (progressive-circle-load.ts).
      const circleObjectOptions = {
        showType: true,
        showOwner: true,
        showContent: true,
        showDisplay: false,
        showStorageRebate: false,
        showPreviousTransaction: false,
        showBcs: false,
      };
      // Extract transaction input data directly from the transaction data we already have
      const transactionInputMap = new Map<string, TransactionInputData>();
      const verifyMembershipOnce = oncePerKey(
        (circleId: string) => circleId,
        (circleId: string) => isCurrentMemberOrAdmin(client, circleId, userAddress),
      );
      // The circle's dynamic fields, read once per circle in this load.
      const readCircleFieldsOnce = oncePerKey(
        (circleId: string, _objectData: any) => circleId,
        async (circleId: string, objectData: any) => {
          // Cache individual circle object data
          const objectCacheKey = getCacheKey(userAddress, 'circleObject', circleId);
          const circleData = await cachedApiCall(
            objectCacheKey,
            async () => {
                // **OPTIMIZATION 3**: Get dynamic fields without delay (already rate-limited by batch processing)
                // A failed read must throw, not become `[]`: with no fields the
                // circle's config is never found, and the card showed (and
                // cached) default amounts and a 3-member cap as if real.
                // Sui GraphQL first: every JSON-RPC endpoint can refuse at once
                // (NJA-2830) while GraphQL still answers. A failed, malformed or
                // partial GraphQL list throws and falls to JSON-RPC, which reads
                // every page too; when both fail this still throws, so the circle
                // is counted unreadable rather than read from a partial list.
                const fieldsNetwork = getCurrentNetwork();
                let dynamicFields: Array<DynamicFieldReading>;
                try {
                  dynamicFields = await readDynamicFieldsViaGraphql(fieldsNetwork, circleId);
                } catch (graphqlError) {
                  const graphqlErrorMessage = graphqlError instanceof Error ? graphqlError.message : String(graphqlError);
                  console.warn(`GraphQL could not list the dynamic fields of circle ${circleId} on ${fieldsNetwork}, trying JSON-RPC: ${graphqlErrorMessage}`);
                  dynamicFields = await readDynamicFieldsViaJsonRpc(client, circleId);
                }
                debugLog(`📋 Dynamic fields for circle ${circleId}:`, dynamicFields.length, 'fields');

                // Add transaction input data if we have it
                const transactionInput = transactionInputMap.get(circleId);

                // Add type assertions for the EnhancedObjectData
                const enhancedObjectData = {
                  ...objectData,
                  data: {
                    ...objectData.data,
                    dynamicFields,
                  },
                  transactionInput
                };

                return enhancedObjectData;
              },
              CACHE_CONFIG.API_RESPONSE_TTL
            );
          return circleData ?? null;
        },
      );
      // A circle's config, read once per load whichever lead asks for it.
      const readCircleConfigOnce = oncePerKey(
        (configObjectId: string) => configObjectId,
        (configObjectId: string) => getCircleConfigFieldsByObjectId(client, configObjectId),
      );
      // The circle's card from its fields and config, processed once per lead.
      const processCircleOnce = oncePerKey(
        (circleId: string, metadata: CircleLead, _circleData: any) => circleLeadKey(circleId, metadata),
        async (_circleId: string, metadata: CircleLead, circleData: any) => {
          // Process circle using the helper function with all data sources;
          // it throws when the circle's config can't be read.
          return processCircleObject(
            circleData,
            userAddress,
            metadata.eventData as CircleCreatedEvent | undefined,
            client,
            metadata.createdAt,
            metadata.transactionDigest,
            readCircleConfigOnce,
          );
        },
      );
      // One circle's card from its object read. Each '...-unreadable' kind is
      // a read that failed: the circle is not gone, so the full load counts it
      // and calls itself incomplete.
      type CircleCardRead =
        | { kind: 'circle'; circle: Circle }
        | { kind: 'gone' | 'none' | 'object-unreadable' }
        | { kind: 'fields-unreadable' | 'config-unreadable'; error: unknown };
      const readCircleCard = async (
        circleId: string,
        metadata: CircleLead,
        objectData: any,
        extras: { memberCount: number; walletId?: string },
      ): Promise<CircleCardRead> => {
        if (!objectData?.data || objectData.error) {
          if (isGoneObjectResponse(objectData)) return { kind: 'gone' };
          return { kind: 'object-unreadable' };
        }
        let circleData;
        try {
          circleData = await readCircleFieldsOnce(circleId, objectData);
        } catch (error) {
          return { kind: 'fields-unreadable', error };
        }
        if (!circleData) return { kind: 'none' };
        let processedCircle;
        try {
          processedCircle = await processCircleOnce(circleId, metadata, circleData);
        } catch (error) {
          return { kind: 'config-unreadable', error };
        }
        if (!processedCircle) return { kind: 'none' };
        const safeCircleData = {
          ...processedCircle,
          id: processedCircle?.id ?? '',
          name: typeof processedCircle?.name === 'string' ? processedCircle.name : '',
          admin: typeof processedCircle?.admin === 'string' ? processedCircle.admin : '',
          // Use the value recomputed from the loaded object (admin === userAddress).
          // metadata.isAdmin is a placeholder (false) for receipt-only-discovered
          // circles, so trusting it here would mis-label a receipt-discovered admin.
          isAdmin: processedCircle?.isAdmin ?? metadata.isAdmin,
          memberStatus: 'active' as const
        } as Circle;
        // Use blockchain's current_members field as primary source, with event-based count as fallback
        const finalMemberCount = safeCircleData.currentMembers > 0
          ? safeCircleData.currentMembers
          : extras.memberCount;
        return {
          kind: 'circle',
          circle: {
            ...safeCircleData,
            currentMembers: finalMemberCount,
            isActive: safeCircleData.isActive,
            walletId: extras.walletId || undefined
          },
        };
      };
      const loadCircleReads = createProgressiveCircleReads<CircleLead, Circle>({
        read: async (circleId, lead) => {
          const [objectData] = await client.multiGetObjects({ ids: [circleId], options: circleObjectOptions });
          // No wallet id yet: the full load adds it. The member-count fallback
          // is the admin alone, as in the full load.
          const card = await readCircleCard(circleId, lead, objectData, { memberCount: 1 });
          return card.kind === 'circle' ? card.circle : null;
        },
        show: (found) => {
          if (addsNewCircles(renderedCircles.current, found)) unconfirmedCircleCards.current = true;
          setCircles((shown) => mergeCirclesById(shown, found));
        },
        onReadError: (circleId, readError) => {
          // A failed object read is read again in the full load's batch; a
          // failed fields or config read is shared (oncePerKey), and the full
          // load counts the circle as unreadable.
          console.warn(`Early read of circle ${circleId} failed; the full load decides whether it is shown:`, readError);
        },
      });
      earlyCircleReads = loadCircleReads;
      activeCircleReads.current = loadCircleReads;
      const offerEarlyCircleEvents = (events: unknown) => {
        if (!Array.isArray(events)) return;
        void loadCircleReads.offer(addEventLeads(emptyCircleLeads(), events).leads);
      };
      // Membership receipts are the quickest source, so they start first. A
      // receipt is only a hint: each one is checked against the circle's live
      // members before its circle is shown. The full load reuses this answer
      // and reports a failure.
      const receiptCircleIdsPromise = discoverMemberCircleIds(userAddress, { network: currentNetwork });
      receiptCircleIdsPromise
        .then(async (receiptCircleIds) => {
          const verified = await Promise.all(
            receiptCircleIds.map(async (circleId) => ((await verifyMembershipOnce(circleId)) ? circleId : null)),
          );
          const receiptLeads = emptyCircleLeads();
          for (const circleId of verified) {
            if (circleId) addReceiptLead(receiptLeads, circleId);
          }
          await loadCircleReads.offer(receiptLeads.leads);
        })
        .catch(() => {
          // Reported by the full load below.
        });

      // Get all user addresses for comprehensive circle fetching
      const allUserAddresses = await getAllUserAddresses();
      debugLog('Fetching circles for user addresses:', allUserAddresses);
      
      setLoadingProgress({ stage: 'fetching_events', current: 1, total: 3, message: 'Fast loading recent circles...' });
      
      // NEW PROGRESSIVE APPROACH: Fast initial load of 5 most recent circles!
      debugLog(`🚀 Progressive loading: Fast initial load for ${getCurrentNetwork()} network...`);
      let initialResults = {
        circles: [] as any[],
        adminCursor: undefined as string | undefined,
        memberCursor: undefined as string | undefined,
        hasMoreAdmin: false,
        hasMoreMember: false,
        degraded: false as boolean | undefined,
      };
      
      try {
        // The two discovery sources (event-based circle scan + the user's own
        // transaction-derived events) are independent, so run them concurrently
        // instead of one-after-the-other. Both are cached via cachedApiCall.
        const initialCacheKey = getCacheKey(userAddress, 'initialCircles');
        // The scan's result carries its coverage now, so it is cached under a
        // new key: an older entry (a bare event list) is never read as one.
        const transactionDiscoveryCacheKey = getCacheKey(userAddress, 'transactionCircleScan');
        const [initialResultsFromScan, transactionScan] = await Promise.all([
          cachedApiCall(
            initialCacheKey,
            async () => {
              const scan = await queryInitialUserCircles(client, userAddress, currentPackageId, INITIAL_LOAD_SIZE, offerEarlyCircleEvents);
              // A degraded scan is not an answer. cachedApiCall caches whatever
              // resolves, so returning it would serve "no circles" again on the
              // next load and on Refresh; failing here keeps it out of the cache
              // and lands in the handler below, which keeps the saved circles.
              if (scan.degraded) throw new Error('Circle scan degraded: some event queries failed.');
              return scan;
            },
            CACHE_CONFIG.CIRCLES_TTL / 2, // Shorter cache for initial load to keep it fresh
          ).then((scan) => {
            offerEarlyCircleEvents(scan?.circles);
            return scan;
          }),
          cachedApiCall(
            transactionDiscoveryCacheKey,
            () => queryUserCircleEventsFromTransactions(client, userAddress),
            CACHE_CONFIG.CIRCLES_TTL / 2,
          ).then((events) => {
            offerEarlyCircleEvents(events);
            return events;
          }),
        ]);
        initialResults = initialResultsFromScan;
        const transactionDiscoveredEvents = transactionScan.events;
        setCircleScanCoverage({
          stoppedAtCap: transactionScan.stoppedAtCap,
          transactionsChecked: transactionScan.transactionsChecked,
        });

        if (transactionDiscoveredEvents.length > 0) {
          initialResults = {
            ...initialResults,
            circles: mergeDiscoveredCircleEvents(initialResults.circles, transactionDiscoveredEvents),
          };
          debugLog(`🧾 Supplemented initial discovery with ${transactionDiscoveredEvents.length} transaction-derived circle events`);
        }
        
        debugLog(`🚀 Fast initial load results:`, {
          circles: initialResults.circles.length,
          hasMoreAdmin: initialResults.hasMoreAdmin,
          hasMoreMember: initialResults.hasMoreMember
        });
        
        // Update pagination state
        setPaginationState({
          adminCursor: initialResults.adminCursor,
          memberCursor: initialResults.memberCursor,
          hasMoreAdmin: initialResults.hasMoreAdmin,
          hasMoreMember: initialResults.hasMoreMember,
          totalFetched: initialResults.circles.length
        });
        
      } catch (error) {
        console.error('Error in fast initial load:', error);
        
        // Set appropriate network error
        setNetworkError({
          type: 'connection_failed',
          message: 'Failed to load recent circles. Some circles may not be displayed.',
          canRetry: true,
          retryCount: networkError.retryCount + 1
        });
        
        // Try to use any cached data as fallback
        const cachedData = getCacheItem(getCacheKey(userAddress, 'initialCircles'), CACHE_CONFIG.CIRCLES_TTL * 3);
        if (cachedData && cachedData.circles) {
          debugLog(`🔍 DEBUG: Using stale cached data with ${cachedData.circles.length} circles`);
          debugLog(`🔍 DEBUG: This is why our fetchUserCircles debug logs don't show - using cache instead!`);
          // NJA-4877: the load failed, so a saved list is not the user's
          // circles: degraded makes the full load merge it, never replace.
          // (A scan page refused after the limiter's waits lands here while
          // the event scan's fresh result sits in this cache entry.)
          initialResults = { ...cachedData, degraded: true };
          setPaginationState({
            adminCursor: cachedData.adminCursor,
            memberCursor: cachedData.memberCursor,
            hasMoreAdmin: cachedData.hasMoreAdmin,
            hasMoreMember: cachedData.hasMoreMember,
            totalFetched: cachedData.circles.length
          });
        } else {
          console.warn('No cached initial data available, continuing with empty dataset');
          // The load failed: an empty list here means "unknown", not "none".
          initialResults = { circles: [], adminCursor: undefined, memberCursor: undefined, hasMoreAdmin: false, hasMoreMember: false, degraded: true };
          setPaginationState({
            adminCursor: undefined,
            memberCursor: undefined,
            hasMoreAdmin: false,
            hasMoreMember: false,
            totalFetched: 0
          });
        }
      }
      
      // Process the initial circles efficiently
      debugLog(`🎯 Processing ${initialResults.circles.length} initial circles...`);
      
      // Extract circle IDs from initial results
      const initialCircleIds = initialResults.circles.map(event => {
        const eventData = event.parsedJson as CircleCreatedEvent | MemberJoinedEvent;
        return eventData.circle_id;
      }).filter(Boolean);
      
      // Wallet ids come from the CustodyWalletCreated events, best-effort: on
      // failure the page still renders without them. (The dynamic-field read
      // that ran beside this matched no field, a 20-request no-op; removed in
      // NJA-4877.)
      let walletEvents: any[] = [];
      if (initialCircleIds.length > 0) {
        setLoadingProgress({ stage: 'fetching_events', current: 2, total: 3, message: 'Loading wallet info...' });
        walletEvents = await queryWalletEventsForCircles(client, currentPackageId, initialCircleIds, userAddress).catch((error) => {
          console.warn('Wallet event enrichment failed, continuing without it:', error);
          return [] as any[];
        });
      }

      // Create a map of circle IDs to wallet IDs (from targeted wallet events)
      const circleWalletMap = new Map<string, string>();
      for (const event of walletEvents) {
        if (event.parsedJson && typeof event.parsedJson === 'object') {
          const eventJson = event.parsedJson as { circle_id?: string, wallet_id?: string };
          if (eventJson.circle_id && eventJson.wallet_id) {
            circleWalletMap.set(eventJson.circle_id, eventJson.wallet_id);
          }
        }
      }
      debugLog('Circle to wallet ID mapping:', Object.fromEntries(circleWalletMap));
      
      // Create a member count map based on member events (used as fallback only)
      const memberCountMap = new Map<string, Set<string>>();
      
      // Add admins (circle creators) to member count for fallback
      debugLog(`Processing ${initialResults.circles.length} circle creation events for fallback member count`);
      for (const event of initialResults.circles) {
        if (event.parsedJson && typeof event.parsedJson === 'object') {
          const eventJson = event.parsedJson as CircleCreatedEvent;
          if (eventJson.circle_id && eventJson.admin) {
            if (!memberCountMap.has(eventJson.circle_id)) {
              memberCountMap.set(eventJson.circle_id, new Set<string>());
            }
            memberCountMap.get(eventJson.circle_id)!.add(eventJson.admin);
          }
        }
      }
      
      // Add members from MemberJoined events for fallback
      const fallbackMemberEvents: any[] = []; // Empty array for now - member counts will be fetched per circle as needed
      debugLog(`Processing ${fallbackMemberEvents.length} member join events for fallback member count`);
      for (const event of fallbackMemberEvents) {
        if (event.parsedJson && typeof event.parsedJson === 'object') {
          const eventJson = event.parsedJson as { circle_id?: string, member?: string };
          if (eventJson.circle_id && eventJson.member) {
            if (!memberCountMap.has(eventJson.circle_id)) {
              memberCountMap.set(eventJson.circle_id, new Set<string>());
            }
            memberCountMap.get(eventJson.circle_id)!.add(eventJson.member);
          }
        }
      }
      
      debugLog(`Created fallback member count map for ${memberCountMap.size} circles`);
      
      // Helper function to extract cycle_day from transaction inputs
      const extractCycleDayFromTransaction = (tx: any): number | undefined => {
        try {
          // Try to extract from the transaction data that we already have
          if (tx?.transaction?.data?.transaction?.kind === 'ProgrammableTransaction') {
            const txData = tx.transaction.data.transaction;
            const inputs = txData.inputs || [];
            
            // Try to find the cycle_day input (typically at index 6 for create_circle calls)
            if (inputs.length > 6 && inputs[6].type === 'pure' && inputs[6].valueType === 'u64') {
              const cycleDay = inputs[6].value;
              debugLog(`Found cycle_day ${cycleDay} from transaction inputs`);
              return Number(cycleDay);
            }
          }
        } catch (error) {
          debugLog('Could not extract cycle_day from transaction inputs:', error);
        }
        return undefined;
      };
      
      // Process initial circle events: a CircleCreated event makes the user its
      // admin; a MemberJoined event names the circle, and shows it only for an
      // active or pending member not already its admin (exited or suspended
      // members' circles stay known but hidden). The early cards use the same
      // rule (progressive-circle-load.ts addEventLeads).
      const discoveredLeads = addEventLeads(emptyCircleLeads(), initialResults.circles);
      const allUserCircleIds = discoveredLeads.circleIds;
      const circleMetadata = discoveredLeads.leads;

      // Scalable membership discovery (L3): owned soulbound CircleMembership
      // receipts. getOwnedObjects is server-side filtered by owner+type — cost
      // scales with the user's memberships, not the global MemberJoined stream
      // (which can't be filtered by member address server-side). Additive: only
      // surfaces circles the event scan missed.
      //
      // A receipt is a HINT, not proof of current membership: it's soulbound
      // and survives a removal, so each candidate the event scan didn't already
      // surface is VERIFIED against the circle's live members table before we
      // trust it — the receipt path's equivalent of the event path's
      // MemberRemoved filtering. Verification is O(the user's receipt circles).
      try {
        const receiptCircleIds = await receiptCircleIdsPromise;
        const undiscovered = receiptCircleIds.filter((cid) => !allUserCircleIds.has(cid));
        let unverifiable = 0;
        const verified = await Promise.all(
          undiscovered.map(async (cid) => {
            const current = await verifyMembershipOnce(cid);
            if (current === null) unverifiable += 1;
            return current ? cid : null;
          }),
        );
        if (unverifiable > 0) {
          // Unknown is not "not a member": report the list as incomplete so
          // the merge below keeps what the user already saw.
          console.warn(`🎟️ Could not verify ${unverifiable} receipt circle(s); marking the scan incomplete`);
          initialResults = { ...initialResults, degraded: true };
        }
        let surfaced = 0;
        for (const cid of verified) {
          if (!cid) continue;
          // isAdmin is recomputed from the loaded object in processCircleObject
          // and the safeCircleData spread now uses processedCircle.isAdmin, so
          // this placeholder is never the displayed value.
          addReceiptLead(discoveredLeads, cid);
          surfaced += 1;
        }
        if (surfaced > 0) {
          debugLog(`🎟️ Membership receipts surfaced ${surfaced} verified circle(s) the event scan missed`);
        }
      } catch (membershipError) {
        // Circles known only by their receipt are missing from this pass, so
        // the list is incomplete, not final.
        console.warn('Membership receipt discovery failed; marking the scan incomplete:', membershipError);
        initialResults = { ...initialResults, degraded: true };
      }

      // Circles we know about ONLY because the event scan found them hold no
      // membership receipt. That makes them fragile: `getOwnedObjects` works on
      // every RPC endpoint, but event history does not — publicnode and suiscan
      // both refuse it, leaving blockvision as the sole source and it
      // rate-limits. Such a circle can silently vanish from this dashboard on a
      // bad RPC day. Offer a one-signature backfill instead of leaving it to
      // luck. Only current-lineage circles qualify; retired packages have no
      // claim_membership to call.
      try {
        const receiptSet = new Set(await receiptCircleIdsPromise);
        const currentPackageId = getCurrentPackageId();
        const missing = Array.from(allUserCircleIds)
          .filter((cid) => !receiptSet.has(cid))
          .map((circleId) => ({ packageId: currentPackageId, circleId }));
        setCirclesMissingReceipts(missing);
        if (missing.length > 0) {
          debugLog(`🎟️ ${missing.length} circle(s) have no membership receipt and depend on the event scan`);
        }
      } catch {
        setCirclesMissingReceipts([]);
      }

      debugLog(`Found ${allUserCircleIds.size} unique circles for user:`, Array.from(allUserCircleIds));

      setLoadingProgress({ stage: 'validating_circles', current: 2, total: 4, message: `Processing ${allUserCircleIds.size} circles on ${getCurrentNetwork()}...` });

      // Skip strict validation - circles from events are already valid
      // Validation was incorrectly filtering out circles from multiple package IDs
      const allCircleIds = Array.from(allUserCircleIds);
      debugLog(`✅ Processing ALL ${allCircleIds.length} circles found on ${getCurrentNetwork()} (skipping validation - circles from events are valid)`);
      
      const circleIds = allCircleIds;
      setLoadingProgress({ stage: 'processing_circles', current: 3, total: 4, message: `Processing ${circleIds.length} validated circles...` });

      debugLog(`📦 OPTIMIZED: Batch fetching ${circleIds.length} circles using multiGetObjects...`);
      // 50 is Sui's multiGetObjects cap — one round-trip covers up to 50
      // circles. The failover transport (cooldown + RPC fallback) now handles
      // the reliability concern that previously forced this down to 10, so most
      // users load all their circles in a single batch with no inter-batch wait.
      const batchSize = 50;
      const allProcessedCircles: Circle[] = [];
      // Circles left out of this pass because a read FAILED. They are not
      // gone, so the list is incomplete and the degraded merge keeps them.
      let unreadableCircles = 0;

      for (let i = 0; i < circleIds.length; i += batchSize) {
        const batch = circleIds.slice(i, i + batchSize);
        debugLog(`📦 Fetching batch ${Math.floor(i / batchSize) + 1}/${Math.ceil(circleIds.length / batchSize)} (${batch.length} circles)`);
        
        // **OPTIMIZATION 1**: Fetch ALL circles in this batch with ONE API call (with retry)
        let batchObjectsData;
        let retryCount = 0;
        const maxRetries = 3;
        
        while (retryCount < maxRetries) {
          try {
            batchObjectsData = await client.multiGetObjects({
              ids: batch,
              options: circleObjectOptions,
            });
            debugLog(`✅ Fetched ${batch.length} circles in one call`);
            break; // Success, exit retry loop
          } catch (error) {
            retryCount++;
            const errorMsg = error instanceof Error ? error.message : String(error);
            console.warn(`⚠️ Batch fetch attempt ${retryCount}/${maxRetries} failed: ${errorMsg}`);
            
            if (retryCount >= maxRetries) {
              console.warn(`⚠️ multiGetObjects failed after ${maxRetries} attempts. Falling back to per-object fetches for this batch.`);
              try {
                const fallbackObjects = await batchFetchCircleObjects(batch, client, {
                  maxConcurrent: 2,
                  showType: true,
                  showOwner: true,
                  showContent: true
                });

                batchObjectsData = batch.map((circleId) => {
                  const objectData = fallbackObjects.get(circleId);
                  return objectData && Object.keys(objectData).length > 0 ? objectData : null;
                });

                debugLog(`✅ Fallback fetch completed for ${batch.length} circles`);
              } catch (fallbackError) {
                const fallbackErrorMsg = fallbackError instanceof Error ? fallbackError.message : String(fallbackError);
                console.warn(`⚠️ Fallback object fetch failed for batch: ${fallbackErrorMsg}`);
                batchObjectsData = null;
              }
              break;
            } else {
              // Exponential backoff: 1s, 2s, 4s
              const delayMs = Math.pow(2, retryCount - 1) * 1000;
              debugLog(`⏳ Retrying in ${delayMs}ms...`);
              await new Promise(resolve => setTimeout(resolve, delayMs));
            }
          }
        }

        // Skip this batch if all retries failed
        if (!batchObjectsData) {
          console.warn(`⏭️ Skipping batch of ${batch.length} circles due to network errors`);
          unreadableCircles += batch.length;
          continue;
        }
        
        // **OPTIMIZATION 2**: Process all circles in parallel (no delays). A
        // circle the early cards already read is not read again (readCircleCard
        // reads once per lead).
        const batchPromises = batch.map(async (circleId, batchIndex) => {
          const metadata = circleMetadata.get(circleId);
          if (!metadata) return null;
          debugLog(`⚡ Processing circle ${i + batchIndex + 1}/${circleIds.length}: ${circleId}`);
          const card = await readCircleCard(circleId, metadata, batchObjectsData[batchIndex], {
            // Update with the actual member count from events (1: the admin alone)
            memberCount: memberCountMap.has(circleId) ? memberCountMap.get(circleId)!.size : 1,
            // Try to get wallet ID from map (already batch-fetched)
            walletId: circleWalletMap.get(circleId),
          });
          switch (card.kind) {
            case 'circle':
              return card.circle;
            case 'gone':
              debugLog(`Circle ${circleId} no longer exists, skipping...`);
              return null;
            case 'object-unreadable':
              console.warn(`Circle ${circleId} could not be read this time, keeping it out of this pass`);
              unreadableCircles += 1;
              return null;
            case 'fields-unreadable':
              console.warn(`Could not read circle ${circleId}; keeping it out of this pass:`, card.error);
              unreadableCircles += 1;
              return null;
            case 'config-unreadable':
              console.warn(`Could not process circle ${circleId}; keeping it out of this pass:`, card.error);
              unreadableCircles += 1;
              return null;
            default:
              return null;
          }
        });
        
        // Wait for batch to complete
        const batchResults = await Promise.allSettled(batchPromises);
        
        // Process batch results
        batchResults.forEach(result => {
          if (result.status === 'fulfilled' && result.value) {
            allProcessedCircles.push(result.value);
          }
        });
        
        // Light spacer between batches (only reached by users with >50 circles).
        // The failover client already backs off on rate limits, so the previous
        // fixed 1s wait was the dominant wall-clock cost for no added safety.
        if (i + batchSize < circleIds.length) {
          debugLog('Waiting between batches...');
          await new Promise(resolve => setTimeout(resolve, 200));
        }
      }
      
      if (unreadableCircles > 0) {
        console.warn(`[dashboard] ${unreadableCircles} circle(s) could not be read; marking the scan incomplete`);
        initialResults = { ...initialResults, degraded: true };
      }

      // The full load decides the list from here: an early read that lands
      // later must not add back a circle it left out.
      loadCircleReads.close();

      // allProcessedCircles is already populated from batch processing above
      debugLog(`Successfully processed ${allProcessedCircles.length} circles`);
      
      debugLog(`Processed ${allProcessedCircles.length} circles before deduplication`);
      debugLog('Circle IDs before deduplication:', allProcessedCircles.map(c => c.id));
      
      // Implement robust deduplication using Map to ensure no duplicates
      const uniqueCirclesMap = new Map<string, Circle>();
      
      allProcessedCircles.forEach(circle => {
        const existingCircle = uniqueCirclesMap.get(circle.id);
        
        if (!existingCircle) {
          // First time seeing this circle, add it
          uniqueCirclesMap.set(circle.id, circle);
        } else {
          // Circle already exists, prioritize admin status
          if (circle.isAdmin && !existingCircle.isAdmin) {
            // Replace member status with admin status
            uniqueCirclesMap.set(circle.id, { ...circle, isAdmin: true });
          }
          // If both are admin or both are member, keep the existing one
        }
      });
      
      // Convert to final array with no duplicates
      const freshCirclesArray = Array.from(uniqueCirclesMap.values());
      
      debugLog(`Final circles array after deduplication: ${freshCirclesArray.length} circles`);
      debugLog('Final circle IDs:', freshCirclesArray.map(c => c.id));

      // A degraded scan that produced nothing is UNKNOWN, not "no circles".
      // Rendering it would show the Join/Create empty state to a member who
      // has circles, and caching it would persist that lie to localStorage.
      // Keep whatever we already had and surface the network banner instead
      // — which is exactly what the error handler below was built to do.
      if (initialResults.degraded && freshCirclesArray.length === 0) {
        console.warn('[dashboard] circle scan degraded and empty — keeping cached circles');
        if (stoppedWithUnconfirmedCards()) setCircleListStopped(true);
        setNetworkError({
          type: 'service_unavailable',
          message:
            "We couldn't reach the network to load your circles. Anything already saved is still shown below.",
          canRetry: true,
          retryCount: networkError.retryCount + 1,
        });
        setLoading(false);
        return;
      }

      if (initialResults.degraded) {
        // Part of the scan failed (other sources still found circles). Show
        // what loaded next to what was already on screen, and keep both the
        // saved list and the Navbar's admin ids as they were: a partial list
        // is not the user's circles.
        console.warn('[dashboard] circle scan degraded — merging, not replacing');
        setNetworkError({
          type: 'service_unavailable',
          message: "We couldn't load all of your circles just now, so some may be missing. Try again in a moment.",
          canRetry: true,
          retryCount: networkError.retryCount + 1,
        });
        setCircles(prev => {
          const byId = new Map(prev.map(circle => [circle.id, circle]));
          freshCirclesArray.forEach(circle => byId.set(circle.id, circle));
          return Array.from(byId.values());
        });
        setCircleListStopped(false);
        setCirclesReadCount((count) => count + 1);
      } else {
        // Always update the circles state with fresh data and cache it
        setCircles(freshCirclesArray);
        setCircleListStopped(false);
        setCirclesReadCount((count) => count + 1);
        setCacheItem(cacheKey, freshCirclesArray);

        // Store admin circle IDs in localStorage for use by the Navbar component
        const adminCircleIds = freshCirclesArray
          .filter(circle => circle.isAdmin)
          .map(circle => circle.id);

        debugLog('Storing admin circle IDs in localStorage:', adminCircleIds);
        localStorage.setItem('adminCircles', JSON.stringify(adminCircleIds));
      }
      
      // Update progress to completed
      setLoadingProgress({ stage: 'completed', current: 3, total: 3, message: `Successfully loaded ${freshCirclesArray.length} circles` });
      
      // If this was a background refresh, show a subtle notification
      if (isBackgroundRefreshing) {
        toast.success(`${freshCirclesArray.length} circles updated`, { duration: 2000 });
      }
    } catch (error) {
      console.error('Error fetching circles:', error);
      
      // Enhanced error categorization and user feedback
      let errorType: 'network_mismatch' | 'connection_failed' | 'service_unavailable' = 'connection_failed';
      let userMessage = 'Failed to fetch circles. Please check your connection and try again.';
      let canRetry = true;
      
      if (error instanceof Error) {
        if (error.message.includes('Invalid network configuration')) {
          errorType = 'service_unavailable';
          userMessage = 'Network configuration error. Please refresh the page to reinitialize network settings.';
          canRetry = true;
        } else if (error.message.includes('Network mismatch') || error.message.includes('not found')) {
          errorType = 'network_mismatch';
          userMessage = `Some circles may not be available on ${getCurrentNetwork()} network. Try switching networks or refreshing.`;
          canRetry = true;
        } else if (error.message.includes('Circuit breaker open') || error.message.includes('Service temporarily unavailable')) {
          errorType = 'service_unavailable';
          userMessage = 'Service is temporarily unavailable due to high load. Please wait a moment and try again.';
          canRetry = true;
        } else if (error.message.includes('Failed to fetch') || error.message.includes('NetworkError') || error.message.includes('fetch')) {
          errorType = 'connection_failed';
          userMessage = 'Connection failed. This might be due to network configuration or connectivity issues. Please check your internet connection and try again.';
          canRetry = true;
        } else if (error.message.includes('timeout')) {
          errorType = 'connection_failed';
          userMessage = 'Request timeout. The network might be slow, please try again.';
          canRetry = true;
        } else {
          userMessage = `Error fetching circles: ${error.message}`;
        }
      } else {
        userMessage = 'An unexpected error occurred while fetching circles. Please try again later.';
      }
      
      const currentRetryCount = networkError.retryCount;
      setNetworkError({
        type: errorType,
        message: userMessage,
        canRetry,
        retryCount: currentRetryCount + 1
      });
      
      setError(userMessage);
      // Early cards this load showed are not the user's circles: their counts
      // must not read as totals next to the error.
      if (stoppedWithUnconfirmedCards()) setCircleListStopped(true);
      
      // If fetch fails but we have cached circles, keep them and show appropriate messaging
      if (circles.length > 0) {
        debugLog('Keeping cached circles due to network error');
        if (errorType === 'network_mismatch') {
          toast(`⚠️ Showing cached circles. ${userMessage}`, { duration: 4000, icon: '⚠️' });
        } else {
          toast.error('Failed to refresh circles, showing cached data', { duration: 3000 });
        }
      } else {
        // No cached data, show error toast
        if (currentRetryCount < 3) {
          toast.error(userMessage, { duration: 4000 });
        } else {
          toast.error('Multiple failures detected. Please refresh the page.', { duration: 6000 });
        }
      }
    } finally {
      earlyCircleReads?.close();
      setLoading(false);
      setIsBackgroundRefreshing(false);
    }
  }, [userAddress, isBackgroundRefreshing, getAllUserAddresses, queryUserCircleEventsFromTransactions]); // Updated dependencies

  // Network switching function
  const switchNetwork = useCallback((newNetwork: 'testnet' | 'mainnet') => {
    // Not offered while NEXT_PUBLIC_NETWORK_SWITCH_ENABLED is off. Refuse
    // before the confirmation, so nothing is cleared and no reload happens.
    if (!isNetworkSwitchEnabled()) {
      console.warn(`Network switch to ${newNetwork} refused: NEXT_PUBLIC_NETWORK_SWITCH_ENABLED is off.`);
      return;
    }
    const networkName = newNetwork === 'testnet' ? 'Testnet' : 'Mainnet';
    
    // Show confirmation modal for network switch
    setConfirmModalProps({
      title: `Switch to ${networkName}?`,
      message: (
        <div className="space-y-3">
          <p>Switching networks will:</p>
          <ul className="list-disc list-inside space-y-1 text-sm text-gray-600">
            <li>Generate a different wallet address for the same account</li>
            <li>Clear your current session and require re-authentication</li>
            <li>Show circles and balances from the selected network only</li>
          </ul>
          <p className="text-sm text-amber-600 font-medium">
            ⚠️ Your wallet address will be different on {networkName.toLowerCase()}
          </p>
        </div>
      ),
      onConfirm: () => {
        // Update centralized network configuration
        setCurrentNetwork(newNetwork);
        
        // Update local state
        setNetwork(newNetwork);
        setRpcUrl(getCurrentRpcUrl());
        setPackageId(getCurrentPackageId());
        
        // Persist network choice
        if (typeof window !== 'undefined') {
          localStorage.setItem('sui-network', newNetwork);
        }
        
        // Show appropriate banner based on network
        setShowTestnetBanner(newNetwork === 'testnet');
        
        // Atomic cache clearing for network switch
        if (typeof window !== 'undefined') {
          debugLog(`🔄 Performing atomic cache clear for network switch: ${network} → ${newNetwork}`);
          const startTime = Date.now();
          
          // Clear ALL njangi-related cache (more comprehensive)
          const keysToRemove: string[] = [];
          for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (key && (
              key.startsWith('njangi_cache_') ||
              key.includes('zklogin') || 
              key.includes('enoki') ||
              key.includes('circle_') ||
              key.includes('transaction_') ||
              key.includes('wallet_')
            )) {
              keysToRemove.push(key);
            }
          }
          
          // Atomic removal
          keysToRemove.forEach(key => localStorage.removeItem(key));
          
          // Clean up any remaining stale cache
          clearStaleCache();
          
          const clearTime = Date.now() - startTime;
          debugLog(`✅ Atomic cache clear completed: ${keysToRemove.length} items removed in ${clearTime}ms`);
        }
        
        // Reset all user state
        activeCircleReads.current?.close();
        unconfirmedCircleCards.current = false;
        setCircleListStopped(false);
        setCircles([]);
        setCircleScanCoverage(null);
        setBalance('0');
        setAllCoins([]);
        setWalletBalanceStatus('loading');
        setLoading(true);
        
        // Force page reload to re-initialize with new network
        // This ensures clean state and proper Enoki re-initialization
        toast.success(`Switching to ${networkName}...`, { duration: 2000 });
        setTimeout(() => {
          window.location.reload();
        }, 1000);
      },
      confirmText: `Switch to ${networkName}`,
      confirmButtonVariant: 'warning'
    });
    setIsConfirmModalOpen(true);
  }, [userAddress, setConfirmModalProps, setIsConfirmModalOpen]);

  // Enhanced utility function to sort circles chronologically (newest to oldest)
  const getSortedCircles = useCallback((circleList: Circle[]) => {
    const sorted = [...circleList].sort((a, b) => {
      // Priority 1: Use creation timestamp if available (most accurate)
      const createdAtA = a.createdAt || 0;
      const createdAtB = b.createdAt || 0;
      
      if (createdAtA && createdAtB) {
        return createdAtB - createdAtA; // Newest first (descending order)
      }
      
      // Priority 2: If one has creation timestamp and other doesn't, prioritize the one with timestamp
      if (createdAtA && !createdAtB) return -1; // a comes first
      if (!createdAtA && createdAtB) return 1;  // b comes first
      
      // Priority 3: Fallback to nextPayoutTime as proxy for creation order
      const timeA = a.nextPayoutTime || 0;
      const timeB = b.nextPayoutTime || 0;
      
      if (timeA !== timeB) {
        return timeB - timeA; // Newest first (descending order)
      }
      
      // Priority 4: Final fallback to alphabetical by name for consistency
      return a.name.localeCompare(b.name);
    });

    return circleSortOrder === 'oldest' ? sorted.reverse() : sorted;
  }, [circleSortOrder]);
  // Utility function to get paginated circles
  const getPaginatedCircles = useCallback((circleList: Circle[], count: number) => {
    const sortedCircles = getSortedCircles(circleList);
    return sortedCircles.slice(0, count);
  }, [getSortedCircles]);
  // Simplified function to load more circles - just increase display count or fetch if needed
  const loadMoreCircles = useCallback(async () => {
    if (isLoadingMore) return; // Prevent multiple simultaneous loads

    const totalCircles = getSortedCircles(circles).length;

    // If we have more circles in memory, just show more of them
    if (displayedCirclesCount < totalCircles) {
      const newDisplayCount = Math.min(displayedCirclesCount + LOAD_MORE_SIZE, totalCircles);
      setDisplayedCirclesCount(newDisplayCount);
      toast.success(`Showing ${LOAD_MORE_SIZE} more circles`, {
        duration: 2000,
        position: 'bottom-right'
      });
      return;
    }

    // Otherwise, check if we can fetch more from server
    if (!paginationState.hasMoreAdmin && !paginationState.hasMoreMember) {
      toast('No more circles to load', {
        duration: 2000,
        position: 'bottom-right'
      });
      return;
    }

    setIsLoadingMore(true);
    debugLog('📖 Loading more circles from server...');

    try {
      const currentPackageId = getCurrentPackageId();
      // Use official Sui RPC for loading more circles to avoid rate limits
      const client = getSuiClientFromPool(getRpcCandidateUrls(getCurrentNetwork())[0]);

      // Load more circles using cursors
      const moreResults = await queryMoreUserCircles(
        client,
        userAddress!,
        currentPackageId,
        paginationState.adminCursor,
        paginationState.memberCursor,
        LOAD_MORE_SIZE
      );

      if (moreResults.circles.length > 0) {
        debugLog(`📖 Found ${moreResults.circles.length} more circles from server`);

        // Process new circles (simplified - just get the basic info)
        const processedNewCircles: Circle[] = [];

        for (const event of moreResults.circles) {
          try {
            const eventType = event.type;
            let eventData: CircleCreatedEvent | MemberJoinedEvent;

            if (eventType && eventType.includes('CircleCreated')) {
              eventData = event.parsedJson as CircleCreatedEvent;
            } else if (eventType && eventType.includes('MemberJoined')) {
              eventData = event.parsedJson as MemberJoinedEvent;
            } else {
              continue;
            }

            if (eventData.circle_id) {
              // Get circle object
              const circleResponse = await client.getObject({
                id: eventData.circle_id,
                options: {
                  showContent: true,
                  showType: true
                }
              });

              if (circleResponse.data) {
                const processedCircle = await processCircleObject(
                  circleResponse as EnhancedObjectData,
                  userAddress!,
                  eventType.includes('CircleCreated') ? eventData as CircleCreatedEvent : undefined,
                  client,
                  event.timestampMs ? Number(event.timestampMs) : undefined,
                  event.id?.txDigest
                );

                if (processedCircle) {
                  processedNewCircles.push(processedCircle);
                }
              }
            }
          } catch (error) {
            console.error('Error processing new circle:', error);
            // Continue with other circles
          }
        }

        // Update state with new circles
        setCircles(prev => [...prev, ...processedNewCircles]);
        setDisplayedCirclesCount(prev => prev + processedNewCircles.length);

        // Update pagination state
        setPaginationState({
          adminCursor: moreResults.adminCursor,
          memberCursor: moreResults.memberCursor,
          hasMoreAdmin: moreResults.hasMoreAdmin,
          hasMoreMember: moreResults.hasMoreMember,
          totalFetched: paginationState.totalFetched + moreResults.circles.length
        });

        toast.success(`Loaded ${processedNewCircles.length} more circles`, {
          duration: 2000,
          position: 'bottom-right'
        });
      } else {
        toast('No more circles to load', {
          duration: 2000,
          position: 'bottom-right'
        });
      }

    } catch (error) {
      console.error('Error loading more circles:', error);
      toast.error('Failed to load more circles', {
        duration: 3000,
        position: 'bottom-right'
      });
    } finally {
      setIsLoadingMore(false);
    }
  }, [isLoadingMore, circles, displayedCirclesCount, paginationState, userAddress, LOAD_MORE_SIZE, getSortedCircles]);

  // Reset displayed count when circles change (after refresh)
  useEffect(() => {
    setDisplayedCirclesCount(3); // Reset to initial value
  }, [circles.length]);

  // Enhanced useEffect to handle initial load and cache validation
  useEffect(() => {
    if (!userAddress) return;
    
    // Ensure network configuration is properly initialized before fetching
    const currentRpcUrl = getCurrentRpcUrl();
    const currentPackageId = getCurrentPackageId();
    const currentNetwork = getCurrentNetwork();
    
    if (!currentRpcUrl || !currentPackageId) {
      debugLog('⏳ Network configuration not ready, waiting...', { 
        currentNetwork, 
        currentRpcUrl: currentRpcUrl || 'MISSING', 
        currentPackageId: currentPackageId || 'MISSING' 
      });
      return;
    }
    
    debugLog('✅ Network configuration ready, proceeding with circle fetch...', { 
      currentNetwork, 
      currentRpcUrl, 
      currentPackageId 
    });
    
    // Check if we're coming from create-circle page
    const shouldForceRefresh = router.query.refreshCircles === 'true';
    if (shouldForceRefresh) {
      // Clear URL parameter to avoid repeated refreshes
      router.replace('/dashboard', undefined, { shallow: true });
      
      // Force refresh with a small delay to ensure blockchain processing
      debugLog('Detected redirect from create-circle, forcing refresh with delay...');
      setTimeout(() => {
        fetchUserCircles(true);
      }, 2000);
      return;
    }
    
    const cacheKey = getCacheKey(userAddress, 'circles');
    const hasCachedData = circles.length > 0;
    const cacheStale = isCacheStale(cacheKey, CACHE_CONFIG.CIRCLES_TTL);
    
    debugLog('Cache check:', { 
      userAddress: userAddress.slice(0, 6) + '...', 
      hasCachedData, 
      cacheStale,
      circlesLength: circles.length 
    });
    
    // If we have cached data and it's fresh, don't fetch
    if (hasCachedData && !cacheStale) {
      circlesShownFromFreshCache.current = true;
      console.log('Using fresh cached data, skipping fetch');
      const savedCoverage = savedCircleScanCoverage(userAddress);
      if (savedCoverage) setCircleScanCoverage(savedCoverage);
      setLoading(false);
      return;
    }
    
    // Only fetch if we don't have cached data or cache is stale
    debugLog('Cache miss or stale, fetching circles...');
    fetchUserCircles(false);
  }, [userAddress, router, rpcUrl, packageId]); // Added network config dependencies

  // Join requests this browser sent whose circle the list doesn't show: the
  // ones still pending are shown as waiting, and an answered one means a
  // saved list may predate the approval (NJA-4877).
  const sentJoinRequests = useSentJoinRequests(
    userAddress,
    network,
    circles.map((circle) => circle.id),
  );

  // Read the list again, once, when it is the saved one and a request was
  // answered since. A load that ran already answers it, so it is not repeated.
  useEffect(() => {
    if (sentJoinRequests.answered.length === 0 || !circlesShownFromFreshCache.current) return;
    circlesShownFromFreshCache.current = false;
    debugLog('A join request was answered after the saved list; reading the list again');
    setIsBackgroundRefreshing(true);
    void fetchUserCircles(true);
  }, [sentJoinRequests.answered]);

  useEffect(() => {
    if (!router.isReady || !userAddress) {
      return;
    }

    const parsedResult = parseOnrampResultFromQuery(
      router.query as Record<string, string | string[] | undefined>,
    );
    if (!parsedResult.hasOnrampParams || parsedResult.provider !== 'coinbase') {
      return;
    }

    const updateFromOnrampResult = async () => {
      setOnrampResultStatus(parsedResult.status);

      if (parsedResult.status === 'success') {
        toast.success('Coinbase purchase confirmed. Refreshing wallet balances...');
      } else if (parsedResult.status === 'pending') {
        toast('Coinbase purchase is pending. Checking your balances...', {
          icon: '⏳',
        });
      } else if (parsedResult.status === 'cancelled') {
        toast.error('Coinbase purchase was cancelled.');
      } else if (parsedResult.status === 'failed') {
        toast.error('Coinbase purchase failed.');
      }

      const shouldRefreshBalances =
        parsedResult.status === 'success' || parsedResult.status === 'pending';
      const txSuffix = parsedResult.transactionId
        ? ` Transaction: ${parsedResult.transactionId}.`
        : '';

      if (shouldRefreshBalances) {
        setIsOnrampResultRefreshing(true);
        try {
          clearWalletBalanceCache(userAddress);
          await refreshWalletBalances(userAddress, {
            forceRefresh: true,
            network: getCurrentNetwork(),
          });
          const didRefresh = await fetchBalance();
          if (!didRefresh) {
            throw new Error('Failed to load refreshed wallet balances.');
          }

          if (parsedResult.status === 'success') {
            setOnrampResultMessage(
              `Coinbase purchase completed and balances refreshed.${txSuffix}`,
            );
          } else {
            setOnrampResultMessage(
              `Coinbase purchase is pending. Latest balances loaded.${txSuffix}`,
            );
          }
        } catch (error) {
          console.error('Failed to refresh balances after Coinbase callback:', error);
          setOnrampResultMessage(
            `Coinbase update received, but balance refresh failed.${txSuffix}`,
          );
          toast.error('Could not refresh balances automatically. Try manual refresh.');
        } finally {
          setIsOnrampResultRefreshing(false);
        }
      } else if (parsedResult.status === 'cancelled') {
        setOnrampResultMessage('Coinbase purchase was cancelled before completion.');
      } else if (parsedResult.status === 'failed') {
        setOnrampResultMessage('Coinbase purchase failed. Please retry.');
      } else {
        setOnrampResultMessage('Coinbase update received.');
      }

      const nextQuery = stripOnrampQueryParams(
        router.query as Record<string, string | string[] | undefined>,
      );
      router.replace(
        {
          pathname: router.pathname,
          query: nextQuery,
        },
        undefined,
        { shallow: true },
      );
    };

    updateFromOnrampResult();
  }, [router.isReady, router.query, router.pathname, userAddress, fetchBalance]);

  // Add manual refresh function
  const handleManualRefresh = useCallback(() => {
    if (userAddress) {
      // Clear cache and force refresh
      clearUserCache(userAddress);
      fetchUserCircles(true);
      toast.success('Refreshing circles...', { duration: 2000 });
    }
  }, [userAddress, fetchUserCircles]);

  // Cache invalidation when user creates/joins circles
  const invalidateCirclesCache = useCallback(() => {
    if (userAddress) {
      debugLog('🗑️ Invalidating all circle-related caches');
      
      // Clear main circles cache
      const cacheKey = getCacheKey(userAddress, 'circles');
      localStorage.removeItem(cacheKey);
      
      // Clear all circle-related caches comprehensively
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.includes(userAddress)) {
          // Clear any cache that contains this user's address and is circle-related
          if (key.includes('circles') || 
              key.includes('events') || 
              key.includes('wallet') || 
              key.includes('circleObject') || 
              key.includes('walletTransactions') ||
              key.includes('packageIds') ||
              key.includes('memberJoinedEvents') ||
              key.includes('transaction')) {
            keysToRemove.push(key);
          }
        }
      }
      
      // Remove all identified cache keys
      keysToRemove.forEach(key => {
        localStorage.removeItem(key);
        debugLog(`🗑️ Removed cache key: ${key}`);
      });
      
      debugLog(`🗑️ Invalidated ${keysToRemove.length} cache entries`);
    }
  }, [userAddress]);

  // Cache invalidation for a specific circle (more efficient than clearing all)
  const invalidateSpecificCircleCache = useCallback((circleId: string) => {
    if (userAddress) {
      debugLog(`🗑️ Invalidating cache for specific circle: ${circleId}`);
      
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.includes(userAddress) && key.includes(circleId)) {
          keysToRemove.push(key);
        }
      }
      
      // Also clear main circles cache since it contains this circle
      const mainCacheKey = getCacheKey(userAddress, 'circles');
      keysToRemove.push(mainCacheKey);
      
      // Remove all identified cache keys
      keysToRemove.forEach(key => {
        localStorage.removeItem(key);
        debugLog(`🗑️ Removed cache key for deleted circle: ${key}`);
      });
      
      debugLog(`🗑️ Invalidated ${keysToRemove.length} cache entries for circle ${circleId}`);
    }
  }, [userAddress]);

  // Check which circles can be deleted - only for admin circles
  useEffect(() => {
    const checkDeleteableCircles = async () => {
      if (!userAddress || circles.length === 0) return;
      
      try {
        const deleteable = new Set<string>();
        
        // For each circle where user is admin, check if it can be deleted
        for (const circle of circles.filter(c => c.isAdmin)) {
          try {
            // For simplicity, we'll check if it meets the basic criteria:
            // 1. Is admin
            // 2. Has 0 or 1 members (only admin)
            if (circle.currentMembers <= 1) {
              deleteable.add(circle.id);
            }
          } catch (error) {
            console.error(`Error checking if circle ${circle.id} can be deleted:`, error);
          }
        }
        
        setDeleteableCircles(deleteable);
      } catch (error) {
        console.error('Error checking deleteable circles:', error);
      }
    };
    
    checkDeleteableCircles();
  }, [circles, userAddress]);
  
  // Check for wallet availability on component mount
  useEffect(() => {
    const checkWalletAvailability = async () => {
      // If using zkLogin, we don't need to check for wallet availability
      if (isAuthenticated && account) {
        debugLog("Using zkLogin authentication, skipping wallet check");
        return;
      }

      // Check for wallet extensions
      const hasWallet = !!(
        window.suiWallet || 
        window.sui || 
        window.suix || 
        window.ethos || 
        window.suiet || 
        window.martian
      );
      
      if (!hasWallet) {
        debugLog("No wallet extension detected");
        // We're primarily using zkLogin, so no need to show error about wallet extensions
        // Users will be directed to zkLogin flow instead
      }
    };
    
    checkWalletAvailability();
  }, [isAuthenticated, account]);

  // --- Updated deleteCircleWithZkLogin to handle wallet balance errors ---
  const deleteCircleWithZkLogin = async (circleId: string) => {
    // The actual deletion logic, to be called by the modal
    const performDeletion = async () => {
      try {
        debugLog("Deleting circle with zkLogin:", circleId);
        setIsDeleting(circleId); // Keep track of which circle is being deleted

        // Find the circle to get its wallet ID and package ID
        const circle = circles.find(c => c.id === circleId);
        const circlePackageId = circle?.packageId; // Get the package ID this circle was created with

        // The dashboard resolves wallets in bulk from events and the wallet_id
        // dynamic field. Events are served by almost no endpoint, and that
        // field holds a placeholder, so the bulk map is usually empty — and
        // delete_circle cannot run without the real id. Resolve this ONE
        // circle properly here, where the cost is a single lookup rather than
        // one per circle on every dashboard load.
        let walletId = circle?.walletId;
        if (!isResolvedSuiObjectId(walletId) && circlePackageId) {
          const resolved = await resolveCustodyWalletId({
            client: getSuiClientFromPool(getJsonRpcUrl()),
            circleId,
            packageId: circlePackageId,
            userAddress: userAddress ?? undefined,
          });
          walletId = resolved?.walletId;
        }

        if (!isResolvedSuiObjectId(walletId)) {
          toast.error(
            "This circle's wallet could not be loaded, so it cannot be deleted yet. Refresh and try again.",
          );
          setIsDeleting(null);
          return;
        }
        
        debugLog("🔍 DELETE DIAGNOSTICS:");
        debugLog("  Circle to delete:", circle);
        debugLog("  Circle ID:", circleId);
        debugLog("  Wallet ID:", walletId);
        debugLog("  Circle Package ID:", circlePackageId);
        debugLog("  Circle object keys:", circle ? Object.keys(circle) : 'circle not found');
        
        if (!circlePackageId) {
          console.warn("⚠️ WARNING: Circle package ID not found! This circle was loaded before the package ID extraction was implemented.");
          console.warn("   Please refresh the page to reload circles with package IDs.");
          
          // Show a helpful error to the user
          toast.error('Please refresh the page before deleting this circle. The system has been updated to handle package upgrades.');
          setIsDeleting(null);
          return;
        }

        // Use the AuthContext's deleteCircle method with circle-specific package ID
        const result = await authDeleteCircle(circleId, walletId, circlePackageId);
        
        // Check if deletion succeeded
        if (result.success) {
          debugLog("Delete successful with digest:", result.digest);
          
          // Invalidate cache for this specific circle and refresh general cache
          invalidateSpecificCircleCache(circleId);
          
          // Update the UI immediately
          setCircles(prevCircles => prevCircles.filter(c => c.id !== circleId));
          
          // Fetch fresh data from blockchain to ensure consistency
          debugLog("🔄 Fetching fresh circles data after deletion");
          setTimeout(() => {
            fetchUserCircles(true); // Force refresh from blockchain
          }, 1000); // Small delay to allow deletion to propagate
          
          toast.success("Circle has been deleted.");
        } else {
          // Handle wallet balance errors gracefully
          if (result.errorType === 'WALLET_HAS_BALANCE') {
            debugLog("Circle has funds, cannot delete:", result.error);
            
            // Show a user-friendly modal instead of a toast
            setConfirmModalProps({
              title: "Cannot Delete Circle",
              message: "This circle cannot be deleted because it still has funds in its wallet. Please withdraw all funds first, then try deleting the circle again.",
              confirmText: "OK",
              confirmButtonVariant: "warning",
              onConfirm: () => setIsConfirmModalOpen(false)
            });
            setIsConfirmModalOpen(true);
          } else if (result.errorType === 'OBJECT_ALREADY_DELETED') {
            debugLog("Circle already deleted:", result.error);
            
            // Remove the circle from UI since it's already deleted
            setCircles(prevCircles => prevCircles.filter(c => c.id !== circleId));
            
            // Invalidate cache to ensure fresh data on next load
            invalidateCirclesCache();
            
            // Show informational message
            toast.success("Circle has already been deleted. Updated the view.");
          } else {
            // Handle other types of failures
            toast.error(result.error || "Failed to delete circle");
          }
        }
        
        setIsDeleting(""); // Clear deleting status
      } catch (error) {
        console.error("Error deleting circle:", error);
        setIsDeleting(""); // Clear deleting status
        
        // Generic error handling for other cases
        setConfirmModalProps({
          title: "Error Deleting Circle",
          message: error instanceof Error ? error.message : "Failed to delete circle",
          confirmText: "OK",
          confirmButtonVariant: "danger",
          onConfirm: () => setIsConfirmModalOpen(false)
        });
        setIsConfirmModalOpen(true);
      }
    };

    // First check if we know the circle has a wallet with funds before attempting deletion
    try {
      // Get the wallet ID for the circle
      const circle = circles.find(c => c.id === circleId);
      const walletId = circle?.walletId;
      
      if (!walletId) {
        // Proceed with regular deletion confirmation if we don't know the wallet ID
        // Show confirmation dialog
        setIsConfirmModalOpen(true);
        setConfirmModalProps({
          title: "Delete Circle",
          message: "Are you sure you want to delete this circle? This action cannot be undone.",
          confirmText: "Delete",
          confirmButtonVariant: "danger",
          onConfirm: performDeletion
        });
        return;
      }
      
      // If we have a wallet ID, check if this circle was previously determined to be deletable
      if (deleteableCircles.has(circleId)) {
        // Show confirmation dialog
        setIsConfirmModalOpen(true);
        setConfirmModalProps({
          title: "Delete Circle",
          message: "Are you sure you want to delete this circle? This action cannot be undone.",
          confirmText: "Delete",
          confirmButtonVariant: "danger",
          onConfirm: performDeletion
        });
      } else {
        // If it's not in deleteableCircles, it might have funds - proceed with caution
        setIsConfirmModalOpen(true);
        setConfirmModalProps({
          title: "Delete Circle",
          message: "Are you sure you want to delete this circle? This action cannot be undone. Note that you'll need to withdraw any funds before it can be deleted.",
          confirmText: "Delete",
          confirmButtonVariant: "danger",
          onConfirm: performDeletion
        });
      }
    } catch (error) {
      console.error("Error checking circle status:", error);
      // Fallback to standard confirmation
      setIsConfirmModalOpen(true);
      setConfirmModalProps({
        title: "Delete Circle",
        message: "Are you sure you want to delete this circle? This action cannot be undone.",
        confirmText: "Delete",
        confirmButtonVariant: "danger",
        onConfirm: performDeletion
      });
    }
  };
  
  // --- Add function to withdraw funds from circle wallet ---
  const withdrawFunds = async (walletId: string) => {
    if (!walletId) {
      toast.error("Wallet ID is required to withdraw funds");
      return;
    }
    
    try {
      setIsDeleting(walletId); // Keep track of which wallet is being processed
      
      // Call API to withdraw funds and await the result
      const result = await authDeleteCircle(walletId);
      
      if (result.success) {
        toast.success("Funds have been withdrawn to your wallet");

        invalidateCirclesCache();
        if (userAddress) {
          clearWalletBalanceCache(userAddress);
        }
        await fetchBalance();
        fetchUserCircles(true);
      } else {
        toast.error(result.error || "Failed to withdraw funds");
      }
    } catch (error) {
      console.error("Error withdrawing funds:", error);
      
      toast.error(error instanceof Error ? error.message : "Failed to withdraw funds");
    } finally {
      setIsDeleting(""); // Clear processing status
    }
  };
  // --- Updated deleteCircle (non-zkLogin) to use the modal ---
  const deleteCircle = async (circleId: string) => {
    debugLog("deleteCircle function called with circleId:", circleId);

    // The actual deletion logic (for wallet extension), to be called by the modal
    const performWalletDeletion = async () => {
      // Check for wallet availability - expanded to check multiple wallet objects
      const walletDetectionDetails = {
        suiWallet: !!window.suiWallet,
        sui: !!window.sui,
        suix: !!window.suix,
        ethos: !!window.ethos,
        suiet: !!window.suiet,
        martian: !!window.martian
      };
      debugLog("Wallet detection results:", walletDetectionDetails);
      
      // Try to find an available wallet
      let wallet = null;
      if (window.suiWallet) wallet = window.suiWallet;
      else if (window.sui) wallet = window.sui;
      else if (window.suix) wallet = window.suix;
      else if (window.ethos) wallet = window.ethos;
      else if (window.suiet) wallet = window.suiet;
      else if (window.martian) wallet = window.martian;
      
      if (!wallet) {
        debugLog("No compatible SUI wallet found");
        toast.error('No wallet detected. Please install a SUI wallet extension.');
        return;
      }
      
      debugLog("Available wallet methods:", Object.keys(wallet));
      debugLog("Using packageId:", packageId);
      
      setIsDeleting(circleId);
      debugLog("Set isDeleting state to:", circleId);
      
      try {
        // Check for wallet features/capabilities
        const hasSignAndExecuteTransactionBlock = typeof wallet.signAndExecuteTransactionBlock === 'function';
        const hasSignTransactionBlock = typeof wallet.signTransactionBlock === 'function';
        const hasSignAndExecuteTransaction = typeof wallet.signAndExecuteTransaction === 'function';
        const hasConstructTransaction = typeof wallet.constructTransaction === 'function';
        const hasSignAndExecuteTransactionV2 = typeof wallet.signAndExecuteTransaction === 'function';
        
        debugLog("Wallet capabilities:", {
          signAndExecuteTransactionBlock: hasSignAndExecuteTransactionBlock,
          signTransactionBlock: hasSignTransactionBlock,
          signAndExecuteTransaction: hasSignAndExecuteTransaction,
          constructTransaction: hasConstructTransaction,
          signAndExecuteTransactionV2: hasSignAndExecuteTransactionV2
        });
        
        let result: Record<string, unknown> | null = null;
        
        // Try newer wallet API first (preferred)
        if (hasSignAndExecuteTransactionBlock && wallet.signAndExecuteTransactionBlock) {
          debugLog("Using signAndExecuteTransactionBlock API");
          
          // Create a transaction block for the newer API format
          const txb: TransactionBlockPayload = {
            transactionBlock: {
              // Modern format for transaction block
              transactions: [
                {
                  kind: 'MoveCall',
                  target: `${packageId}::njangi_circles::delete_circle`,
                  arguments: [
                    { kind: 'Input', index: 0, type: 'object', value: circleId }
                  ]
                }
              ]
            },
            options: {
              showEffects: true,
              showEvents: true,
            }
          };
          
          debugLog("Transaction block created:", txb);
          result = await wallet.signAndExecuteTransactionBlock(txb);
        }
        // Try alternative format for signAndExecuteTransactionBlock
        else if (hasSignAndExecuteTransactionBlock && wallet.signAndExecuteTransactionBlock) {
          debugLog("Using alternative signAndExecuteTransactionBlock format");
          
          const txb: TransactionBlockPayload = {
            transactionBlock: {
              // Alternative format
              moveCall: {
                packageObjectId: packageId,
                module: 'njangi_circle',
                function: 'delete_circle',
                typeArguments: [],
                arguments: [circleId]
              }
            },
            options: {
              showEffects: true,
              showEvents: true,
            }
          };
          
          debugLog("Transaction block created (alternative format):", txb);
          result = await wallet.signAndExecuteTransactionBlock(txb);
        }
        // Fall back to older wallet API
        else if (hasConstructTransaction && hasSignAndExecuteTransaction && 
                 wallet.constructTransaction && wallet.signAndExecuteTransaction) {
          debugLog("Using legacy transaction flow");
          const transaction = wallet.constructTransaction({
            kind: 'moveCall',
            data: {
              packageObjectId: packageId,
              module: 'njangi_circle',
              function: 'delete_circle',
              typeArguments: [],
              arguments: [circleId],
              gasBudget: 10000000,
            }
          });
          
          debugLog("Transaction constructed:", transaction);
          result = await wallet.signAndExecuteTransaction({
            transaction: transaction,
          });
        }
        else {
          console.error("No compatible wallet API methods found");
          toast.error('Your wallet does not support the required transaction methods.');
          setIsDeleting(null);
          return;
        }

        debugLog("Transaction execution result:", result);
        
        if (result) {
          toast.success('Circle deleted successfully');
          // Update the UI - remove the deleted circle
          setCircles(prevCircles => prevCircles.filter(c => c.id !== circleId));
          setDeleteableCircles(prev => {
            const updated = new Set(prev);
            updated.delete(circleId);
            return updated;
          });
        }
      } catch (error) {
        console.error('Error deleting circle with wallet:', error);
        // Show error toast with appropriate message
        if (error instanceof Error) {
          if (error.message.includes('ECircleHasActiveMembers')) {
            toast.error('Cannot delete: Circle has active members');
          } else if (error.message.includes('ECircleHasContributions')) {
            toast.error('Cannot delete: Circle has received contributions');
          } else {
            toast.error('Error deleting circle: ' + error.message);
          }
        } else {
          toast.error('Error deleting circle');
        }
      } finally {
        setIsDeleting(null);
      }
    };

    // Check if using zkLogin authentication
    if (isAuthenticated && account) {
      debugLog("Using zkLogin authentication for deletion");
      // Call the zkLogin version which will handle the modal opening
      deleteCircleWithZkLogin(circleId);
    } else {
      // If using wallet extension, open the modal directly
      const circleToDelete = circles.find(c => c.id === circleId);
      setConfirmModalProps({
        title: `Delete Circle: ${circleToDelete?.name || 'Unknown'}`,
        message: "Are you absolutely sure you want to delete this circle? This action cannot be undone.",
        onConfirm: performWalletDeletion,
        confirmText: 'Delete Circle',
        confirmButtonVariant: 'danger',
      });
      setIsConfirmModalOpen(true);
    }
  };

  const shortenAddress = (address: string | null | undefined) => {
    if (!address) return '';
    return `${address.slice(0, 6)}...${address.slice(-6)}`;
  };

  const copyToClipboard = async (text: string | null, type: 'address' | 'circleId' = 'address') => {
    if (!text) return;
    
    try {
      if ((await copyTextToClipboard(text)) === 'failed') {
        toast.error(manualCopyMessage('text', text), { duration: 12000 });
        return;
      }
      
      if (type === 'address') {
        setShowToast(true);
        setTimeout(() => setShowToast(false), 2000);
      } else if (type === 'circleId') {
        setCopiedCircleId(text);
        toast.success('Circle ID copied to clipboard!');
        setTimeout(() => setCopiedCircleId(null), 2000);
      }
    } catch (err) {
      console.error(`Failed to copy ${type}:`, err);
      toast.error(`Failed to copy ${type === 'address' ? 'address' : 'circle ID'}`);
    }
  };

  const copyShareLink = async (circleId: string) => {
    const shareLink = `${window.location.origin}/circle/${circleId}/join`;
    // No await before the copy: the click's user-activation must still be live.
    const outcome = await copyTextToClipboard(shareLink);
    if (outcome === 'failed') {
      // Both clipboard paths refused (unfocused document, in-app browser,
      // permission policy). Hand the user the link instead of a dead end.
      toast.error(manualCopyMessage('invite link', shareLink), { duration: 12000 });
      return;
    }
    toast.success('Invite link copied to clipboard!');
  };

  // Format cycle lengths and days for display
  const formatCycleInfo = (cycleLength: number, cycleDay: number) => {
    // Log the input values for debugging
    debugLog('[formatCycleInfo] Received:', { cycleLength, cycleDay });
    
    // Cycle length: 0 = weekly, 1 = monthly, 2 = quarterly, 3 = bi-weekly
    let cyclePeriod = '';
    let dayFormat = '';
    
    // Validate inputs to avoid errors
    const validCycleLength = typeof cycleLength === 'number' ? cycleLength : 0;
    let validCycleDay = typeof cycleDay === 'number' ? cycleDay : 0;
    
    // Prepare weekdays array used in multiple cases
    const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

    // Ensure cycle day is in valid range based on the *actual* cycle length rules
    if ((validCycleLength === 0 || validCycleLength === 3) && validCycleDay > 6) validCycleDay = 0; // Weekly/Bi-Weekly (0-6)
    if ((validCycleLength === 1 || validCycleLength === 2) && (validCycleDay <= 0 || validCycleDay > 28)) validCycleDay = 1; // Monthly/Quarterly (1-28)
    
    switch (validCycleLength) {
      case 0: // Weekly
        cyclePeriod = 'Weekly';
        // For weekly, cycleDay is 0-6
        dayFormat = weekdays[validCycleDay] || weekdays[0]; // Default to Monday if out of range
        break;
      case 3: // Bi-Weekly (NEW)
        cyclePeriod = 'Bi-Weekly';
        // For bi-weekly, cycleDay is 0-6 (like weekly)
        dayFormat = weekdays[validCycleDay] || weekdays[0]; // Default to Monday if out of range
        break;
      case 1: // Monthly
        cyclePeriod = 'Monthly';
        // Ensure we have a valid day (1-28)
        dayFormat = getOrdinalSuffix(validCycleDay);
        break;
      case 2: // Quarterly
        cyclePeriod = 'Quarterly';
        // Ensure we have a valid day (1-28)
        dayFormat = getOrdinalSuffix(validCycleDay);
        break;
      default:
        cyclePeriod = 'Unknown';
        dayFormat = `Day ${validCycleDay === 0 ? 1 : validCycleDay}`;
    }
    
    return `${cyclePeriod} (${dayFormat})`;
  };
  // Helper to format dates with ordinal suffix
  const getOrdinalSuffix = (day: number) => {
    const suffixes = ['th', 'st', 'nd', 'rd'];
    const relevantDigits = (day % 100);
    
    // Special case for 11, 12, 13
    if (relevantDigits >= 11 && relevantDigits <= 13) {
      return `${day}th day`;
    }
    
    // For other numbers, use last digit
    const lastDigit = day % 10;
    const suffix = lastDigit >= 1 && lastDigit <= 3 ? suffixes[lastDigit] : suffixes[0];
    return `${day}${suffix} day`;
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
      'GHS': { symbol: 'GH₵', locale: 'en-GH', code: 'GHS', customFormat: true, position: 'before' } // Added GHS
    };

    const format = currencyFormats[currencyType] || currencyFormats['USD'];
    
    // Format the number with proper decimals using a safe locale
    const formattedNumber = new Intl.NumberFormat('en-US', {
      minimumFractionDigits: 0,
      maximumFractionDigits: amount >= 1000 ? 0 : 2,
    }).format(amount);
    
    // For currencies that need custom formatting or have issues with Intl.NumberFormat
    if (format.customFormat) {
      if (format.position === 'after') {
        return `${formattedNumber} ${format.symbol}`;
      } else {
        return `${format.symbol} ${formattedNumber}`;
      }
    }
    
    // For standard currencies, try Intl.NumberFormat with currency style using en-US locale for consistency
    try {
      return new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: format.code,
        minimumFractionDigits: 0,
        maximumFractionDigits: amount >= 1000 ? 0 : 2,
      }).format(amount);
    } catch (error) {
      // Fallback for unsupported locales
      console.warn(`Currency formatting failed for ${currencyType}, using fallback`);
      return `${format.symbol}${formattedNumber}`;
    }
  };

  // A circle's contribution or deposit on its cards, in its own coin, as the
  // circle page shows it (circle-card-amounts.ts): the coin amount, with the
  // circle's recorded dollar amount only when the two agree. Nothing is
  // converted at today's SUI price, labelled SUI when it is not, or shown as
  // 0 when it was not read. `masked` keeps the desktop card's hide-balances
  // setting; `offerRetry` offers to read the coin terms again.
  const renderCircleAmount = (
    circle: Circle,
    which: 'contribution' | 'deposit',
    options: { masked?: boolean; offerRetry?: boolean } = {},
  ) => {
    if (options.masked && !balanceVisible) return formatBalanceDisplay('', false);
    const view = circleAmountView(
      coinTermsById[circle.id],
      which,
      readStoredCircleAmounts(circle.recordedAmounts),
      formatCurrency,
    );
    if (view.kind === 'loading') return 'Loading…';
    if (view.kind === 'unreadable') {
      return (
        <>
          <span className="text-slate-500">Couldn&apos;t read the coin terms</span>
          {options.offerRetry ? (
            <button
              type="button"
              onClick={() => readCoinTermsFor(circle.id)}
              className="ml-2 font-medium text-slate-700 underline underline-offset-2"
            >
              Try again
            </button>
          ) : null}
        </>
      );
    }
    return view.text;
  };

  const handleJoinCircle = (e: React.FormEvent) => {
    e.preventDefault();
    
    // Simple validation - make sure the input isn't empty
    if (!circleIdInput.trim()) {
      toast.error('Please enter a valid circle ID');
      return;
    }
    
    // Extract just the ID if the user pasted the full URL
    let circleId = circleIdInput.trim();
    
    // If the input contains a URL path, extract just the circle ID
    if (circleId.includes('/circle/')) {
      const match = circleId.match(/\/circle\/([^\/]+)/);
      if (match && match[1]) {
        circleId = match[1];
      }
    }
    
    // Navigate to the join page for this circle
    router.push(`/circle/${circleId}/join`);
    
    // Invalidate cache to ensure fresh data when user returns
    invalidateCirclesCache();
    
    // Reset the input and close the dialog
    setCircleIdInput('');
    setIsJoinDialogOpen(false);
  };

  const shortenId = (id: string) => {
    if (!id) return '';
    return `${id.slice(0, 10)}...${id.slice(-6)}`;
  };

  // Fix toast with the wallet balance warning to use proper entity escaping

  // Check if the testnet banner should be shown
  useEffect(() => {
    // Check session storage to see if banner was already dismissed
    const bannerDismissed = sessionStorage.getItem('testnetBannerDismissed');
    if (bannerDismissed === 'true') {
      setShowTestnetBanner(false);
    }
  }, []);

  // Function to dismiss the testnet banner
  const dismissTestnetBanner = () => {
    setShowTestnetBanner(false);
    // Save the dismissal to session storage
    sessionStorage.setItem('testnetBannerDismissed', 'true');
  };

  // Load recent contacts from localStorage
  useEffect(() => {
    try {
      const stored = localStorage.getItem('recentContacts');
      if (stored) {
        const contacts = JSON.parse(stored) as RecentContact[];
        // Sort by frequency and last used, limit to 10
        const sortedContacts = contacts
          .sort((a, b) => b.frequency - a.frequency || b.lastUsed - a.lastUsed)
          .slice(0, 10);
        setRecentContacts(sortedContacts);
      }
    } catch (error) {
      console.error('Error loading recent contacts:', error);
    }
  }, []);

  // The send flow offers only SUI and the network's USDC, known by exact type
  // (src/lib/wallet-coins.ts). It used to look the token up by name and
  // scale any coin it did not recognise at 9 decimals.
  const sendableCoin = (symbol: string): WalletCoin | undefined =>
    symbol === 'SUI' || symbol === 'USDC' ? findSupportedWalletCoin(allCoins, symbol) : undefined;

  // SUI kept back for the network fee, in MIST.
  const SEND_GAS_RESERVE_MIST = 10_000_000n; // 0.01 SUI

  // Validate SUI address format
  const isValidSuiAddress = (address: string): boolean => {
    if (!address) return false;
    
    // Remove 0x prefix if present
    const cleanAddress = address.startsWith('0x') ? address.slice(2) : address;
    
    // Check if it's a valid hex string of correct length
    const hexRegex = /^[0-9a-fA-F]+$/;
    return hexRegex.test(cleanAddress) && (cleanAddress.length === 64 || cleanAddress.length === 40);
  };

  // Validate transfer form
  const validateTransferForm = (formData: TransferFormData): TransferValidation => {
    const errors: TransferValidation['errors'] = {};
    const warnings: TransferValidation['warnings'] = {};

    // Validate recipient address
    if (!formData.recipientAddress.trim()) {
      errors.recipientAddress = 'Recipient address is required';
    } else if (!isValidSuiAddress(formData.recipientAddress)) {
      errors.recipientAddress = 'Invalid SUI address format';
    } else if (formData.recipientAddress.toLowerCase() === userAddress?.toLowerCase()) {
      errors.recipientAddress = 'Cannot send to your own address';
    }

    // Validate amount, in the coin's base units (exact, no floating point).
    // Only SUI and USDC can be sent from here.
    const selectedCoin = sendableCoin(formData.selectedToken);
    if (!formData.amount.trim()) {
      errors.amount = 'Amount is required';
    } else if (!walletBalanceKnown) {
      errors.balance =
        "We couldn't load your balance, so this amount can't be checked. Refresh your balance and try again.";
    } else if (!selectedCoin || selectedCoin.decimals === null) {
      errors.amount = 'Choose SUI or USDC to send';
    } else {
      const amountBase = parseCoinAmount(formData.amount, selectedCoin.decimals);
      if (amountBase === null) {
        errors.amount = `Enter an amount with at most ${selectedCoin.decimals} decimal places`;
      } else if (amountBase <= BigInt(0)) {
        errors.amount = 'Amount must be a positive number';
      } else {
        // Check balance
        const availableBase = BigInt(selectedCoin.balance);
        if (amountBase > availableBase) {
          errors.balance = `Insufficient balance. Available: ${formatBaseUnits(availableBase, selectedCoin.decimals, 6)} ${selectedCoin.symbol}`;
        } else if (selectedCoin.symbol === 'SUI' && amountBase > availableBase - SEND_GAS_RESERVE_MIST) {
          errors.balance = 'Please leave at least 0.01 SUI for gas fees';
        }

        // High value warning (over $1000 USD equivalent)
        const amount = parseFloat(formData.amount);
        if (selectedCoin.symbol === 'SUI' && suiPrice && amount * suiPrice > 1000) {
          warnings.highValue = `High value transfer: ~$${(amount * suiPrice).toFixed(2)} USD`;
        } else if (selectedCoin.symbol === 'USDC' && amount > 1000) {
          warnings.highValue = `High value transfer: $${amount.toFixed(2)} USD`;
        }
      }
    }

    // Check if address is new (not in recent contacts)
    if (formData.recipientAddress && !recentContacts.some(contact => 
      contact.address.toLowerCase() === formData.recipientAddress.toLowerCase()
    )) {
      warnings.newAddress = 'This is a new address. Please double-check before sending.';
    }

    // Network warning (only show for testnet)
    if (getCurrentNetwork() === 'testnet') {
      warnings.testnet = 'You are on Sui Testnet. These are test tokens with no real value.';
    }

    return {
      isValid: Object.keys(errors).length === 0,
      errors,
      warnings
    };
  };

  // Update validation when form changes
  useEffect(() => {
    const validation = validateTransferForm(transferForm);
    setTransferValidation(validation);
  }, [transferForm, allCoins, walletBalanceKnown, suiPrice, userAddress, recentContacts]);

  // Handle transfer form submission
  const handleTransferSubmit = async () => {
    if (!transferValidation.isValid || !userAddress) return;

    setIsTransferring(true);
    setTransferStep('confirm');

    try {
      // Prepare transaction data: SUI or USDC only, scaled by the coin's own
      // decimals from the exact typed amount.
      const selectedCoin = sendableCoin(transferForm.selectedToken);
      if (!selectedCoin || selectedCoin.decimals === null) {
        throw new Error('Choose SUI or USDC to send');
      }
      const amountInSmallestUnit = parseCoinAmount(transferForm.amount, selectedCoin.decimals);
      if (amountInSmallestUnit === null || amountInSmallestUnit <= BigInt(0)) {
        throw new Error(`Enter an amount with at most ${selectedCoin.decimals} decimal places`);
      }

      // Normalize recipient address
      let recipientAddress = transferForm.recipientAddress.trim();
      if (!recipientAddress.startsWith('0x')) {
        recipientAddress = '0x' + recipientAddress;
      }

      // Use AuthContext sendTokens method instead of direct API call
      const result = await sendTokens({
        recipientAddress,
        amount: amountInSmallestUnit.toString(),
        coinType: selectedCoin.coinType,
        memo: transferForm.memo || undefined,
      });

      if (result.success) {
        setTransferResult({ digest: result.digest });
        setTransferStep('success');

        // Add to recent contacts
        const newContact: RecentContact = {
          address: recipientAddress,
          lastUsed: Date.now(),
          frequency: 1
        };

        const updatedContacts = [...recentContacts];
        const existingIndex = updatedContacts.findIndex(c => 
          c.address.toLowerCase() === recipientAddress.toLowerCase()
        );

        if (existingIndex >= 0) {
          updatedContacts[existingIndex].frequency += 1;
          updatedContacts[existingIndex].lastUsed = Date.now();
        } else {
          updatedContacts.push(newContact);
        }

        setRecentContacts(updatedContacts.slice(0, 10));
        localStorage.setItem('recentContacts', JSON.stringify(updatedContacts.slice(0, 10)));

        if (userAddress) {
          clearWalletBalanceCache(userAddress);
        }
        await fetchBalance();

        toast.success('Transfer completed successfully!');
      } else {
        throw new Error('Transfer failed');
      }
    } catch (error) {
      console.error('Transfer error:', error);
      setTransferResult({ error: error instanceof Error ? error.message : 'Transfer failed' });
      setTransferStep('form');
      toast.error(error instanceof Error ? error.message : 'Transfer failed');
    } finally {
      setIsTransferring(false);
    }
  };

  // Reset transfer dialog
  const resetTransferDialog = () => {
    setTransferForm({
      recipientAddress: '',
      amount: '',
      selectedToken: 'SUI',
      memo: ''
    });
    setTransferStep('form');
    setTransferResult(null);
    setShowAdvancedOptions(false);
    setIsTransferDialogOpen(false);
  };

  // Percentage-based quick amount options
  const getQuickPercentages = () => {
    return [25, 50, 75];
  };

  // Set percentage amount
  const setPercentageAmount = (percentage: number) => {
    const selectedCoin = sendableCoin(transferForm.selectedToken);
    const balanceInUnits = walletCoinAmount(selectedCoin);
    if (selectedCoin && balanceInUnits !== null) {
      let totalBalance = balanceInUnits;
      
      // Clear any previous gas errors
      setGasError(null);
      
      // Reserve gas for SUI transfers
      if (transferForm.selectedToken === 'SUI') {
        const gasReserve = getCurrentNetwork() === 'mainnet' ? 0.015 : 0.01;
        totalBalance = Math.max(0, totalBalance - gasReserve);
        
        // Check if we have enough balance after gas reserve
        if (totalBalance <= 0) {
          setGasError(`Insufficient SUI balance for gas fees. Need at least ${gasReserve} SUI for transaction fees.`);
          return;
        }
      }
      
      // Calculate percentage amount
      const percentageAmount = (totalBalance * percentage) / 100;
      const roundedAmount = Math.floor(percentageAmount * 1000000) / 1000000;
      
      setTransferForm(prev => ({ ...prev, amount: roundedAmount.toString() }));
    }
  };
  // Set max amount with intelligent gas estimation
  const setMaxAmount = () => {
    const selectedCoin = sendableCoin(transferForm.selectedToken);
    const balanceInUnits = walletCoinAmount(selectedCoin);
    if (selectedCoin && balanceInUnits !== null) {
      let maxAmount = balanceInUnits;
      
      // Clear any previous gas errors
      setGasError(null);
      
      // Reserve gas for SUI transfers with network-aware estimation
      if (transferForm.selectedToken === 'SUI') {
        // Current network gas estimation:
        // - Mainnet: Reserve 0.015 SUI (more conservative for higher fees)
        // - Testnet: Reserve 0.01 SUI (as before)
        const gasReserve = getCurrentNetwork() === 'mainnet' ? 0.015 : 0.01;
        maxAmount = Math.max(0, maxAmount - gasReserve);
        
        // Show custom error for insufficient balance
        if (maxAmount <= 0) {
          setGasError(`Insufficient SUI balance for gas fees. Need at least ${gasReserve} SUI for transaction fees.`);
          return;
        } else if (maxAmount < 0.001) {
          // Set a warning instead of error for very low balance
          setGasError(`Very low balance after gas reserve. ${gasReserve} SUI reserved for transaction fees.`);
        }
      }
      
      // Round to reasonable precision to avoid display issues
      const roundedAmount = Math.floor(maxAmount * 1000000) / 1000000;
      setTransferForm(prev => ({ ...prev, amount: roundedAmount.toString() }));
      
      // Show success message for successful max calculation
      if (transferForm.selectedToken === 'SUI' && maxAmount > 0.001) {
        const gasReserve = getCurrentNetwork() === 'mainnet' ? 0.015 : 0.01;
        toast.success(`Max amount set (${gasReserve} SUI reserved for gas)`, {
          duration: 2000
        });
      }
    }
  };

  const adminCircles = circles.filter((circle) => circle.isAdmin);
  const memberCircles = circles.filter((circle) => !circle.isAdmin);
  // A circle whose fresh status read failed shows "Status unknown": the
  // Active/Inactive counts leave it out instead of counting it by its saved
  // value (NJA-4877).
  const circlesWithKnownStatus = circles.filter((circle) => liveLifecycle[circle.id] !== 'unknown');
  const statusUnknownCount = circles.length - circlesWithKnownStatus.length;
  const activeCirclesCount = circlesWithKnownStatus.filter((circle) => circle.isActive).length;
  const inactiveCirclesCount = circlesWithKnownStatus.length - activeCirclesCount;
  // Empty because the load failed, not because the user has no circles. The
  // counts and "create your first circle" copy would be false, so they hide.
  const circlesUnknown = !loading && circles.length === 0 && networkError.type !== null;
  // While the load runs, a count is not a total: "…" before the first circle
  // is found, "found so far" after (circle-list-loading.ts).
  const circleListStatus = circleListLoadStatus(loading, circles.length, circleListStopped);
  const fundedTokens = allCoins.filter((coin) => Number(coin.balance) > 0);
  const networkLabel = network === 'mainnet' ? 'Mainnet' : 'Testnet';
  // Says when the transaction scan stopped at its cap (NJA-4876).
  const circleScanNoticeText = transactionScanNotice(circleScanCoverage);
  const walletValueDisplay = !walletBalanceKnown
    ? '—'
    : balanceVisible
      ? formatCurrency(totalWalletLocalValue, selectedCurrency)
      : formatBalanceDisplay(totalWalletLocalValue, true);
  const walletTokensLine = !walletBalanceKnown
    ? walletStatusText
    : `${fundedTokens.length} funded token${fundedTokens.length === 1 ? '' : 's'} ${
        walletBalanceStatus === 'stale' ? '· may be out of date' : 'tracked'
      }`;
  const walletAssetCount = walletBalanceKnown
    ? `${allCoins.length} asset${allCoins.length === 1 ? '' : 's'}`
    : '—';
  const walletAddressDisplay = showFullAddress ? userAddress : shortenAddress(userAddress);
  const walletPreviewSymbols = (fundedTokens.length > 0 ? fundedTokens : allCoins)
    .slice(0, 3)
    .map((coin) => coin.symbol)
    .join(', ');
  const walletHoldingsSummary = !walletBalanceKnown
    ? walletStatusText
    : allCoins.length > 0
      ? `${allCoins.length} asset${allCoins.length === 1 ? '' : 's'} tracked${walletPreviewSymbols ? ` - ${walletPreviewSymbols}` : ''}`
      : 'Holdings will appear after the wallet is funded.';

  const openTransactionHistory = useCallback(() => {
    setIsTransactionHistoryOpen(true);
    void fetchTransactionHistory();
  }, [fetchTransactionHistory]);

  const getCircleListForView = useCallback((viewKey: CircleViewKey) => {
    if (viewKey === 'admin') {
      return adminCircles;
    }
    if (viewKey === 'member') {
      return memberCircles;
    }
    return circles;
  }, [adminCircles, memberCircles, circles]);

  const scrollToCirclePortfolio = useCallback((viewKey: CircleViewKey = 'all') => {
    const nextTabIndex = viewKey === 'admin' ? 1 : viewKey === 'member' ? 2 : 0;
    setCircleViewIndex(nextTabIndex);
    setCollapsedMobileCircleSections((current) => ({ ...current, [viewKey]: false }));

    window.requestAnimationFrame(() => {
      circlePortfolioSectionRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
    });
  }, []);

  // The circles where it is this member's turn to collect, as the round
  // strip (NjangiRoundAlerts) last read them. Their cards say "Collect"
  // instead of "Contribute" (circle-primary-action.ts).
  const [yourTurnKey, setYourTurnKey] = useState('');
  const handleYourTurnChange = useCallback((circleIds: string[]) => {
    setYourTurnKey(circleIdSetKey(circleIds));
  }, []);
  const primaryActionFor = useCallback(
    (circle: Circle) =>
      circlePrimaryAction(circle, {
        yourTurnToCollect: yourTurnKey !== '' && yourTurnKey.split(',').includes(circle.id),
      }),
    [yourTurnKey],
  );

  const getCirclePrimaryActionLabel = useCallback(
    (circle: Circle) => primaryActionFor(circle).label,
    [primaryActionFor],
  );

  const handleCirclePrimaryAction = useCallback((circle: Circle) => {
    setSelectedMobileCircle(null);
    router.push(primaryActionFor(circle).href);
  }, [router, primaryActionFor]);

  // Pending join requests for the circles this user organizes, read with the
  // manage page's reader (pending-join-requests.ts). A queue that could not be
  // read stays a failed reading and shows no prompt, never "0 requests";
  // circles the user only belongs to are never read. NJA-4877: each circle is
  // read once, not every circle again each time the list grows while it
  // loads; a queue that failed is read again with the next list
  // (useIdKeyedReadings).
  const organizerCircleIds = circles.filter((circle) => circle.isAdmin).map((circle) => circle.id);
  const joinRequestReadings = useIdKeyedReadings<PendingJoinRequestsReading>(
    organizerCircleIds,
    (circleId) => readPendingJoinRequests(circleId),
    { isFailed: (reading) => !reading.ok, resetKey: `${userAddress ?? ''}|${network}` },
  );

  // Each circle's pinned coin and amounts (v11), read once per circle, so the
  // cards show its amounts in its own coin, as the circle page does
  // (circle-card-amounts.ts). A failed read is `unknown` and offers to read
  // again; it is never shown as unpinned or 0.
  const [coinTermsById, setCoinTermsById] = useState<Record<string, CircleCoinTerms>>({});
  const coinTermsRequested = useRef<Set<string>>(new Set());
  const allCircleIdsKey = Array.from(new Set(circles.map((circle) => circle.id)))
    .sort()
    .join(',');

  const readCoinTermsFor = useCallback((circleId: string) => {
    coinTermsRequested.current.add(circleId);
    setCoinTermsById((current) => ({ ...current, [circleId]: { status: 'loading' } }));
    void readCircleCoinTerms(
      getReadingSuiClient(),
      circleId,
      getCurrentNetwork() as CoinTermsNetworkType,
    ).then((terms) => {
      setCoinTermsById((current) => ({ ...current, [circleId]: terms }));
    });
  }, []);

  useEffect(() => {
    const circleIds = allCircleIdsKey ? allCircleIdsKey.split(',') : [];
    for (const circleId of circleIds) {
      if (!coinTermsRequested.current.has(circleId)) readCoinTermsFor(circleId);
    }
  }, [allCircleIdsKey, readCoinTermsFor]);

  // The signed-in member's own security deposit, for the circles they joined
  // but do not organize and that are not active, read from the circle's
  // members table (member-deposit-prompt.ts). The reader answers only for a
  // circle that has never started (not active, current_cycle 0, from the same
  // circle read): one that started, stopped or finished reads 'started' and
  // shows no prompt. The amount and coin are the circle's pinned terms
  // (coinTermsById above), the ones the contribute page charges. Anything
  // that could not be read shows no prompt, never "unpaid" or a zero amount.
  // A reading belongs to one member on one network: the resetKey drops them
  // all, before the next render, when either changes. NJA-4877: each circle
  // is read once, not every circle again each time the list grows; one that
  // could not be read is read again with the next list.
  // The reads share the circle-reading limiter with the current rounds: a few
  // circles at a time, and a read that hit a hidden rate limit is tried again
  // before the circle counts as unreadable (circle-reading-limiter.ts).
  const memberDepositCircleIds = userAddress
    ? circles.filter((circle) => !circle.isAdmin && !circle.isActive).map((circle) => circle.id)
    : [];
  const memberDepositReadings = useIdKeyedReadings<MemberDepositReading>(
    memberDepositCircleIds,
    (circleId) => readMemberDeposit(circleId, userAddress ?? '', circleReadings.run),
    { isFailed: (reading) => reading.status === 'unreadable', resetKey: `${userAddress ?? ''}|${network}` },
  );

  // "Next payout" from chain state (next-payout.ts), never the circle's
  // next_payout_time, which the round model leaves weeks in the past. The
  // rounds are read after the cards paint, all at once (useCurrentRounds),
  // and only for active circles not paused between laps. Both use the
  // lifecycle as read fresh (useLiveCircleLifecycle writes it into the list);
  // a circle whose fresh read failed is "Couldn't read this circle's status".
  const currentRounds = useCurrentRounds(
    circles
      .filter((circle) => circle.isActive && !circle.isPausedAfterCycle && liveLifecycle[circle.id] !== 'unknown')
      .map((circle) => circle.id),
    network,
  );
  const nextPayoutFor = useCallback(
    (circle: Circle) => {
      const statusUnread = liveLifecycle[circle.id] === 'unknown';
      return nextPayoutView({
        isActive: statusUnread ? null : circle.isActive,
        pausedAfterCycle: statusUnread ? null : circle.isPausedAfterCycle ?? null,
        started: circleStartedFromFields({ is_active: circle.isActive, current_cycle: circle.currentCycle }),
        round: currentRounds[circle.id] ?? 'loading',
      });
    },
    [currentRounds, liveLifecycle],
  );

  const getCircleMobileSummary = useCallback((circle: Circle) => {
    if (circle.isActive) {
      return nextPayoutFor(circle).headline;
    }

    // The fresh read failed: the saved record is not shown as if current.
    if (liveLifecycle[circle.id] === 'unknown') {
      return 'Couldn’t check this circle’s status just now.';
    }
    // Not active after it started: only a stop or the organizer's close
    // does that (circle-list-status.ts). Nothing is waiting to fill.
    if (typeof circle.currentCycle === 'number' && circle.currentCycle > 0) {
      return 'This circle has ended. Open details to see your security deposit.';
    }

    // People asked to join: say so, rather than only "waiting for members".
    const joinPrompt = joinRequestPromptFor(circle.id, circle.isAdmin, joinRequestReadings[circle.id]);
    if (joinPrompt) {
      return `${joinRequestPromptText(joinPrompt.count)} them in Manage.`;
    }

    // An approved member whose deposit is confirmed unpaid: name that step
    // and its amount, rather than only "inactive".
    const depositPrompt = memberDepositPromptFor(
      circle.id,
      circle.isAdmin,
      memberDepositReadings[circle.id],
      coinTermsById[circle.id],
    );
    if (depositPrompt) {
      return `${depositPrompt.label}.`;
    }

    if (circle.currentMembers < circle.maxMembers) {
      const membersNeeded = circle.maxMembers - circle.currentMembers;
      return `Waiting for ${membersNeeded} more member${membersNeeded === 1 ? '' : 's'} before the circle fills.`;
    }

    // Start moves current_cycle from 0 to 1.
    if (circle.currentCycle === 0) {
      return circle.isAdmin
        ? 'Not started yet. Open Manage to start it.'
        : 'Not started yet. The organizer starts it when everyone is ready.';
    }

    return 'Circle is inactive right now. Open details to manage or review it.';
  }, [joinRequestReadings, memberDepositReadings, coinTermsById, nextPayoutFor, liveLifecycle]);

  const handleCircleJump = useCallback((circleId: string, viewKey: CircleViewKey) => {
    if (!circleId) {
      return;
    }

    const targetCircleList = getCircleListForView(viewKey);
    const sortedCircles = getSortedCircles(targetCircleList);
    const targetIndex = sortedCircles.findIndex((circle) => circle.id === circleId);

    if (targetIndex === -1) {
      return;
    }

    const requiredVisibleCount = targetIndex + 1;
    if (displayedCirclesCount < requiredVisibleCount) {
      setDisplayedCirclesCount(requiredVisibleCount);
    }

    setCollapsedMobileCircleSections((current) => ({ ...current, [viewKey]: false }));
    setPendingCircleJump({ viewKey, circleId });
    setCircleJumpSelections((current) => ({ ...current, [viewKey]: '' }));
  }, [displayedCirclesCount, getCircleListForView, getSortedCircles]);

  useEffect(() => {
    if (!pendingCircleJump) {
      return;
    }

    const refKey = `${pendingCircleJump.viewKey}:${pendingCircleJump.circleId}`;
    const targetCard = circleCardRefs.current.get(refKey);

    if (!targetCard) {
      return;
    }

    const highlightedKey = refKey;
    window.requestAnimationFrame(() => {
      targetCard.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
      setHighlightedCircleRefKey(highlightedKey);
      setPendingCircleJump(null);

      window.setTimeout(() => {
        setHighlightedCircleRefKey((current) =>
          current === highlightedKey ? null : current
        );
      }, 1800);
    });
  }, [pendingCircleJump, displayedCirclesCount, circleViewIndex]);

  const primarySurfaceClass =
    'rounded-[32px] border border-stone-200 bg-white shadow-[0_24px_70px_-42px_rgba(15,23,42,0.32)]';
  const primaryActionClass =
    'inline-flex items-center justify-center rounded-full bg-slate-950 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-400 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50';
  const secondaryActionClass =
    'inline-flex items-center justify-center rounded-full border border-stone-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition hover:border-stone-400 hover:bg-stone-50 focus:outline-none focus:ring-2 focus:ring-stone-300 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50';
  const subtleIconButtonClass =
    'inline-flex h-9 w-9 items-center justify-center rounded-full border border-stone-200 bg-white text-slate-500 transition hover:border-stone-300 hover:text-slate-900 focus:outline-none focus:ring-2 focus:ring-stone-300 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50';
  const dialogOverlayClass =
    'fixed inset-0 z-50 bg-slate-950/40 backdrop-blur-[2px]';
  const dialogContentClass =
    'fixed left-1/2 top-1/2 z-50 w-[min(calc(100vw-1.5rem),42rem)] max-h-[min(90vh,calc(100dvh-1.5rem))] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-[28px] border border-stone-200 bg-white shadow-[0_32px_90px_-45px_rgba(15,23,42,0.45)] focus:outline-none';
  const onrampDialogContentClass =
    'fixed left-1/2 top-1/2 z-50 flex w-[min(calc(100vw-1rem),40rem)] max-h-[min(92dvh,calc(100dvh-1rem))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[28px] border border-[#ddd5c9] bg-[#fbfaf7] shadow-[0_32px_90px_-45px_rgba(15,23,42,0.45)] focus:outline-none sm:w-[min(calc(100vw-1.5rem),40rem)] sm:max-h-[min(90vh,calc(100dvh-1.5rem))] sm:rounded-[32px]';
  const mobileSheetContentClass =
    'fixed inset-x-0 bottom-0 z-50 max-h-[85dvh] overflow-hidden rounded-t-[32px] border border-stone-200 bg-white shadow-[0_-24px_70px_-42px_rgba(15,23,42,0.4)] focus:outline-none md:hidden';
  const mobileSheetBodyClass =
    'max-h-[calc(85dvh-112px)] overflow-y-auto px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]';
  const transferDialogContentClass =
    'fixed inset-x-3 top-[max(0.75rem,env(safe-area-inset-top))] bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-50 flex flex-col overflow-hidden rounded-[28px] border border-stone-200 bg-white shadow-[0_32px_90px_-45px_rgba(15,23,42,0.45)] focus:outline-none md:left-1/2 md:top-1/2 md:bottom-auto md:w-[min(calc(100vw-1.5rem),42rem)] md:max-h-[min(90vh,calc(100dvh-1.5rem))] md:-translate-x-1/2 md:-translate-y-1/2';
  const dialogHeaderClass =
    'flex items-start justify-between gap-4 border-b border-stone-200 px-5 py-5 sm:px-6';
  const dialogBodyClass =
    'min-h-0 overflow-y-auto overscroll-contain px-5 py-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-6';
  const dialogInputClass =
    'w-full rounded-2xl border border-stone-300 bg-white px-4 py-3 text-sm text-slate-900 shadow-sm outline-none transition focus:border-stone-400 focus:ring-2 focus:ring-stone-200';
  const dialogSelectTokenClass =
    'rounded-[20px] border px-4 py-3 text-left transition focus:outline-none focus:ring-2 focus:ring-stone-300 focus:ring-offset-2';
  const circleGhostActionClass =
    'inline-flex items-center justify-center rounded-full border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:border-stone-400 hover:bg-stone-50 focus:outline-none focus:ring-2 focus:ring-stone-300 focus:ring-offset-2';
  const circlePrimaryActionClass =
    'inline-flex items-center justify-center rounded-full bg-slate-950 px-4 py-2 text-sm font-medium text-white transition hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-400 focus:ring-offset-2';
  const circleDangerActionClass =
    'inline-flex items-center justify-center rounded-full border border-red-200 bg-red-50 px-4 py-2 text-sm font-medium text-red-700 transition hover:bg-red-100 focus:outline-none focus:ring-2 focus:ring-red-300 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50';

  const renderHoldingsList = (variant: 'desktop' | 'sheet' = 'desktop') => {
    if (walletBalanceStatus === 'unavailable') {
      return (
        <div className={variant === 'desktop' ? 'mt-4' : ''}>
          <p className="text-sm text-amber-900">
            We couldn&apos;t load your balances. That&apos;s a network problem, not an empty wallet.
          </p>
          <button
            type="button"
            onClick={handleRefreshBalance}
            disabled={isRefreshingBalance}
            className="mt-3 inline-flex items-center rounded-full border border-stone-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:border-stone-300 disabled:opacity-60"
          >
            Refresh balance
          </button>
        </div>
      );
    }

    if (walletBalanceStatus === 'loading') {
      return (
        <p className={variant === 'desktop' ? 'mt-4 text-sm text-slate-500' : 'text-sm text-slate-500'}>
          Loading balances…
        </p>
      );
    }

    if (allCoins.length === 0) {
      return (
        <p className={variant === 'desktop' ? 'mt-4 text-sm text-slate-500' : 'text-sm text-slate-500'}>
          Token balances will appear here after your wallet is funded.
        </p>
      );
    }

    return (
      <div className={variant === 'desktop' ? 'mt-4 space-y-3' : 'space-y-3'}>
        {allCoins.map((coin, index) => {
          // Null for an unsupported coin: shown by name, never scaled.
          const tokenBalance = walletCoinAmount(coin);
          const convertedValue = coin.supported ? convertedBalances[coin.symbol] || 0 : 0;

          return (
            <div
              key={`${coin.coinType}-${index}`}
              className={`flex items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white ${
                variant === 'desktop' ? 'px-4 py-3' : 'px-4 py-3.5'
              }`}
            >
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-stone-100">
                  <TokenIcon symbol={coin.symbol} />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900">{coin.symbol}</p>
                  {!coin.supported && (
                    <p className="text-xs text-slate-500">Unsupported coin, not used by circles</p>
                  )}
                  {coin.supported && suiPrice && convertedValue > 0 && (
                    <p className="text-xs text-slate-500">
                      {balanceVisible
                        ? formatCurrency(convertedValue, selectedCurrency)
                        : formatBalanceDisplay(convertedValue)}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-3">
                <div className="text-right">
                  <div className="text-sm font-medium text-slate-900">
                    {tokenBalance === null
                      ? '—'
                      : balanceVisible
                        ? tokenBalance.toFixed(coin.symbol === 'USDC' ? 2 : 4)
                        : formatBalanceDisplay(tokenBalance)}
                  </div>
                </div>
                {coin.supported && BUY_CRYPTO_OFFERED && (
                  <button
                    type="button"
                    onClick={() => {
                      if (variant === 'sheet') {
                        setIsMobileWalletHoldingsOpen(false);
                      }
                      openBuyFlow(coin.symbol);
                    }}
                    className="inline-flex items-center rounded-full border border-stone-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition hover:border-stone-400 hover:bg-stone-50"
                    title={`Buy ${coin.symbol}`}
                  >
                    Buy
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  const renderCircleCard = (circle: Circle) => {
    const joinPrompt = joinRequestPromptFor(circle.id, circle.isAdmin, joinRequestReadings[circle.id]);
    const depositPrompt = memberDepositPromptFor(
      circle.id,
      circle.isAdmin,
      memberDepositReadings[circle.id],
      coinTermsById[circle.id],
    );

    return (
    <article
      key={circle.id}
      className="rounded-[28px] border border-stone-200 bg-white p-6 shadow-[0_18px_50px_-38px_rgba(15,23,42,0.32)]"
    >
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-medium ${
                  circle.isAdmin
                    ? 'bg-slate-950 text-white'
                    : 'bg-stone-100 text-slate-700'
                }`}
              >
                {circle.isAdmin ? 'Admin' : 'Member'}
              </span>
              <span
                className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-medium ${
                  LISTED_CIRCLE_STATUS_CLASS[listedCircleStatus(circle, liveLifecycle[circle.id]).tone]
                }`}
              >
                {listedCircleStatus(circle, liveLifecycle[circle.id]).label}
              </span>
            </div>
            <h3 className="mt-4 truncate text-xl font-semibold tracking-tight text-slate-950">
              {circle.name}
            </h3>
            <p className="mt-2 text-sm text-slate-500">
              {circle.currentMembers} of {circle.maxMembers} members
            </p>
            {depositPrompt ? (
              <NextLink
                href={depositPrompt.href}
                className="mt-2 inline-flex items-center text-sm font-medium text-amber-700 underline-offset-2 hover:underline"
              >
                {depositPrompt.label}
              </NextLink>
            ) : null}
            {joinPrompt ? (
              <NextLink
                href={joinPrompt.href}
                className="mt-2 inline-flex items-center text-sm font-medium text-emerald-700 underline-offset-2 hover:underline"
              >
                {joinRequestPromptText(joinPrompt.count)}
              </NextLink>
            ) : null}
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => copyToClipboard(circle.id, 'circleId')}
              className={`inline-flex items-center rounded-full border px-3 py-2 text-xs font-medium transition ${
                copiedCircleId === circle.id
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                  : 'border-stone-300 bg-white text-slate-600 hover:border-stone-400 hover:bg-stone-50'
              }`}
            >
              <Copy className="mr-1.5 h-3.5 w-3.5" />
              {copiedCircleId === circle.id ? 'Copied' : 'Copy ID'}
            </button>
            {circle.isAdmin && (
              <button
                type="button"
                onClick={() => copyShareLink(circle.id)}
                className="inline-flex items-center rounded-full border border-stone-300 bg-white px-3 py-2 text-xs font-medium text-slate-600 transition hover:border-stone-400 hover:bg-stone-50"
              >
                <Link className="mr-1.5 h-3.5 w-3.5" />
                Invite link
              </button>
            )}
          </div>
        </div>

        <div className="rounded-[24px] border border-stone-200 bg-stone-50/80 p-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <p className="text-xs font-medium uppercase tracking-[0.18em] text-slate-500">
                Contribution
              </p>
              <p className="mt-2 text-sm font-medium text-slate-900">
                {renderCircleAmount(circle, 'contribution', { masked: true, offerRetry: true })}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium uppercase tracking-[0.18em] text-slate-500">
                Cycle
              </p>
              <p className="mt-2 text-sm font-medium text-slate-900">
                {formatCycleInfo(circle.cycleLength, circle.cycleDay)}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium uppercase tracking-[0.18em] text-slate-500">
                Security deposit
              </p>
              <p className="mt-2 text-sm font-medium text-slate-900">
                {renderCircleAmount(circle, 'deposit', { masked: true, offerRetry: true })}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium uppercase tracking-[0.18em] text-slate-500">
                Next payout
              </p>
              <p className="mt-2 text-sm font-medium text-slate-900">
                {nextPayoutFor(circle).headline}
              </p>
            </div>
          </div>
        </div>

        <div className="grid gap-2 border-t border-stone-200 pt-5 sm:flex sm:flex-wrap">
          <button
            type="button"
            onClick={() => router.push(`/circle/${circle.id}`)}
            className={`${circleGhostActionClass} w-full sm:w-auto`}
          >
            <Eye className="mr-2 h-4 w-4" />
            Open
          </button>
          {circle.isAdmin && (
            <button
              type="button"
              onClick={() => router.push(`/circle/${circle.id}/manage`)}
              className={`${circleGhostActionClass} w-full sm:w-auto`}
            >
              <Settings className="mr-2 h-4 w-4" />
              Manage
            </button>
          )}
          {primaryActionFor(circle).kind === 'collect' ? (
            <button
              type="button"
              onClick={() => router.push(primaryActionFor(circle).href)}
              className={`${circlePrimaryActionClass} w-full sm:w-auto`}
            >
              <Coins className="mr-2 h-4 w-4" />
              Collect
            </button>
          ) : (
            <button
              type="button"
              onClick={() => router.push(`/circle/${circle.id}/contribute`)}
              className={`${circlePrimaryActionClass} w-full sm:w-auto`}
            >
              <CreditCard className="mr-2 h-4 w-4" />
              Contribute
            </button>
          )}
          {circle.isAdmin && deleteableCircles.has(circle.id) && (
            <button
              type="button"
              onClick={() => {
                debugLog("Delete button clicked for circle:", circle.id);
                try {
                  deleteCircle(circle.id);
                } catch (e) {
                  console.error("Error in delete button click handler:", e);
                  toast.error("Error processing delete request");
                }
              }}
              disabled={isDeleting === circle.id}
              className={`${circleDangerActionClass} w-full sm:w-auto`}
            >
              <Trash2 className="mr-2 h-4 w-4" />
              {isDeleting === circle.id ? 'Deleting' : 'Delete'}
            </button>
          )}
        </div>
      </div>
    </article>
    );
  };

  const renderMobileCircleRow = (circle: Circle, viewKey: CircleViewKey) => {
    const refKey = `${viewKey}:${circle.id}`;
    // The row is a button, so it says when the amount is loading or could
    // not be read; the circle's detail sheet offers to read it again.
    const contributionView = circleAmountView(
      coinTermsById[circle.id],
      'contribution',
      readStoredCircleAmounts(circle.recordedAmounts),
      formatCurrency,
    );
    const contributionLabel =
      contributionView.kind === 'text'
        ? `${contributionView.text} contribution`
        : contributionView.kind === 'loading'
          ? 'Contribution loading…'
          : "Contribution couldn't be read";
    const primaryActionLabel = getCirclePrimaryActionLabel(circle);

    return (
      <article
        key={circle.id}
        ref={(node) => {
          if (node) {
            circleCardRefs.current.set(refKey, node);
          } else {
            circleCardRefs.current.delete(refKey);
          }
        }}
        className={`rounded-[24px] border bg-white p-4 shadow-[0_16px_45px_-36px_rgba(15,23,42,0.3)] transition-all duration-300 ${
          highlightedCircleRefKey === refKey
            ? 'border-slate-400 ring-2 ring-slate-200'
            : 'border-stone-200'
        }`}
      >
        <div className="flex items-start gap-3">
          <button
            type="button"
            onClick={() => setSelectedMobileCircle(circle)}
            className="min-w-0 flex-1 text-left"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-medium ${
                  circle.isAdmin
                    ? 'bg-slate-950 text-white'
                    : 'bg-stone-100 text-slate-700'
                }`}
              >
                {circle.isAdmin ? 'Admin' : 'Member'}
              </span>
              <span
                className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                  LISTED_CIRCLE_STATUS_CLASS[listedCircleStatus(circle, liveLifecycle[circle.id]).tone]
                }`}
              >
                {listedCircleStatus(circle, liveLifecycle[circle.id]).label}
              </span>
            </div>

            <h4 className="mt-3 truncate text-base font-semibold text-slate-950">
              {circle.name}
            </h4>

            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-600">
              <span>{contributionLabel}</span>
              <span>{circle.currentMembers}/{circle.maxMembers} members</span>
            </div>

            <p className="mt-2 text-sm text-slate-500">
              {getCircleMobileSummary(circle)}
            </p>
          </button>

          <button
            type="button"
            onClick={() => handleCirclePrimaryAction(circle)}
            className="shrink-0 rounded-full bg-slate-950 px-3 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
          >
            {primaryActionLabel}
          </button>
        </div>
      </article>
    );
  };

  const renderLoadMoreButton = (
    circleList: Circle[],
    options: { includeServerState?: boolean } = {},
  ) => {
    const totalCount = getSortedCircles(circleList).length;
    const remainingCount = Math.max(0, totalCount - displayedCirclesCount);
    const shouldShow =
      options.includeServerState
        ? displayedCirclesCount < totalCount ||
          paginationState.hasMoreAdmin ||
          paginationState.hasMoreMember
        : displayedCirclesCount < totalCount;

    if (!shouldShow) {
      return null;
    }

    const helperText =
      options.includeServerState &&
      (paginationState.hasMoreAdmin || paginationState.hasMoreMember)
        ? 'More circles are available from the network.'
        : `${remainingCount} more ${remainingCount === 1 ? 'circle' : 'circles'}`;

    return (
      <div className="flex flex-col items-center gap-3 pt-2">
        <button
          type="button"
          onClick={loadMoreCircles}
          disabled={isLoadingMore}
          className={secondaryActionClass}
        >
          {isLoadingMore ? (
            <>
              <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
              {t('dashboard.loadingMore')}
            </>
          ) : (
            t('dashboard.loadMore')
          )}
        </button>
        {!isLoadingMore && <p className="text-sm text-slate-500">{helperText}</p>}
      </div>
    );
  };

  const renderCirclePanel = (
    circleList: Circle[],
    viewKey: CircleViewKey,
    options: { includeServerState?: boolean; emptyMessage: string } = {
      emptyMessage: 'No circles in this view yet.',
    },
  ) => {
    if (circleList.length === 0) {
      return (
        <div className="rounded-[28px] border border-dashed border-stone-300 bg-stone-50/70 px-6 py-10 text-center">
          <p className="text-sm font-medium text-slate-900">{options.emptyMessage}</p>
          <p className="mt-2 text-sm text-slate-500">
            Switch views, create a new circle, or join an existing one.
          </p>
        </div>
      );
    }

    const sortedCircles = getSortedCircles(circleList);
    const visibleCircles = getPaginatedCircles(circleList, displayedCirclesCount);
    const mobilePrimaryCircles: Circle[] = [];

    for (const circle of visibleCircles) {
      if (circle.isActive && mobilePrimaryCircles.length < 4) {
        mobilePrimaryCircles.push(circle);
      }
    }

    for (const circle of visibleCircles) {
      if (
        mobilePrimaryCircles.length >= 4 ||
        mobilePrimaryCircles.some((entry) => entry.id === circle.id)
      ) {
        continue;
      }

      mobilePrimaryCircles.push(circle);
    }

    const mobilePrimaryCircleIds = new Set(mobilePrimaryCircles.map((circle) => circle.id));
    const mobileSecondaryCircles = visibleCircles.filter(
      (circle) => !mobilePrimaryCircleIds.has(circle.id),
    );
    const isMobileSecondaryCollapsed = collapsedMobileCircleSections[viewKey];

    return (
      <div className="space-y-8">
        <div className="rounded-[24px] border border-stone-200 bg-stone-50/80 p-4 md:hidden">
          <div className="grid gap-4">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                Mobile Navigation
              </p>
              <p className="mt-1 text-sm text-slate-600">
                Change the order, or pick a circle by name.
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-[auto,minmax(0,1fr)] sm:items-end">
              <div>
                <label className="text-xs font-medium uppercase tracking-[0.16em] text-slate-500">
                  Card order
                </label>
                <div className="mt-2 inline-flex rounded-full border border-stone-200 bg-white p-1">
                  <button
                    type="button"
                    onClick={() => setCircleSortOrder('newest')}
                    className={`rounded-full px-3 py-2 text-sm font-medium transition ${
                      circleSortOrder === 'newest'
                        ? 'bg-slate-950 text-white'
                        : 'text-slate-500 hover:text-slate-900'
                    }`}
                  >
                    Newest first
                  </button>
                  <button
                    type="button"
                    onClick={() => setCircleSortOrder('oldest')}
                    className={`rounded-full px-3 py-2 text-sm font-medium transition ${
                      circleSortOrder === 'oldest'
                        ? 'bg-slate-950 text-white'
                        : 'text-slate-500 hover:text-slate-900'
                    }`}
                  >
                    Oldest first
                  </button>
                </div>
              </div>

              <div className="min-w-0">
                <label className="text-xs font-medium uppercase tracking-[0.16em] text-slate-500">
                  Jump to circle
                </label>
                <div className="relative mt-2">
                  <select
                    value={circleJumpSelections[viewKey]}
                    onChange={(event) => {
                      const selectedCircleId = event.target.value;
                      setCircleJumpSelections((current) => ({
                        ...current,
                        [viewKey]: selectedCircleId,
                      }));
                      handleCircleJump(selectedCircleId, viewKey);
                    }}
                    className="w-full appearance-none rounded-2xl border border-stone-300 bg-white px-4 py-3 pr-10 text-sm font-medium text-slate-700 outline-none transition focus:border-stone-400 focus:ring-2 focus:ring-stone-200"
                  >
                    <option value="">Choose a circle</option>
                    {sortedCircles.map((circle) => (
                      <option key={circle.id} value={circle.id}>
                        {`${circle.name} • ${listedCircleStatus(circle, liveLifecycle[circle.id]).label}`}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="space-y-4 md:hidden">
          {mobilePrimaryCircles.map((circle) => renderMobileCircleRow(circle, viewKey))}

          {mobileSecondaryCircles.length > 0 && (
            <div className="rounded-[24px] border border-stone-200 bg-stone-50/70 p-4">
              <button
                type="button"
                onClick={() =>
                  setCollapsedMobileCircleSections((current) => ({
                    ...current,
                    [viewKey]: !current[viewKey],
                  }))
                }
                className="flex w-full items-center justify-between gap-3 text-left"
              >
                <div>
                  <p className="text-xs font-medium uppercase tracking-[0.16em] text-slate-500">
                    Inactive / Older Circles
                  </p>
                  <p className="mt-1 text-sm text-slate-600">
                    {mobileSecondaryCircles.length} more circle{mobileSecondaryCircles.length === 1 ? '' : 's'}
                  </p>
                </div>
                {isMobileSecondaryCollapsed ? (
                  <ChevronDown className="h-4 w-4 text-slate-500" />
                ) : (
                  <ChevronUp className="h-4 w-4 text-slate-500" />
                )}
              </button>

              {!isMobileSecondaryCollapsed && (
                <div className="mt-4 space-y-3 border-t border-stone-200 pt-4">
                  {mobileSecondaryCircles.map((circle) => renderMobileCircleRow(circle, viewKey))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="hidden gap-5 md:grid md:grid-cols-2 xl:grid-cols-3">
          {visibleCircles.map((circle) => renderCircleCard(circle))}
        </div>
        {renderLoadMoreButton(circleList, options)}
      </div>
    );
  };

  if (!isAuthenticated || !account) {
    return null;
  }
  const onrampAssetLabel =
    coinbaseAssetIntent === 'SUI' ? 'SUI' : 'USDC on Sui';
  return (
    <div className="min-h-screen bg-[#f6f3ee] text-slate-950 [background-image:radial-gradient(circle_at_top_left,_rgba(255,255,255,0.92),_transparent_30%),radial-gradient(circle_at_top_right,_rgba(226,232,240,0.7),_transparent_26%)]">
      {/* Toast Notification */}
      {showToast && (
        <div className="fixed right-6 top-6 z-50 flex items-center gap-2 rounded-full border border-slate-800 bg-slate-950 px-4 py-2 text-sm font-medium text-white shadow-lg shadow-slate-900/20">
          <svg className="h-4 w-4 text-emerald-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7" />
          </svg>
          <span>Address copied</span>
        </div>
      )}

      {/* Testnet Banner */}
      {showTestnetBanner && (
        <div className="border-b border-amber-200/70 bg-amber-50/90 backdrop-blur-sm">
          <div className="mx-auto flex max-w-7xl items-start justify-between gap-4 px-4 py-3 sm:px-6 lg:px-8">
            <div className="flex min-w-0 items-start gap-3">
              <div className="mt-0.5 flex-shrink-0">
                <svg className="h-5 w-5 text-amber-500" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                  <path fillRule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                </svg>
              </div>
              <div className="min-w-0">
                <p className="text-sm font-medium text-amber-900">
                  You are on Sui Testnet.
                </p>
                <p className="mt-1 text-sm text-amber-800">
                  Funds and transfers here are for testing only and do not settle on mainnet.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {/* The public faucet gates every request on a browser-side
                  proof-of-work challenge (2026-09), so the one-click in-app
                  drip that used to sit here could never deliver; the web
                  faucet, with the address prefilled, is the working path. */}
              <a
                href={`https://faucet.sui.io/?address=${userAddress || ''}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center rounded-full border border-amber-400 bg-amber-500 px-4 py-2 text-sm font-semibold text-white transition hover:bg-amber-600"
              >
                <ExternalLink className="mr-2 h-4 w-4" />
                Open faucet
              </a>
              <button
                onClick={dismissTestnetBanner}
                className="inline-flex h-9 w-9 items-center justify-center rounded-full text-amber-700 transition hover:bg-amber-100 focus:outline-none focus:ring-2 focus:ring-amber-300"
              >
                <span className="sr-only">Dismiss</span>
                <svg className="h-5 w-5" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                  <path fillRule="evenodd" d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z" clipRule="evenodd" />
                </svg>
              </button>
            </div>
          </div>
        </div>
      )}

      <main className="mx-auto max-w-7xl px-4 pt-8 pb-[max(2rem,env(safe-area-inset-bottom))] sm:px-6 lg:px-8">
        <div className="space-y-8">
          {userAddress ? (
            <NjangiRoundAlerts
              circles={circles.map((c) => ({
                id: c.id,
                name: c.name,
                admin: c.admin,
              }))}
              userAddress={userAddress}
              network={network as NetworkType}
              joinRequestPrompts={joinRequestPromptsFor(circles, joinRequestReadings)}
              depositPrompts={memberDepositPromptsFor(circles, memberDepositReadings, coinTermsById)}
              onYourTurnChange={handleYourTurnChange}
              refreshToken={circlesReadCount}
            />
          ) : null}
          {sentJoinRequests.waiting.length > 0 ? (
            <ul className="space-y-2" aria-label="Join requests you sent">
              {sentJoinRequests.waiting.map((request) => (
                <li
                  key={request.circleId}
                  className="rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700"
                >
                  <NextLink href={`/circle/${request.circleId}/join`} className="hover:underline">
                    {sentJoinRequestText(request)}
                  </NextLink>
                </li>
              ))}
            </ul>
          ) : null}
          <div className="grid gap-6 xl:grid-cols-[minmax(0,1.45fr),380px]">
            <section className={primarySurfaceClass}>
              <div className="p-6 sm:p-10">
                <div className="flex flex-col gap-7 sm:gap-10">
                  <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
                    <div className="max-w-2xl">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-slate-500">
                        {t('dashboard.eyebrow')}
                      </p>
                      <h1 className="mt-3 text-3xl font-semibold tracking-tight text-slate-950 sm:mt-4 sm:text-4xl">
                        {t(
                          // "Welcome back" to someone who has never been here
                          // reads as a mistake; greet a first-timer as one.
                          !loading && circles.length === 0 ? 'dashboard.welcomeFirst' : 'dashboard.welcome',
                          { name: account.name ? `, ${account.name}` : '' },
                        )}
                      </h1>
                      <p className="mt-3 max-w-xl text-sm leading-7 text-slate-600 sm:mt-4 sm:text-base">
                        {t('dashboard.blurb')}
                      </p>
                    </div>

                    <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center lg:flex-col lg:items-end">
                      <div className="inline-flex items-center rounded-full border border-stone-200 bg-white px-4 py-2 text-sm font-medium text-slate-600">
                        <span
                          className={`mr-2 h-2.5 w-2.5 rounded-full ${
                            network === 'mainnet' ? 'bg-emerald-500' : 'bg-amber-500'
                          }`}
                        />
                        {networkLabel}
                      </div>
                      {/* Offered only while NEXT_PUBLIC_NETWORK_SWITCH_ENABLED is on. */}
                      {isNetworkSwitchEnabled() && (
                        <div className="inline-flex rounded-full border border-stone-200 bg-stone-100 p-1">
                          <button
                            type="button"
                            onClick={() => switchNetwork('testnet')}
                            className={`rounded-full px-4 py-2 text-sm font-medium transition ${
                              network === 'testnet'
                                ? 'bg-white text-slate-950 shadow-sm'
                                : 'text-slate-500 hover:text-slate-900'
                            }`}
                          >
                            Testnet
                          </button>
                          <button
                            type="button"
                            onClick={() => switchNetwork('mainnet')}
                            className={`rounded-full px-4 py-2 text-sm font-medium transition ${
                              network === 'mainnet'
                                ? 'bg-white text-slate-950 shadow-sm'
                                : 'text-slate-500 hover:text-slate-900'
                            }`}
                          >
                            Mainnet
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* The degraded load paths set networkError; until now nothing showed it,
                      so a failed load looked like "No circles yet" or like a complete list. */}
                  {networkError.type && !error && (
                    <div
                      role="alert"
                      className="flex flex-col gap-3 rounded-[24px] border border-amber-200 bg-amber-50 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <p className="text-sm leading-6 text-amber-900">{networkError.message}</p>
                      {networkError.canRetry && (
                        <button
                          type="button"
                          onClick={handleManualRefresh}
                          disabled={loading || isBackgroundRefreshing}
                          className={secondaryActionClass}
                        >
                          Try again
                        </button>
                      )}
                    </div>
                  )}

                  {!circlesUnknown && (
                    <div className="grid gap-3 md:hidden">
                      <div className="rounded-[24px] border border-stone-200 bg-stone-50/80 p-4">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                              Circle Types
                            </p>
                            <p className="mt-1 text-sm text-slate-600">
                              See the circles you run or belong to.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => scrollToCirclePortfolio('all')}
                            className="text-sm font-medium text-slate-600 transition hover:text-slate-950"
                          >
                            Open list
                          </button>
                        </div>

                        <div className="mt-4 grid grid-cols-3 gap-2">
                          <button
                            type="button"
                            onClick={() => scrollToCirclePortfolio('all')}
                            className="rounded-[20px] border border-stone-200 bg-white px-3 py-3 text-left transition hover:border-stone-300 hover:bg-stone-50"
                          >
                            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">
                              All
                            </p>
                            <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-950">
                              {circleCountText(circles.length, circleListStatus)}
                            </p>
                          </button>
                          <button
                            type="button"
                            onClick={() => scrollToCirclePortfolio('admin')}
                            className="rounded-[20px] border border-stone-200 bg-white px-3 py-3 text-left transition hover:border-stone-300 hover:bg-stone-50"
                          >
                            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">
                              Admin
                            </p>
                            <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-950">
                              {circleCountText(adminCircles.length, circleListStatus)}
                            </p>
                          </button>
                          <button
                            type="button"
                            onClick={() => scrollToCirclePortfolio('member')}
                            className="rounded-[20px] border border-stone-200 bg-white px-3 py-3 text-left transition hover:border-stone-300 hover:bg-stone-50"
                          >
                            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">
                              Member
                            </p>
                            <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-950">
                              {circleCountText(memberCircles.length, circleListStatus)}
                            </p>
                          </button>
                        </div>

                        <div className="mt-3 flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => scrollToCirclePortfolio('all')}
                            className="inline-flex items-center rounded-full border border-stone-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 transition hover:border-stone-300 hover:bg-stone-50"
                          >
                            {circleCountText(activeCirclesCount, circleListStatus)} active
                          </button>
                          <button
                            type="button"
                            onClick={() => scrollToCirclePortfolio('all')}
                            className="inline-flex items-center rounded-full border border-stone-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 transition hover:border-stone-300 hover:bg-stone-50"
                          >
                            {circleCountText(inactiveCirclesCount, circleListStatus)} inactive
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {!circlesUnknown && (
                    <div className="hidden gap-4 md:grid md:grid-cols-3">
                      <button
                        type="button"
                        onClick={() => scrollToCirclePortfolio('all')}
                        className="rounded-[24px] border border-stone-200 bg-stone-50/80 p-5 text-left transition hover:border-stone-300 hover:bg-stone-50"
                      >
                        <p className="text-xs font-medium uppercase tracking-[0.18em] text-slate-500">
                          Total circles
                        </p>
                        <p className="mt-3 text-3xl font-semibold tracking-tight text-slate-950">
                          {circleCountText(circles.length, circleListStatus)}
                        </p>
                        <p className="mt-2 text-sm text-slate-500">
                          {circleSummaryText(
                            circleListStatus,
                            memberCircles.length > 0
                              ? `${memberCircles.length} member role${memberCircles.length === 1 ? '' : 's'}`
                              : 'No member-only roles yet',
                          )}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => scrollToCirclePortfolio('admin')}
                        className="rounded-[24px] border border-stone-200 bg-stone-50/80 p-5 text-left transition hover:border-stone-300 hover:bg-stone-50"
                      >
                        <p className="text-xs font-medium uppercase tracking-[0.18em] text-slate-500">
                          Admin roles
                        </p>
                        <p className="mt-3 text-3xl font-semibold tracking-tight text-slate-950">
                          {circleCountText(adminCircles.length, circleListStatus)}
                        </p>
                        <p className="mt-2 text-sm text-slate-500">
                          {circleSummaryText(
                            circleListStatus,
                            adminCircles.length > 0
                              ? 'You can manage members, links, and payout flow here.'
                              : 'Create a circle to become an admin.',
                          )}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => scrollToCirclePortfolio('all')}
                        className="rounded-[24px] border border-stone-200 bg-stone-50/80 p-5 text-left transition hover:border-stone-300 hover:bg-stone-50"
                      >
                        <p className="text-xs font-medium uppercase tracking-[0.18em] text-slate-500">
                          Active circles
                        </p>
                        <p className="mt-3 text-3xl font-semibold tracking-tight text-slate-950">
                          {circleCountText(activeCirclesCount, circleListStatus)}
                        </p>
                        <p className="mt-2 text-sm text-slate-500">
                          {circleSummaryText(
                            circleListStatus,
                            circles.length === 0
                              ? 'Your circle activity will appear once you join or create one.'
                              : `${inactiveCirclesCount} inactive circle${inactiveCirclesCount === 1 ? '' : 's'}${
                                  statusUnknownCount > 0 ? `, ${statusUnknownCount} with status unknown` : ''
                                }`,
                          )}
                        </p>
                      </button>
                    </div>
                  )}

                  <div className="flex flex-wrap gap-3">
                    <button
                      type="button"
                      onClick={handleManualRefresh}
                      disabled={loading || isBackgroundRefreshing}
                      className={secondaryActionClass}
                    >
                      <RefreshCw className={`mr-2 h-4 w-4 ${(loading || isBackgroundRefreshing) ? 'animate-spin' : ''}`} />
                      {t('dashboard.refreshCircles')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsJoinDialogOpen(true)}
                      className={secondaryActionClass}
                    >
                      <Users className="mr-2 h-4 w-4" />
                      {t('dashboard.joinCircle')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        invalidateCirclesCache();
                        router.push('/create-circle');
                      }}
                      className={primaryActionClass}
                    >
                      <svg
                        className="mr-2 h-4 w-4"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth="2"
                          d="M12 4v16m8-8H4"
                        />
                      </svg>
                      {t('dashboard.newCircle')}
                    </button>
                  </div>

                  {isBackgroundRefreshing && (
                    <div className="inline-flex items-center rounded-full border border-blue-200 bg-blue-50 px-4 py-2 text-sm font-medium text-blue-700">
                      <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
                      Updating your circle data
                    </div>
                  )}

                  <div className="hidden rounded-[24px] border border-stone-200 bg-stone-50/80 p-5 md:block xl:hidden">
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                      <div>
                        <p className="text-xs font-medium uppercase tracking-[0.18em] text-slate-500">
                          Wallet snapshot
                        </p>
                        <p className="mt-3 text-2xl font-semibold tracking-tight text-slate-950">
                          {walletValueDisplay}
                        </p>
                        <p className="mt-2 text-sm text-slate-500">
                          {walletTokensLine}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleRefreshBalance}
                        disabled={isRefreshingBalance}
                        className={secondaryActionClass}
                      >
                        <RefreshCw className={`mr-2 h-4 w-4 ${isRefreshingBalance ? 'animate-spin' : ''}`} />
                        Refresh balance
                      </button>
                    </div>

                    <div className="mt-5 grid gap-3 sm:grid-cols-2">
                      <button
                        type="button"
                        onClick={() => setIsTransferDialogOpen(true)}
                        className={primaryActionClass}
                      >
                        <Send className="mr-2 h-4 w-4" />
                        Send
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsReceiveOpen(true)}
                        className={secondaryActionClass}
                      >
                        <CreditCard className="mr-2 h-4 w-4" />
                        Add funds
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            <aside className={`${primarySurfaceClass} overflow-hidden`}>
              <div className="border-b border-stone-200 px-5 py-5 sm:px-6 sm:py-6">
                <div className="flex items-center gap-4">
                  <div className="relative h-14 w-14 overflow-hidden rounded-full bg-stone-200">
                    {account.picture ? (
                      <Image
                        src={account.picture}
                        alt="Profile"
                        width={56}
                        height={56}
                        className="h-full w-full object-cover"
                        priority={true}
                        onError={() => {
                          console.error('Error loading Google profile picture');
                        }}
                      />
                    ) : (
                      <Image
                        src={`https://api.dicebear.com/7.x/micah/svg?seed=${account.sub}`}
                        alt="Profile"
                        width={56}
                        height={56}
                        className="h-full w-full object-cover"
                        priority={true}
                        unoptimized={true}
                      />
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-slate-500">
                      Wallet Overview
                    </p>
                    <h2 className="mt-1 truncate text-xl font-semibold tracking-tight text-slate-950">
                      {account.name || 'Your account'}
                    </h2>
                    <p className="mt-1 text-sm text-slate-500">{networkLabel} wallet</p>
                  </div>
                </div>
              </div>

              {/* Circle Record entry point — the /record page existed with no
                  way to reach it. Free at every tier; see
                  docs/prd/prd-circle-record.md. */}
              <button
                type="button"
                onClick={() => router.push('/record')}
                className="flex w-full items-center gap-3 border-b border-stone-200 px-5 py-3.5 text-left transition-colors hover:bg-stone-50 sm:px-6"
              >
                <ScrollText className="h-4 w-4 shrink-0 text-slate-500" />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-slate-900">
                    {t('record.dashboard.title')}
                  </span>
                  <span className="block truncate text-xs text-slate-500">
                    {t('record.dashboard.blurb')}
                  </span>
                </span>
              </button>

              <div className="px-5 py-5 sm:px-6 sm:py-6">
                <div className="grid gap-4 md:hidden">
                  <div className="rounded-[24px] border border-stone-200 bg-stone-50/80 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                          Wallet snapshot
                        </p>
                        <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-950">
                          {walletValueDisplay}
                        </p>
                        <p className="mt-2 text-sm text-slate-500">
                          {walletTokensLine}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={toggleBalanceVisibility}
                          className={subtleIconButtonClass}
                          aria-label={balanceVisible ? 'Hide balance' : 'Show balance'}
                        >
                          {balanceVisible ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
                        </button>
                        <button
                          type="button"
                          onClick={handleRefreshBalance}
                          disabled={isRefreshingBalance}
                          className={subtleIconButtonClass}
                          aria-label="Refresh balance"
                        >
                          <RefreshCw className={`h-4 w-4 ${isRefreshingBalance ? 'animate-spin' : ''}`} />
                        </button>
                        <button
                          type="button"
                          onClick={() => copyToClipboard(userAddress)}
                          className={subtleIconButtonClass}
                          aria-label="Copy wallet address"
                        >
                          <Copy className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    <div className="mt-4 rounded-[20px] border border-stone-200 bg-white px-4 py-3">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
                        Wallet address
                      </p>
                      <p className="mt-2 font-mono text-sm text-slate-900">
                        {shortenAddress(userAddress)}
                      </p>
                      <SignInProviderBadge className="mt-2" />
                    </div>

                    <div className="mt-3 flex flex-wrap gap-2">
                      <span className="inline-flex items-center rounded-full border border-stone-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600">
                        {selectedCurrency}
                      </span>
                      <span className="inline-flex items-center rounded-full border border-stone-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600">
                        {networkLabel}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setIsMobileWalletDetailsOpen(true)}
                      className="rounded-[20px] border border-stone-200 bg-white px-4 py-4 text-left transition hover:border-stone-300 hover:bg-stone-50"
                    >
                      <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
                        Wallet details
                      </p>
                      <p className="mt-2 text-sm font-medium text-slate-950">
                        Address and tools
                      </p>
                      <p className="mt-1 text-xs leading-5 text-slate-500">
                        Your address, past activity and ways to add money.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setIsMobileWalletHoldingsOpen(true)}
                      className="rounded-[20px] border border-stone-200 bg-white px-4 py-4 text-left transition hover:border-stone-300 hover:bg-stone-50"
                    >
                      <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
                        Holdings
                      </p>
                      <p className="mt-2 text-sm font-medium text-slate-950">
                        {walletAssetCount}
                      </p>
                      <p className="mt-1 text-xs leading-5 text-slate-500">
                        {walletHoldingsSummary}
                      </p>
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setIsTransferDialogOpen(true)}
                      className={primaryActionClass}
                    >
                      <Send className="mr-2 h-4 w-4" />
                      Send
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsReceiveOpen(true)}
                      className={secondaryActionClass}
                    >
                      <CreditCard className="mr-2 h-4 w-4" />
                      Add funds
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsCashOutOpen(true)}
                    className="mt-2 inline-flex items-center text-xs font-medium text-slate-500 hover:text-slate-700"
                  >
                    <ArrowRightLeft className="mr-1.5 h-3.5 w-3.5" />
                    Cash out to your exchange
                  </button>
                </div>

                <div className="hidden space-y-5 md:block">
                  <div className="rounded-[24px] border border-stone-200 bg-stone-50/80 p-5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs font-medium uppercase tracking-[0.18em] text-slate-500">
                          Wallet address
                        </p>
                        <p className="mt-3 break-all font-mono text-sm text-slate-900">
                          {walletAddressDisplay}
                        </p>
                        <SignInProviderBadge className="mt-3" />
                      </div>
                      <button
                        type="button"
                        onClick={() => copyToClipboard(userAddress)}
                        className={subtleIconButtonClass}
                        aria-label="Copy wallet address"
                      >
                        <Copy className="h-4 w-4" />
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowFullAddress(!showFullAddress)}
                      className="mt-3 text-sm font-medium text-slate-600 transition hover:text-slate-900"
                    >
                      {showFullAddress ? 'Show less' : 'Reveal full address'}
                    </button>
                  </div>

                  <div className="rounded-[24px] border border-stone-200 bg-white p-5">
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <p className="text-xs font-medium uppercase tracking-[0.18em] text-slate-500">
                          Estimated wallet value
                        </p>
                        <p className="mt-3 text-3xl font-semibold tracking-tight text-slate-950">
                          {walletValueDisplay}
                        </p>
                        <p className="mt-2 text-sm text-slate-500">
                          {walletTokensLine}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Tooltip.Provider>
                          <Tooltip.Root>
                            <Tooltip.Trigger asChild>
                              <button
                                type="button"
                                onClick={toggleBalanceVisibility}
                                className={subtleIconButtonClass}
                                aria-label={balanceVisible ? 'Hide balance' : 'Show balance'}
                              >
                                {balanceVisible ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
                              </button>
                            </Tooltip.Trigger>
                            <Tooltip.Portal>
                              <Tooltip.Content className="rounded-lg bg-slate-900 px-2 py-1 text-xs text-white" sideOffset={5}>
                                {balanceVisible ? 'Hide balance' : 'Show balance'}
                                <Tooltip.Arrow className="fill-slate-900" />
                              </Tooltip.Content>
                            </Tooltip.Portal>
                          </Tooltip.Root>
                        </Tooltip.Provider>
                        <Tooltip.Provider>
                          <Tooltip.Root>
                            <Tooltip.Trigger asChild>
                              <button
                                type="button"
                                onClick={handleRefreshBalance}
                                disabled={isRefreshingBalance}
                                className={subtleIconButtonClass}
                                aria-label="Refresh balance"
                              >
                                <RefreshCw className={`h-4 w-4 ${isRefreshingBalance ? 'animate-spin' : ''}`} />
                              </button>
                            </Tooltip.Trigger>
                            <Tooltip.Portal>
                              <Tooltip.Content className="rounded-lg bg-slate-900 px-2 py-1 text-xs text-white" sideOffset={5}>
                                {isRefreshingBalance ? 'Refreshing...' : 'Refresh balance'}
                                <Tooltip.Arrow className="fill-slate-900" />
                              </Tooltip.Content>
                            </Tooltip.Portal>
                          </Tooltip.Root>
                        </Tooltip.Provider>
                        <Tooltip.Provider>
                          <Tooltip.Root>
                            <Tooltip.Trigger asChild>
                              <button
                                type="button"
                                onClick={openTransactionHistory}
                                className={subtleIconButtonClass}
                                aria-label="Open transaction history"
                              >
                                <Clock className="h-4 w-4" />
                              </button>
                            </Tooltip.Trigger>
                            <Tooltip.Portal>
                              <Tooltip.Content className="rounded-lg bg-slate-900 px-2 py-1 text-xs text-white" sideOffset={5}>
                                Transaction history
                                <Tooltip.Arrow className="fill-slate-900" />
                              </Tooltip.Content>
                            </Tooltip.Portal>
                          </Tooltip.Root>
                        </Tooltip.Provider>
                      </div>
                    </div>

                    <div className="mt-5">
                      <label className="text-xs font-medium uppercase tracking-[0.18em] text-slate-500">
                        Display currency
                      </label>
                      <div className="relative mt-2">
                        <select
                          value={selectedCurrency}
                          onChange={(e) => setSelectedCurrency(e.target.value)}
                          className="w-full appearance-none rounded-2xl border border-stone-300 bg-stone-50 px-4 py-3 pr-10 text-sm font-medium text-slate-700 outline-none transition focus:border-stone-400"
                        >
                          <option value="USD">USD ($)</option>
                          <option value="XAF">XAF (FCFA)</option>
                          <option value="NGN">NGN (₦)</option>
                          <option value="EUR">EUR (€)</option>
                          <option value="GBP">GBP (£)</option>
                          <option value="CAD">CAD (C$)</option>
                          <option value="ZAR">ZAR (R)</option>
                          <option value="KES">KES (KSh)</option>
                          <option value="EGP">EGP (E£)</option>
                          <option value="MAD">MAD</option>
                          <option value="GHS">GHS (GH₵)</option>
                        </select>
                        <ChevronDown className="pointer-events-none absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      </div>
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() => setIsTransferDialogOpen(true)}
                      className={primaryActionClass}
                    >
                      <Send className="mr-2 h-4 w-4" />
                      Send
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsReceiveOpen(true)}
                      className={secondaryActionClass}
                    >
                      <CreditCard className="mr-2 h-4 w-4" />
                      Add funds
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsCashOutOpen(true)}
                      className={`sm:col-span-2 ${secondaryActionClass}`}
                    >
                      <ArrowRightLeft className="mr-2 h-4 w-4" />
                      Cash out to your exchange
                    </button>
                    {network === 'testnet' && (
                      <a
                        href={`https://faucet.sui.io/?address=${userAddress || ''}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`sm:col-span-2 ${secondaryActionClass}`}
                      >
                        <ExternalLink className="mr-2 h-4 w-4" />
                        Open faucet
                      </a>
                    )}
                  </div>
                </div>

                {onrampResultStatus !== 'idle' && onrampResultMessage && (
                  <div
                    className={`mt-4 rounded-[24px] border px-4 py-3 text-sm ${
                      onrampResultStatus === 'success'
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                        : onrampResultStatus === 'pending'
                          ? 'border-amber-200 bg-amber-50 text-amber-800'
                          : 'border-red-200 bg-red-50 text-red-800'
                    }`}
                  >
                    <p>{onrampResultMessage}</p>
                    {isOnrampResultRefreshing && (
                      <p className="mt-1 text-xs opacity-80">Updating on-chain balances...</p>
                    )}
                  </div>
                )}

                <div className="mt-4 hidden rounded-[24px] border border-stone-200 bg-stone-50/80 p-5 md:block">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-medium uppercase tracking-[0.18em] text-slate-500">
                        Holdings
                      </p>
                      <p className="mt-1 text-sm text-slate-500">
                        {walletBalanceKnown ? `${walletAssetCount} tracked` : walletStatusText}
                      </p>
                    </div>
                  </div>

                  {renderHoldingsList('desktop')}
                </div>
              </div>
            </aside>
          </div>

          {/* Njangi Circles Section. Sits right under the greeting and wallet:
              a member comes here for their circles, so they are not below the
              swap tool and the notices. */}
          <section
            ref={circlePortfolioSectionRef}
            className={primarySurfaceClass}
          >
            <div className="p-8 sm:p-10">
              <div className="flex flex-col gap-8">
                <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-slate-500">
                      Circle Portfolio
                    </p>
                    <h3 className="mt-3 text-2xl font-semibold tracking-tight text-slate-950 sm:text-3xl">
                      My Njangi circles
                    </h3>
                    <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
                      Every circle you run or belong to, and what each one needs from you.
                    </p>
                  </div>

                  {!circlesUnknown && (
                    <div className="flex flex-wrap gap-3">
                      <div className="inline-flex items-center rounded-full border border-stone-200 bg-stone-50 px-4 py-2 text-sm font-medium text-slate-600">
                        {circleTotalChipText(circles.length, circleListStatus)}
                      </div>
                      <div className="inline-flex items-center rounded-full border border-stone-200 bg-stone-50 px-4 py-2 text-sm font-medium text-slate-600">
                        {circleCountText(adminCircles.length, circleListStatus)} admin
                      </div>
                      <div className="inline-flex items-center rounded-full border border-stone-200 bg-stone-50 px-4 py-2 text-sm font-medium text-slate-600">
                        {circleCountText(activeCirclesCount, circleListStatus)} active
                      </div>
                    </div>
                  )}
                </div>

                {circleListStatus === 'finding' ? (
                  <div className="space-y-6" role="status">
                    <div>
                      <h4 className="text-base font-semibold text-slate-950">{CIRCLE_LIST_FINDING_TITLE}</h4>
                      <p className="mt-1 text-sm text-slate-500">{CIRCLE_LIST_FINDING_BODY}</p>
                    </div>
                    <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
                      {Array.from({ length: 6 }, (_, i) => (
                        <CircleCardSkeleton key={i} />
                      ))}
                    </div>
                    <div className="max-w-xl">
                      <div className="flex items-center justify-between text-sm text-slate-500">
                        <span>{CIRCLE_LIST_FINDING_TITLE}</span>
                        <span>
                          {loadingProgress.total > 0
                            ? Math.round((loadingProgress.current / loadingProgress.total) * 100)
                            : 0}
                          %
                        </span>
                      </div>
                      <div className="mt-3 h-2 rounded-full bg-stone-200">
                        <div
                          className="h-2 rounded-full bg-slate-950 transition-all duration-300"
                          style={{
                            width: `${loadingProgress.total > 0 ? (loadingProgress.current / loadingProgress.total) * 100 : 0}%`,
                          }}
                        ></div>
                      </div>
                    </div>
                  </div>
                ) : error ? (
                  <div className="rounded-[28px] border border-red-200 bg-red-50 px-6 py-10 text-center">
                    <svg
                      className="mx-auto h-12 w-12 text-red-400"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      aria-hidden="true"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
                      />
                    </svg>
                    <h3 className="mt-4 text-base font-semibold text-red-900">{error}</h3>
                    <p className="mt-2 text-sm text-red-700">Please try again in a moment.</p>
                    <div className="mt-6">
                      <button
                        type="button"
                        onClick={() => fetchUserCircles()}
                        className={circleDangerActionClass}
                      >
                        Try again
                      </button>
                    </div>
                  </div>
                ) : circles.length > 0 ? (
                  <>
                  {circleListStatus === 'still-loading' && (
                    <div
                      role="status"
                      className="mb-5 inline-flex items-center rounded-full border border-blue-200 bg-blue-50 px-4 py-2 text-sm font-medium text-blue-700"
                    >
                      <RefreshCw className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                      {CIRCLE_LIST_STILL_LOADING}
                    </div>
                  )}
                  <Tab.Group
                    selectedIndex={circleViewIndex}
                    onChange={(index) => {
                      setCircleViewIndex(index);
                    }}
                  >
                    <Tab.List className="inline-flex w-full flex-col gap-2 rounded-[28px] border border-stone-200 bg-stone-50 p-2 sm:w-auto sm:flex-row">
                      <Tab
                        className={({ selected }) =>
                          `rounded-full px-4 py-2.5 text-sm font-medium transition ${
                            selected
                              ? 'bg-white text-slate-950 shadow-sm'
                              : 'text-slate-500 hover:text-slate-900'
                          }`
                        }
                      >
                        All circles ({circles.length})
                      </Tab>
                      <Tab
                        className={({ selected }) =>
                          `rounded-full px-4 py-2.5 text-sm font-medium transition ${
                            selected
                              ? 'bg-white text-slate-950 shadow-sm'
                              : 'text-slate-500 hover:text-slate-900'
                          }`
                        }
                      >
                        Administering ({adminCircles.length})
                      </Tab>
                      <Tab
                        className={({ selected }) =>
                          `rounded-full px-4 py-2.5 text-sm font-medium transition ${
                            selected
                              ? 'bg-white text-slate-950 shadow-sm'
                              : 'text-slate-500 hover:text-slate-900'
                          }`
                        }
                      >
                        Member only ({memberCircles.length})
                      </Tab>
                    </Tab.List>

                    <Tab.Panels className="mt-8">
                      <Tab.Panel>
                        {renderCirclePanel(circles, 'all', {
                          includeServerState: true,
                          emptyMessage: 'No circles match this view yet.',
                        })}
                      </Tab.Panel>
                      <Tab.Panel>
                        {renderCirclePanel(adminCircles, 'admin', {
                          emptyMessage: 'You are not administering any circles yet.',
                        })}
                      </Tab.Panel>
                      <Tab.Panel>
                        {renderCirclePanel(memberCircles, 'member', {
                          emptyMessage: 'You do not have member-only circles yet.',
                        })}
                      </Tab.Panel>
                    </Tab.Panels>
                  </Tab.Group>
                  </>
                ) : circlesUnknown ? (
                  <div className="rounded-[28px] border border-amber-200 bg-amber-50/70 px-6 py-14 text-center">
                    <h3 className="text-base font-semibold text-amber-950">Your circles couldn&apos;t be loaded</h3>
                    <p className="mx-auto mt-2 max-w-md text-sm text-amber-900">
                      This list is empty because the network didn&apos;t answer, not because you have no circles.
                    </p>
                    <div className="mt-6">
                      <button
                        type="button"
                        onClick={handleManualRefresh}
                        disabled={loading || isBackgroundRefreshing}
                        className={secondaryActionClass}
                      >
                        Try again
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-[28px] border border-dashed border-stone-300 bg-stone-50/80 px-6 py-14 text-center">
                    <svg
                      className="mx-auto h-12 w-12 text-stone-400"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      aria-hidden="true"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0z"
                      />
                    </svg>
                    <h3 className="mt-4 text-base font-semibold text-slate-950">{t('dashboard.emptyTitle')}</h3>
                    <p className="mt-2 text-sm text-slate-500">
                      {t('dashboard.emptyBody')}
                    </p>
                    <OtherSignInHint loading={loading} circleCount={circles.length} readFailed={Boolean(error) || networkError.type !== null} readIncomplete={circleScanNoticeText !== null} />
                    {/* Create first: on a phone the buttons stack, and the
                        primary action should be the one the eye lands on. */}
                    <div className="mt-6 flex flex-wrap justify-center gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          invalidateCirclesCache();
                          router.push('/create-circle');
                        }}
                        className={primaryActionClass}
                      >
                        <svg
                          className="mr-2 h-4 w-4"
                          fill="none"
                          stroke="currentColor"
                          viewBox="0 0 24 24"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth="2"
                            d="M12 4v16m8-8H4"
                          />
                        </svg>
                        {t('dashboard.emptyCreate')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsJoinDialogOpen(true)}
                        className={secondaryActionClass}
                      >
                        <Users className="mr-2 h-4 w-4" />
                        {t('dashboard.emptyJoin')}
                      </button>
                    </div>
                  </div>
                )}
                {circleScanNoticeText && !loading && !circlesUnknown && (
                  <p role="note" className="mt-4 text-sm text-slate-500">
                    {circleScanNoticeText}
                  </p>
                )}
              </div>
            </div>
          </section>

          {circlesMissingReceipts.length > 0 && (
            // Circles made before the contract kept a membership receipt for
            // each member are found only by an event lookup that can fail.
            // The button mints the member's own receipts (claim_membership):
            // one transaction, signed by the member and paid from their own
            // gas (it is not sponsored). Plain words: what it fixes, what
            // pressing it does, what it costs, and what it leaves alone.
            <div className="mb-6 rounded-2xl border border-amber-200 bg-amber-50 px-6 py-5">
              <h3 className="text-base font-semibold text-amber-900">
                {circlesMissingReceipts.length === 1
                  ? 'One of your circles may not always show here'
                  : `${circlesMissingReceipts.length} of your circles may not always show here`}
              </h3>
              <p className="mt-2 max-w-3xl text-sm leading-6 text-amber-800">
                {circlesMissingReceipts.length === 1
                  ? 'It was made before the app kept a membership record for each member, so finding it depends on a network lookup that sometimes fails. Save your record once and it will always show.'
                  : 'They were made before the app kept a membership record for each member, so finding them depends on a network lookup that sometimes fails. Save your records once and they will always show.'}
              </p>
              <p className="mt-2 max-w-3xl text-sm leading-6 text-amber-800">
                Saving signs one transaction from your account and costs a small network
                fee from your wallet. It only adds your own membership record; it does not
                touch any circle&apos;s money.
              </p>
              <button
                type="button"
                disabled={isRestoringCircles}
                onClick={async () => {
                  if (!account) return;
                  setIsRestoringCircles(true);
                  const toastId = 'restore-circles';
                  toast.loading('Saving your membership record...', { id: toastId });
                  try {
                    const { claimed } = await new ZkLoginClient().claimMembership(
                      account,
                      circlesMissingReceipts,
                    );
                    setCirclesMissingReceipts([]);
                    toast.success(
                      claimed === 1
                        ? 'Saved. That circle will show here every time now.'
                        : `Saved. Those ${claimed} circles will show here every time now.`,
                      { id: toastId },
                    );
                    await fetchUserCircles();
                  } catch (err) {
                    toast.error(
                      err instanceof Error ? err.message : 'Could not save your membership record.',
                      { id: toastId },
                    );
                  } finally {
                    setIsRestoringCircles(false);
                  }
                }}
                className={`${secondaryActionClass} mt-4`}
              >
                {isRestoringCircles
                  ? 'Saving...'
                  : circlesMissingReceipts.length === 1
                    ? 'Save my membership record'
                    : 'Save my membership records'}
              </button>
            </div>
          )}

          {/* Hidden when swaps are off so members aren't offered an action the
              API will refuse. The server gate is the enforcement; this is
              ergonomics. */}
          <div className={`${primarySurfaceClass} overflow-hidden ${isSwapsEnabled() ? '' : 'hidden'}`}>
            <div className="border-b border-stone-200 px-8 py-6">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="text-2xl font-semibold tracking-tight text-slate-950">
                    Manual swap
                  </h3>
                  <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
                    Change SUI into USDC, or back, when your circle pays in a coin you are short of.
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="inline-flex items-center rounded-full border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.18em] text-slate-600">
                    {activeSwapNetwork}
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsManualSwapOpen((current) => !current)}
                    className={secondaryActionClass}
                    aria-expanded={isManualSwapOpen}
                    aria-label={isManualSwapOpen ? 'Collapse manual swap' : 'Expand manual swap'}
                  >
                    {isManualSwapOpen ? 'Hide swap' : 'Open swap'}
                    {isManualSwapOpen ? (
                      <ChevronUp className="ml-2 h-4 w-4" />
                    ) : (
                      <ChevronDown className="ml-2 h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>
            </div>
            {!isManualSwapOpen ? (
              <div className="px-8 py-6">
                <div className="rounded-[24px] border border-dashed border-stone-300 bg-stone-50/80 px-5 py-5 text-sm text-slate-600">
                  Most members never need this. Open it only to change SUI into USDC or back.
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-6 px-8 py-8 xl:grid-cols-[minmax(0,1.7fr),minmax(300px,1fr)]">
                <div className="space-y-5">
                  <div className="rounded-[24px] border border-stone-200 bg-white p-5">
                    <p className="text-sm font-semibold text-slate-500">1. Pick what you are spending</p>
                    <div className="mt-3 inline-flex rounded-2xl bg-stone-100 p-1">
                      <button
                        type="button"
                        onClick={() => setSwapDirection('SUI_TO_USDC')}
                        className={`rounded-xl px-4 py-2 text-sm font-semibold transition ${
                          swapDirection === 'SUI_TO_USDC'
                            ? 'bg-white text-slate-950 shadow-sm'
                            : 'text-slate-500'
                        }`}
                      >
                        Spend SUI
                      </button>
                      <button
                        type="button"
                        onClick={() => setSwapDirection('USDC_TO_SUI')}
                        className={`rounded-xl px-4 py-2 text-sm font-semibold transition ${
                          swapDirection === 'USDC_TO_SUI'
                            ? 'bg-white text-slate-950 shadow-sm'
                            : 'text-slate-500'
                        }`}
                      >
                        Spend USDC
                      </button>
                    </div>
                    <p className="mt-3 text-sm text-slate-600">
                      The destination token is chosen automatically, so there is no routing setup.
                    </p>
                  </div>

                  <div className="rounded-[24px] border border-stone-200 bg-white p-5">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <p className="text-sm font-semibold text-slate-500">2. Enter one amount</p>
                        <p className="mt-1 text-xs text-slate-500">
                          Available now: {walletBalanceKnown ? formatManualSwapAmount(sourceBalance, sourceSymbol) : walletStatusText.toLowerCase()}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleRefreshBalance}
                        disabled={isRefreshingBalance}
                        className="inline-flex items-center justify-center rounded-full border border-stone-300 px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <RefreshCw className={`mr-2 h-4 w-4 ${isRefreshingBalance ? 'animate-spin' : ''}`} />
                        Refresh
                      </button>
                    </div>

                    <div className="mt-4 rounded-[20px] border border-stone-200 bg-stone-50/60 px-4 py-3">
                      <label className="block text-sm font-medium text-slate-700">
                        Amount in {sourceSymbol}
                      </label>
                      <input
                        type="number"
                        min="0"
                        step={sourceSymbol === 'SUI' ? '0.0001' : '0.01'}
                        value={swapAmount}
                        onChange={(event) => setSwapAmount(event.target.value)}
                        placeholder={sourceSymbol === 'SUI' ? '0.2500' : '10.00'}
                        className="mt-2 w-full border-0 bg-transparent p-0 text-3xl font-semibold text-slate-950 focus:outline-none focus:ring-0"
                      />
                    </div>

                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => applySwapQuickAmount(0.25)}
                        className="rounded-full border border-stone-300 px-3 py-1.5 text-xs font-semibold text-slate-600 transition hover:bg-stone-50"
                      >
                        25%
                      </button>
                      <button
                        type="button"
                        onClick={() => applySwapQuickAmount(0.5)}
                        className="rounded-full border border-stone-300 px-3 py-1.5 text-xs font-semibold text-slate-600 transition hover:bg-stone-50"
                      >
                        50%
                      </button>
                      <button
                        type="button"
                        onClick={() => applySwapQuickAmount(1)}
                        className="rounded-full border border-stone-300 px-3 py-1.5 text-xs font-semibold text-slate-600 transition hover:bg-stone-50"
                      >
                        Max
                      </button>
                    </div>

                    {sourceSymbol === 'SUI' && (
                      <p className="mt-3 text-xs text-slate-500">
                        Max keeps {MANUAL_SWAP_SUI_GAS_BUFFER.toFixed(2)} SUI available for gas.
                      </p>
                    )}
                  </div>

                  <div className="rounded-[24px] border border-stone-200 bg-white p-5">
                    <p className="text-sm font-semibold text-slate-500">3. Review and swap</p>

                    <div className="mt-4 rounded-[24px] bg-stone-50 p-4">
                      <div className="flex items-center justify-between text-sm text-slate-600">
                        <span>You pay</span>
                        <span className="font-semibold text-slate-950">
                          {hasValidSwapAmount
                            ? formatManualSwapAmount(parsedSwapAmount, sourceSymbol)
                            : `0.00 ${sourceSymbol}`}
                        </span>
                      </div>
                      <div className="mt-3 flex items-center justify-center text-slate-400">
                        <ArrowRightLeft className="h-4 w-4" />
                      </div>
                      <div className="mt-3 flex items-center justify-between text-sm text-slate-600">
                        <span>You receive</span>
                        <span className="font-semibold text-slate-950">
                          {!hasValidSwapAmount
                            ? `Enter an amount`
                            : swapQuote
                              ? `~${formatManualSwapAmount(swapQuote.amountOut, targetSymbol)}`
                              : 'Waiting for quote'}
                        </span>
                      </div>
                      <div className="mt-4 grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                        <div className="rounded-xl border border-stone-200 bg-white px-3 py-2 text-slate-600">
                          Slippage protection: {MANUAL_SWAP_SLIPPAGE.toFixed(1)}%
                        </div>
                        <div className="rounded-xl border border-stone-200 bg-white px-3 py-2 text-slate-600">
                          Price impact: {swapQuote ? formatManualSwapPercent(swapQuote.priceImpact) : '--'}
                        </div>
                      </div>
                    </div>

                    {isSwapQuoteLoading && (
                      <p className="mt-3 text-sm text-slate-500">Updating live quote...</p>
                    )}

                    {swapQuoteError && (
                      <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                        {swapQuoteError}
                      </div>
                    )}

                    {hasValidSwapAmount && !walletBalanceKnown && (
                      <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-4">
                        <p className="text-sm font-semibold text-amber-900">
                          We couldn&apos;t load your balance, so this swap can&apos;t be checked.
                        </p>
                        <p className="mt-1 text-sm text-amber-800">Refresh your balance and try again.</p>
                      </div>
                    )}

                    {hasValidSwapAmount && walletBalanceKnown && !hasEnoughSourceBalance && (
                      <div className="mt-4 rounded-xl border border-blue-200 bg-blue-50 px-4 py-4">
                        <p className="text-sm font-semibold text-blue-900">
                          You need more {sourceSymbol} for this swap.
                        </p>
                        <p className="mt-1 text-sm text-blue-800">
                          {BUY_CRYPTO_OFFERED
                            ? 'Buy the token you want to spend, then come back and keep the same amount.'
                            : `Add ${sourceSymbol} to your wallet from an exchange, then come back and keep the same amount.`}
                        </p>
                        <button
                          type="button"
                          onClick={() => openBuyFlow(sourceSymbol === 'SUI' ? 'sui' : 'usdc')}
                          className="mt-3 inline-flex items-center rounded-full bg-slate-950 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800"
                        >
                          <CreditCard className="mr-2 h-4 w-4" />
                          {BUY_CRYPTO_OFFERED ? `Buy ${sourceSymbol}` : 'Add funds'}
                        </button>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => void handleManualSwap()}
                      disabled={
                        isSwapSubmitting ||
                        !hasValidSwapAmount ||
                        !hasEnoughSourceBalance ||
                        isSwapQuoteLoading ||
                        !!swapQuoteError ||
                        !swapQuote
                      }
                      className="mt-5 inline-flex w-full items-center justify-center rounded-full bg-slate-950 px-4 py-3 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-300"
                    >
                      {isSwapSubmitting
                        ? 'Swapping...'
                        : `Swap ${sourceSymbol} For ${targetSymbol}`}
                    </button>
                  </div>
                </div>

                <div className="space-y-5">
                  <div className="rounded-[24px] border border-stone-200 bg-white p-5">
                    <h4 className="text-base font-semibold text-slate-950">Wallet snapshot</h4>
                    <div className="mt-4 space-y-3">
                      <div className="rounded-xl border border-stone-200 bg-stone-50 px-4 py-3">
                        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">SUI</p>
                        <p className="mt-1 text-xl font-semibold text-slate-950">
                          {walletBalanceKnown ? formatManualSwapAmount(getManualSwapBalance(allCoins, 'SUI'), 'SUI') : '—'}
                        </p>
                      </div>
                      <div className="rounded-xl border border-stone-200 bg-stone-50 px-4 py-3">
                        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">USDC</p>
                        <p className="mt-1 text-xl font-semibold text-slate-950">
                          {walletBalanceKnown ? formatManualSwapAmount(getManualSwapBalance(allCoins, 'USDC'), 'USDC') : '—'}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="rounded-[24px] border border-stone-200 bg-white p-5">
                    <h4 className="text-base font-semibold text-slate-950">How this works</h4>
                    <div className="mt-4 space-y-3 text-sm text-slate-600">
                      <p>1. Choose the token you already hold.</p>
                      <p>2. Enter one amount or use a quick amount button.</p>
                      <p>3. Review the quote and press the swap button once.</p>
                    </div>
                    <div className="mt-4 rounded-xl border border-stone-200 bg-stone-50 px-4 py-3 text-sm text-slate-600">
                      You currently hold {formatManualSwapAmount(targetBalance, targetSymbol)} on the receive side.
                    </div>
                  </div>

                  {lastSwapDigest && (
                    <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5">
                      <p className="text-sm font-semibold text-emerald-900">Latest swap submitted</p>
                      <a
                        href={`https://explorer.sui.io/txblock/${lastSwapDigest}?network=${activeSwapNetwork}`}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-3 inline-flex items-center text-sm font-medium text-emerald-800 hover:text-emerald-900"
                      >
                        View transaction
                        <ExternalLink className="ml-2 h-4 w-4" />
                      </a>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Goal Pools Section (additive — non-rotating Smart Goal pools) */}
          <GoalPoolsSection userAddress={userAddress} network={network} />
        </div>
      </main>

      <Dialog.Root
        open={!!selectedMobileCircle}
        onOpenChange={(open) => {
          if (!open) {
            setSelectedMobileCircle(null);
          }
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className={`${dialogOverlayClass} md:hidden`} />
          <Dialog.Content className={mobileSheetContentClass}>
            {selectedMobileCircle && (
              <>
                <div className="flex justify-center pt-3">
                  <div className="h-1.5 w-12 rounded-full bg-stone-300" />
                </div>

                <div className="flex items-start justify-between gap-4 px-5 pb-4 pt-4">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-medium ${
                          selectedMobileCircle.isAdmin
                            ? 'bg-slate-950 text-white'
                            : 'bg-stone-100 text-slate-700'
                        }`}
                      >
                        {selectedMobileCircle.isAdmin ? 'Admin' : 'Member'}
                      </span>
                      <span
                        className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-medium ${
                          LISTED_CIRCLE_STATUS_CLASS[
                            listedCircleStatus(selectedMobileCircle, liveLifecycle[selectedMobileCircle.id]).tone
                          ]
                        }`}
                      >
                        {listedCircleStatus(selectedMobileCircle, liveLifecycle[selectedMobileCircle.id]).label}
                      </span>
                    </div>

                    <Dialog.Title className="mt-3 text-xl font-semibold tracking-tight text-slate-950">
                      {selectedMobileCircle.name}
                    </Dialog.Title>
                    <Dialog.Description className="mt-2 text-sm text-slate-500">
                      {getCircleMobileSummary(selectedMobileCircle)}
                    </Dialog.Description>
                  </div>

                  <Dialog.Close className={subtleIconButtonClass} aria-label="Close circle details">
                    <X className="h-4 w-4" />
                  </Dialog.Close>
                </div>

                <div className={mobileSheetBodyClass}>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-[20px] border border-stone-200 bg-stone-50/80 p-4">
                      <p className="text-xs font-medium uppercase tracking-[0.16em] text-slate-500">
                        Contribution
                      </p>
                      <p className="mt-2 text-sm font-semibold text-slate-950">
                        {renderCircleAmount(selectedMobileCircle, 'contribution', { offerRetry: true })}
                      </p>
                    </div>

                    <div className="rounded-[20px] border border-stone-200 bg-stone-50/80 p-4">
                      <p className="text-xs font-medium uppercase tracking-[0.16em] text-slate-500">
                        Members
                      </p>
                      <p className="mt-2 text-sm font-semibold text-slate-950">
                        {selectedMobileCircle.currentMembers} / {selectedMobileCircle.maxMembers}
                      </p>
                    </div>

                    <div className="rounded-[20px] border border-stone-200 bg-stone-50/80 p-4">
                      <p className="text-xs font-medium uppercase tracking-[0.16em] text-slate-500">
                        Security deposit
                      </p>
                      <p className="mt-2 text-sm font-semibold text-slate-950">
                        {renderCircleAmount(selectedMobileCircle, 'deposit', { offerRetry: true })}
                      </p>
                    </div>

                    <div className="rounded-[20px] border border-stone-200 bg-stone-50/80 p-4">
                      <p className="text-xs font-medium uppercase tracking-[0.16em] text-slate-500">
                        Cycle
                      </p>
                      <p className="mt-2 text-sm font-semibold text-slate-950">
                        {formatCycleInfo(selectedMobileCircle.cycleLength, selectedMobileCircle.cycleDay)}
                      </p>
                    </div>
                  </div>

                  <div className="mt-3 rounded-[20px] border border-stone-200 bg-white p-4">
                    <p className="text-xs font-medium uppercase tracking-[0.16em] text-slate-500">
                      Next payout
                    </p>
                    <p className="mt-2 text-sm font-semibold text-slate-950">
                      {nextPayoutFor(selectedMobileCircle).headline}
                    </p>
                    {nextPayoutFor(selectedMobileCircle).detail ? (
                      <p className="mt-1 text-sm text-slate-500">{nextPayoutFor(selectedMobileCircle).detail}</p>
                    ) : null}
                  </div>

                  <div className="mt-5 grid gap-3">
                    <button
                      type="button"
                      onClick={() => handleCirclePrimaryAction(selectedMobileCircle)}
                      className={primaryActionClass}
                    >
                      {primaryActionFor(selectedMobileCircle).kind === 'collect' ? (
                        <Coins className="mr-2 h-4 w-4" />
                      ) : selectedMobileCircle.isActive ? (
                        <CreditCard className="mr-2 h-4 w-4" />
                      ) : selectedMobileCircle.isAdmin ? (
                        <Settings className="mr-2 h-4 w-4" />
                      ) : (
                        <Eye className="mr-2 h-4 w-4" />
                      )}
                      {getCirclePrimaryActionLabel(selectedMobileCircle)}
                    </button>

                    {getCirclePrimaryActionLabel(selectedMobileCircle) !== 'Open' && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedMobileCircle(null);
                          router.push(`/circle/${selectedMobileCircle.id}`);
                        }}
                        className={secondaryActionClass}
                      >
                        <Eye className="mr-2 h-4 w-4" />
                        Open circle
                      </button>
                    )}

                    {selectedMobileCircle.isAdmin && getCirclePrimaryActionLabel(selectedMobileCircle) !== 'Manage' && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedMobileCircle(null);
                          router.push(`/circle/${selectedMobileCircle.id}/manage`);
                        }}
                        className={secondaryActionClass}
                      >
                        <Settings className="mr-2 h-4 w-4" />
                        Manage circle
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => copyToClipboard(selectedMobileCircle.id, 'circleId')}
                      className={secondaryActionClass}
                    >
                      <Copy className="mr-2 h-4 w-4" />
                      Copy circle ID
                    </button>

                    {selectedMobileCircle.isAdmin && (
                      <button
                        type="button"
                        onClick={() => copyShareLink(selectedMobileCircle.id)}
                        className={secondaryActionClass}
                      >
                        <Link className="mr-2 h-4 w-4" />
                        Copy invite link
                      </button>
                    )}

                    {selectedMobileCircle.isAdmin && deleteableCircles.has(selectedMobileCircle.id) && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedMobileCircle(null);
                          void deleteCircle(selectedMobileCircle.id);
                        }}
                        className={circleDangerActionClass}
                      >
                        <Trash2 className="mr-2 h-4 w-4" />
                        Delete circle
                      </button>
                    )}
                  </div>
                </div>
              </>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <Dialog.Root open={isMobileWalletDetailsOpen} onOpenChange={setIsMobileWalletDetailsOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className={`${dialogOverlayClass} md:hidden`} />
          <Dialog.Content className={mobileSheetContentClass}>
            <div className="flex justify-center pt-3">
              <div className="h-1.5 w-12 rounded-full bg-stone-300" />
            </div>

            <div className="flex items-start justify-between gap-4 px-5 pb-4 pt-4">
              <div className="min-w-0">
                <Dialog.Title className="text-xl font-semibold tracking-tight text-slate-950">
                  Wallet details
                </Dialog.Title>
                <Dialog.Description className="mt-2 text-sm text-slate-500">
                  Address, display preferences, and wallet tools for your {networkLabel.toLowerCase()} wallet.
                </Dialog.Description>
              </div>

              <Dialog.Close className={subtleIconButtonClass} aria-label="Close wallet details">
                <X className="h-4 w-4" />
              </Dialog.Close>
            </div>

            <div className={mobileSheetBodyClass}>
              <div className="rounded-[20px] border border-stone-200 bg-stone-50/80 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-medium uppercase tracking-[0.16em] text-slate-500">
                      Wallet address
                    </p>
                    <p className="mt-2 break-all font-mono text-sm text-slate-900">
                      {walletAddressDisplay}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyToClipboard(userAddress)}
                    className={subtleIconButtonClass}
                    aria-label="Copy wallet address"
                  >
                    <Copy className="h-4 w-4" />
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setShowFullAddress(!showFullAddress)}
                  className="mt-3 text-sm font-medium text-slate-600 transition hover:text-slate-900"
                >
                  {showFullAddress ? 'Show less' : 'Reveal full address'}
                </button>
              </div>

              <div className="mt-3 rounded-[20px] border border-stone-200 bg-white p-4">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-xs font-medium uppercase tracking-[0.16em] text-slate-500">
                      Estimated wallet value
                    </p>
                    <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-950">
                      {walletValueDisplay}
                    </p>
                    <p className="mt-2 text-sm text-slate-500">
                      {walletTokensLine}
                    </p>
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={toggleBalanceVisibility}
                    className="rounded-full border border-stone-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition hover:border-stone-400 hover:bg-stone-50"
                  >
                    {balanceVisible ? 'Hide' : 'Show'}
                  </button>
                  <button
                    type="button"
                    onClick={handleRefreshBalance}
                    disabled={isRefreshingBalance}
                    className="rounded-full border border-stone-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition hover:border-stone-400 hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isRefreshingBalance ? 'Refreshing' : 'Refresh'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsMobileWalletDetailsOpen(false);
                      openTransactionHistory();
                    }}
                    className="rounded-full border border-stone-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition hover:border-stone-400 hover:bg-stone-50"
                  >
                    History
                  </button>
                </div>

                <div className="mt-4">
                  <label className="text-xs font-medium uppercase tracking-[0.16em] text-slate-500">
                    Display currency
                  </label>
                  <div className="relative mt-2">
                    <select
                      value={selectedCurrency}
                      onChange={(e) => setSelectedCurrency(e.target.value)}
                      className="w-full appearance-none rounded-2xl border border-stone-300 bg-stone-50 px-4 py-3 pr-10 text-sm font-medium text-slate-700 outline-none transition focus:border-stone-400"
                    >
                      <option value="USD">USD ($)</option>
                      <option value="XAF">XAF (FCFA)</option>
                      <option value="NGN">NGN (₦)</option>
                      <option value="EUR">EUR (€)</option>
                      <option value="GBP">GBP (£)</option>
                      <option value="CAD">CAD (C$)</option>
                      <option value="ZAR">ZAR (R)</option>
                      <option value="KES">KES (KSh)</option>
                      <option value="EGP">EGP (E£)</option>
                      <option value="MAD">MAD</option>
                      <option value="GHS">GHS (GH₵)</option>
                    </select>
                    <ChevronDown className="pointer-events-none absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  </div>
                </div>
              </div>

              <div className="mt-3 rounded-[20px] border border-stone-200 bg-stone-50/80 p-4">
                <p className="text-xs font-medium uppercase tracking-[0.16em] text-slate-500">
                  Funding tools
                </p>
                <div className="mt-4 grid gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setIsMobileWalletDetailsOpen(false);
                      openBuyFlow('usdc');
                    }}
                    className={secondaryActionClass}
                  >
                    <CreditCard className="mr-2 h-4 w-4" />
                    {BUY_CRYPTO_OFFERED ? 'Buy crypto' : 'Add funds'}
                  </button>
                  {network === 'testnet' && (
                    <a
                      href={`https://faucet.sui.io/?address=${userAddress || ''}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={secondaryActionClass}
                    >
                      <ExternalLink className="mr-2 h-4 w-4" />
                      Open faucet
                    </a>
                  )}
                </div>
              </div>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <Dialog.Root open={isMobileWalletHoldingsOpen} onOpenChange={setIsMobileWalletHoldingsOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className={`${dialogOverlayClass} md:hidden`} />
          <Dialog.Content className={mobileSheetContentClass}>
            <div className="flex justify-center pt-3">
              <div className="h-1.5 w-12 rounded-full bg-stone-300" />
            </div>

            <div className="flex items-start justify-between gap-4 px-5 pb-4 pt-4">
              <div className="min-w-0">
                <Dialog.Title className="text-xl font-semibold tracking-tight text-slate-950">
                  Holdings
                </Dialog.Title>
                <Dialog.Description className="mt-2 text-sm text-slate-500">
                  {walletHoldingsSummary}
                </Dialog.Description>
              </div>

              <Dialog.Close className={subtleIconButtonClass} aria-label="Close holdings">
                <X className="h-4 w-4" />
              </Dialog.Close>
            </div>

            <div className={mobileSheetBodyClass}>
              <div className="rounded-[20px] border border-stone-200 bg-stone-50/80 p-4">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-xs font-medium uppercase tracking-[0.16em] text-slate-500">
                      Estimated wallet value
                    </p>
                    <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-950">
                      {walletValueDisplay}
                    </p>
                    <p className="mt-2 text-sm text-slate-500">
                      {walletTokensLine}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleRefreshBalance}
                    disabled={isRefreshingBalance}
                    className={subtleIconButtonClass}
                    aria-label="Refresh balance"
                  >
                    <RefreshCw className={`h-4 w-4 ${isRefreshingBalance ? 'animate-spin' : ''}`} />
                  </button>
                </div>
              </div>

              <div className="mt-4">
                {renderHoldingsList('sheet')}
              </div>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      
      {/* Join Circle Dialog */}
      <Dialog.Root open={isJoinDialogOpen} onOpenChange={setIsJoinDialogOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className={dialogOverlayClass} />
          <Dialog.Content className={`${dialogContentClass} max-w-md`}>
            <div className={dialogHeaderClass}>
              <div className="flex min-w-0 items-start gap-4">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-stone-200 bg-stone-50 text-slate-700">
                  <Users className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                    Circle Access
                  </p>
                  <Dialog.Title className="mt-1 text-xl font-semibold text-slate-950">
                    Join a circle
                  </Dialog.Title>
                  <Dialog.Description className="mt-1 text-sm text-slate-500">
                    Paste a circle ID or invite link to move directly into the join flow.
                  </Dialog.Description>
                </div>
              </div>
              <Dialog.Close className={subtleIconButtonClass} aria-label="Close join dialog">
                <X className="h-4 w-4" />
              </Dialog.Close>
            </div>

            <form onSubmit={handleJoinCircle} className={`${dialogBodyClass} space-y-5`}>
              <div className="rounded-[24px] border border-stone-200 bg-stone-50/70 p-4">
                <label htmlFor="circleId" className="block text-sm font-medium text-slate-700">
                  Enter circle ID or invite link
                </label>
                <input
                  type="text"
                  id="circleId"
                  value={circleIdInput}
                  onChange={(e) => setCircleIdInput(e.target.value)}
                  placeholder="0x123... or full invite link"
                  className={`${dialogInputClass} mt-3`}
                />
                <p className="mt-2 text-sm text-slate-500">
                  Share links work too. The dashboard will extract the circle ID automatically.
                </p>
              </div>

              <div className="rounded-[24px] border border-stone-200 bg-white px-4 py-3 text-sm text-slate-600">
                You will be taken to the circle’s join page to review details before completing membership.
              </div>

              <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={() => setIsJoinDialogOpen(false)}
                  className={secondaryActionClass}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className={primaryActionClass}
                >
                  Join Circle
                </button>
              </div>
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Render the Confirmation Modal */}
      {confirmModalProps && (
        <ConfirmationModal
          isOpen={isConfirmModalOpen}
          onClose={() => setIsConfirmModalOpen(false)}
          onConfirm={confirmModalProps.onConfirm}
          title={confirmModalProps.title}
          message={confirmModalProps.message}
          confirmText={confirmModalProps.confirmText}
          confirmButtonVariant={confirmModalProps.confirmButtonVariant}
        />
      )}
      {/* Transfer Dialog */}
      <Dialog.Root open={isTransferDialogOpen} onOpenChange={resetTransferDialog}>
        <Dialog.Portal>
          <Dialog.Overlay className={dialogOverlayClass} />
          <Dialog.Content className={`${transferDialogContentClass} max-w-lg`}>
            <div className={dialogHeaderClass}>
              <div className="flex min-w-0 items-start gap-4">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-stone-200 bg-stone-50 text-slate-700">
                  <Send className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                    Wallet Transfer
                  </p>
                  <Dialog.Title className="mt-1 text-xl font-semibold text-slate-950">
                    Send tokens
                  </Dialog.Title>
                  <Dialog.Description className="mt-1 text-sm text-slate-500">
                    {transferStep === 'form' && 'Enter transfer details'}
                    {transferStep === 'review' && 'Review your transfer'}
                    {transferStep === 'confirm' && 'Confirming transaction...'}
                    {transferStep === 'success' && 'Transfer completed'}
                  </Dialog.Description>
                </div>
              </div>
              <Dialog.Close className={subtleIconButtonClass} aria-label="Close transfer dialog">
                <X className="h-4 w-4" />
              </Dialog.Close>
            </div>

            <div className="shrink-0 border-b border-stone-200 bg-stone-50/70 px-5 py-4 sm:px-6">
              <div className="flex items-center justify-between gap-3">
                {['form', 'review', 'confirm', 'success'].map((step, index, steps) => {
                  const currentStepIndex = steps.indexOf(transferStep);
                  const isActive = transferStep === step;
                  const isComplete =
                    ['review', 'confirm', 'success'].includes(transferStep) &&
                    index < currentStepIndex;

                  return (
                    <div key={step} className="flex min-w-0 flex-1 items-center">
                      <div
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-medium ${
                          isActive
                            ? 'bg-slate-950 text-white'
                            : isComplete
                              ? 'bg-emerald-500 text-white'
                              : 'bg-stone-200 text-slate-500'
                        }`}
                      >
                        {isComplete ? <CheckCircle className="h-4 w-4" /> : index + 1}
                      </div>
                      {index < steps.length - 1 && (
                        <div
                          className={`mx-2 h-0.5 flex-1 ${
                            isComplete ? 'bg-emerald-500' : 'bg-stone-200'
                          }`}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {transferStep === 'form' && (
              <div className={`${dialogBodyClass} flex-1 space-y-6`}>
                <div className="space-y-3">
                  <label className="block text-sm font-medium text-slate-700">
                    Select token
                  </label>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {allCoins.filter((coin) => coin.supported).map((coin) => {
                      const balance = walletCoinAmount(coin) ?? 0;
                      return (
                        <button
                          key={coin.symbol}
                          type="button"
                          onClick={() => {
                            setGasError(null);
                            setTransferForm(prev => ({ ...prev, selectedToken: coin.symbol }));
                          }}
                          className={`${dialogSelectTokenClass} ${
                            transferForm.selectedToken === coin.symbol
                              ? 'border-slate-900 bg-stone-50 text-slate-950'
                              : 'border-stone-200 bg-white text-slate-700 hover:border-stone-300 hover:bg-stone-50'
                          }`}
                        >
                          <div className="flex items-center gap-3">
                            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-stone-100">
                              <TokenIcon symbol={coin.symbol} />
                            </div>
                            <div className="min-w-0 text-left">
                              <div className="text-sm font-medium">{coin.symbol}</div>
                              <div className="text-xs text-slate-500">
                                {balance.toFixed(coin.symbol === 'SUI' ? 4 : 2)}
                              </div>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-3">
                  <label className="block text-sm font-medium text-slate-700">
                    Recipient address
                  </label>
                  <input
                    type="text"
                    value={transferForm.recipientAddress}
                    onChange={(e) => setTransferForm(prev => ({ ...prev, recipientAddress: e.target.value }))}
                    placeholder="0x... or paste full address"
                    className={`${dialogInputClass} ${
                      transferValidation.errors.recipientAddress
                        ? 'border-red-300 focus:border-red-400 focus:ring-red-100'
                        : ''
                    }`}
                  />
                  {transferValidation.errors.recipientAddress && (
                    <p className="flex items-center text-sm text-red-600">
                      <AlertCircle className="mr-1.5 h-4 w-4" />
                      {transferValidation.errors.recipientAddress}
                    </p>
                  )}

                  {recentContacts.length > 0 && (
                    <div className="rounded-[20px] border border-stone-200 bg-stone-50/70 p-4">
                      <p className="text-xs font-medium uppercase tracking-[0.16em] text-slate-500">
                        Recent contacts
                      </p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        {recentContacts.slice(0, 3).map((contact) => (
                          <button
                            key={contact.address}
                            type="button"
                            onClick={() => setTransferForm(prev => ({ ...prev, recipientAddress: contact.address }))}
                            className="rounded-full border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 transition hover:border-stone-400 hover:bg-stone-50"
                          >
                            {contact.name || `${contact.address.slice(0, 6)}...${contact.address.slice(-4)}`}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div className="space-y-3">
                  <label className="block text-sm font-medium text-slate-700">
                    Amount
                  </label>
                  <div className="relative rounded-[24px] border border-stone-200 bg-stone-50/70 px-4 py-3">
                    <input
                      type="number"
                      step="any"
                      value={transferForm.amount}
                      onChange={(e) => {
                        setGasError(null);
                        setTransferForm(prev => ({ ...prev, amount: e.target.value }));
                      }}
                      placeholder="0.00"
                      className={`w-full border-0 bg-transparent p-0 pr-16 text-3xl font-semibold text-slate-950 focus:outline-none focus:ring-0 ${
                        transferValidation.errors.amount || transferValidation.errors.balance ? 'text-red-600' : ''
                      }`}
                    />
                    <div className="pointer-events-none absolute inset-y-0 right-4 flex items-center text-sm font-medium text-slate-500">
                      {transferForm.selectedToken}
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {getQuickPercentages().map((percentage) => (
                      <button
                        key={percentage}
                        type="button"
                        onClick={() => setPercentageAmount(percentage)}
                        className="rounded-full border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 transition hover:border-stone-400 hover:bg-stone-50"
                      >
                        {percentage}%
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={setMaxAmount}
                      className="rounded-full border border-stone-300 bg-stone-100 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-stone-400 hover:bg-stone-200"
                    >
                      Max
                    </button>
                  </div>

                  {transferForm.selectedToken === 'SUI' && !gasError && (
                    <p className="text-xs text-slate-500">
                      Percentages are calculated after reserving {getCurrentNetwork() === 'mainnet' ? '0.015' : '0.01'} SUI for gas.
                    </p>
                  )}

                  {gasError && (
                    <div className="flex items-start gap-3 rounded-[20px] border border-red-200 bg-red-50 px-4 py-4">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-red-100">
                        <AlertCircle className="h-4 w-4 text-red-600" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-red-800">Insufficient balance</p>
                        <p className="mt-1 text-sm text-red-700">{gasError}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setGasError(null)}
                        className="text-red-400 transition hover:text-red-600"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  )}

                  {transferForm.amount && !isNaN(parseFloat(transferForm.amount)) && (
                    <p className="text-sm text-slate-500">
                      {transferForm.selectedToken === 'SUI' && suiPrice && (
                        <>Approx. ${(parseFloat(transferForm.amount) * suiPrice).toFixed(2)} USD</>
                      )}
                      {transferForm.selectedToken === 'USDC' && (
                        <>Approx. ${parseFloat(transferForm.amount).toFixed(2)} USD</>
                      )}
                    </p>
                  )}

                  {(transferValidation.errors.amount || transferValidation.errors.balance) && (
                    <p className="flex items-center text-sm text-red-600">
                      <AlertCircle className="mr-1.5 h-4 w-4" />
                      {transferValidation.errors.amount || transferValidation.errors.balance}
                    </p>
                  )}
                </div>

                <div>
                  <button
                    type="button"
                    onClick={() => setShowAdvancedOptions(!showAdvancedOptions)}
                    className="inline-flex items-center text-sm font-medium text-slate-600 transition hover:text-slate-900"
                  >
                    Advanced options
                    <svg className={`ml-1 h-4 w-4 transition-transform ${showAdvancedOptions ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                    </svg>
                  </button>

                  {showAdvancedOptions && (
                    <div className="mt-3 rounded-[20px] border border-stone-200 bg-stone-50/70 p-4">
                      <label className="block text-sm font-medium text-slate-700">
                        Memo (optional)
                      </label>
                      <input
                        type="text"
                        value={transferForm.memo || ''}
                        onChange={(e) => setTransferForm(prev => ({ ...prev, memo: e.target.value }))}
                        placeholder="Add a note for this transfer"
                        className={`${dialogInputClass} mt-3`}
                        maxLength={100}
                      />
                    </div>
                  )}
                </div>

                {Object.keys(transferValidation.warnings).length > 0 && (
                  <div className="space-y-2">
                    {Object.entries(transferValidation.warnings).map(([key, warning]) => (
                      <div key={key} className="flex items-start gap-3 rounded-[20px] border border-amber-200 bg-amber-50 px-4 py-3">
                        <Shield className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                        <p className="text-sm text-amber-800">{warning}</p>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex flex-col-reverse gap-3 border-t border-stone-200 pt-5 sm:flex-row">
                  <button
                    type="button"
                    onClick={resetTransferDialog}
                    className={`flex-1 ${secondaryActionClass}`}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => setTransferStep('review')}
                    disabled={!transferValidation.isValid}
                    className={`flex-1 ${primaryActionClass}`}
                  >
                    Review transfer
                  </button>
                </div>
              </div>
            )}

            {transferStep === 'review' && (
              <div className={`${dialogBodyClass} flex-1 space-y-6`}>
                <div className="rounded-[24px] border border-stone-200 bg-stone-50/70 p-4">
                  <h3 className="text-base font-semibold text-slate-950">Transfer summary</h3>
                  <div className="mt-4 space-y-3 text-sm">
                    <div className="flex items-start justify-between gap-4">
                      <span className="text-slate-500">From</span>
                      <span className="font-mono text-right text-slate-900">{shortenAddress(userAddress)}</span>
                    </div>
                    <div className="flex items-start justify-between gap-4">
                      <span className="text-slate-500">To</span>
                      <span className="font-mono text-right text-slate-900">{shortenAddress(transferForm.recipientAddress)}</span>
                    </div>
                    <div className="flex items-start justify-between gap-4">
                      <span className="text-slate-500">Amount</span>
                      <span className="font-medium text-right text-slate-950">
                        {transferForm.amount} {transferForm.selectedToken}
                      </span>
                    </div>
                    {transferForm.selectedToken === 'SUI' && suiPrice && (
                      <div className="flex items-start justify-between gap-4">
                        <span className="text-slate-500">USD value</span>
                        <span className="text-right text-slate-900">
                          ${(parseFloat(transferForm.amount) * suiPrice).toFixed(2)}
                        </span>
                      </div>
                    )}
                    {transferForm.selectedToken === 'USDC' && (
                      <div className="flex items-start justify-between gap-4">
                        <span className="text-slate-500">USD value</span>
                        <span className="text-right text-slate-900">
                          ${parseFloat(transferForm.amount).toFixed(2)}
                        </span>
                      </div>
                    )}
                    <div className="flex items-start justify-between gap-4">
                      <span className="text-slate-500">Network</span>
                      <span className="text-right text-slate-900">
                        Sui {getCurrentNetwork() === 'mainnet' ? 'Mainnet' : 'Testnet'}
                      </span>
                    </div>
                    {transferForm.memo && (
                      <div className="flex items-start justify-between gap-4">
                        <span className="text-slate-500">Memo</span>
                        <span className="max-w-40 truncate text-right text-slate-900">{transferForm.memo}</span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="rounded-[24px] border border-stone-200 bg-white p-4">
                  <h4 className="flex items-center text-base font-semibold text-slate-950">
                    <Shield className="mr-2 h-4 w-4 text-slate-600" />
                    Security checklist
                  </h4>
                  <div className="mt-4 space-y-3 text-sm text-slate-600">
                    <div className="flex items-center">
                      <CheckCircle className="mr-2 h-4 w-4 text-emerald-600" />
                      Recipient address format is valid
                    </div>
                    <div className="flex items-center">
                      <CheckCircle className="mr-2 h-4 w-4 text-emerald-600" />
                      Sufficient balance is available
                    </div>
                    <div className="flex items-center">
                      <CheckCircle className="mr-2 h-4 w-4 text-emerald-600" />
                      Gas fees are reserved for the transaction
                    </div>
                  </div>
                </div>

                <div className="flex flex-col-reverse gap-3 border-t border-stone-200 pt-5 sm:flex-row">
                  <button
                    type="button"
                    onClick={() => setTransferStep('form')}
                    className={`flex-1 ${secondaryActionClass}`}
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    onClick={handleTransferSubmit}
                    disabled={isTransferring}
                    className={`flex-1 ${primaryActionClass}`}
                  >
                    {isTransferring ? 'Confirming...' : 'Confirm transfer'}
                  </button>
                </div>
              </div>
            )}

            {transferStep === 'confirm' && (
              <div className={`${dialogBodyClass} flex-1 py-10 text-center`}>
                <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-stone-100">
                  <Clock className="h-8 w-8 animate-pulse text-slate-700" />
                </div>
                <h3 className="mt-5 text-lg font-medium text-slate-950">Processing transfer</h3>
                <p className="mt-2 text-sm text-slate-500">
                  Please wait while the transaction is submitted to the Sui network.
                </p>
              </div>
            )}

            {transferStep === 'success' && transferResult && (
              <div className={`${dialogBodyClass} flex-1 py-8 text-center`}>
                <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100">
                  <CheckCircle className="h-8 w-8 text-emerald-600" />
                </div>
                <h3 className="mt-5 text-lg font-medium text-slate-950">Transfer successful</h3>
                <p className="mt-2 text-sm text-slate-500">
                  {transferForm.amount} {transferForm.selectedToken} has been sent successfully.
                </p>

                {transferResult.digest && (
                  <div className="mt-5 rounded-[24px] border border-stone-200 bg-stone-50/70 p-4 text-left">
                    <p className="text-xs font-medium uppercase tracking-[0.16em] text-slate-500">
                      Transaction hash
                    </p>
                    <div className="mt-3 flex items-start justify-between gap-3">
                      <span className="break-all font-mono text-xs text-slate-700">
                        {transferResult.digest}
                      </span>
                      <button
                        type="button"
                        onClick={() => copyToClipboard(transferResult.digest || '')}
                        className={subtleIconButtonClass}
                        aria-label="Copy transaction hash"
                      >
                        <Copy className="h-4 w-4" />
                      </button>
                    </div>
                    <a
                      href={`https://${getCurrentNetwork() === 'mainnet' ? '' : 'testnet.'}suivision.xyz/txblock/${transferResult.digest}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-4 inline-flex items-center text-sm font-medium text-slate-700 transition hover:text-slate-950"
                    >
                      View on explorer
                      <ExternalLink className="ml-2 h-4 w-4" />
                    </a>
                  </div>
                )}

                <button
                  type="button"
                  onClick={resetTransferDialog}
                  className={`mt-6 w-full ${primaryActionClass}`}
                >
                  Done
                </button>
              </div>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Transaction History Modal */}
      <Dialog.Root open={isTransactionHistoryOpen} onOpenChange={setIsTransactionHistoryOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className={dialogOverlayClass} />
          <Dialog.Content className={`${transferDialogContentClass} max-w-2xl`}>
            <div className={dialogHeaderClass}>
              <div className="flex min-w-0 items-start gap-4">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-stone-200 bg-stone-50 text-slate-700">
                  <Clock className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                    Wallet Activity
                  </p>
                  <Dialog.Title className="mt-1 text-xl font-semibold text-slate-950">
                    Transaction history
                  </Dialog.Title>
                  <Dialog.Description className="mt-1 text-sm text-slate-500">
                    {HISTORY_DESCRIPTION}
                  </Dialog.Description>
                </div>
              </div>
              <Dialog.Close className={subtleIconButtonClass} aria-label="Close transaction history">
                <X className="h-4 w-4" />
              </Dialog.Close>
            </div>

            <div className={`${dialogBodyClass} flex-1`}>
              {isLoadingHistory ? (
                <div className="flex items-center justify-center py-8">
                  <div className="flex items-center gap-3 text-slate-600">
                    <svg className="h-5 w-5 animate-spin text-slate-500" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                    </svg>
                    <span>Loading transaction history...</span>
                  </div>
                </div>
              ) : historyError ? (
                <div className="flex items-center justify-center py-8">
                  <div className="text-center">
                    <svg className="mx-auto mb-4 h-12 w-12 text-red-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L4.082 16.5c-.77.833.192 2.5 1.732 2.5z" />
                    </svg>
                    <p className="mb-2 text-slate-600">{historyError}</p>
                    <button
                      type="button"
                      onClick={() => {
                        void fetchTransactionHistory();
                      }}
                      className="text-sm font-medium text-slate-700 transition hover:text-slate-950"
                    >
                      Try again
                    </button>
                  </div>
                </div>
              ) : transactionHistory.length === 0 ? (
                <div className="flex items-center justify-center py-8">
                  <div className="text-center">
                    <svg className="mx-auto mb-4 h-12 w-12 text-stone-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                    </svg>
                    <p className="text-slate-500">{HISTORY_EMPTY_TITLE}</p>
                    <p className="mx-auto mt-1 max-w-sm text-sm text-slate-400">{HISTORY_RECEIVED_NOT_SHOWN}</p>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <p role="note" className="text-sm text-slate-500">{HISTORY_RECEIVED_NOT_SHOWN}</p>
                  {transactionHistory.map((tx) => {
                    // "< 0.0001 SUI" carries no sign: the colour gives the direction.
                    const signFor = (amount: { formattedAmount: string }, sign: string) =>
                      amount.formattedAmount.startsWith('<') ? '' : sign;
                    const amountLines = [
                      ...tx.receivedAmounts.map((amount) => ({
                        ...amount,
                        prefix: signFor(amount, '+'),
                        className: 'text-green-600',
                      })),
                      ...tx.sentAmounts.map((amount) => ({
                        ...amount,
                        prefix: signFor(amount, '-'),
                        className: 'text-red-600',
                      })),
                    ];

                    return (
                      <div
                        key={tx.digest}
                        className="rounded-[24px] border border-stone-200 bg-stone-50/80 p-4 transition hover:bg-stone-100/80"
                      >
                        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                          <div className="flex items-start gap-3">
                            <div className={`flex h-9 w-9 items-center justify-center rounded-full ${
                              tx.direction === 'received' ? 'bg-green-100 text-green-600' :
                              tx.direction === 'sent' ? 'bg-red-100 text-red-600' :
                              'bg-blue-100 text-blue-600'
                            }`}>
                              {tx.direction === 'received' ? (
                                <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4v16m8-8l-8 8-8-8" />
                                </svg>
                              ) : tx.direction === 'sent' ? (
                                <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 20V4m8 8l-8-8-8 8" />
                                </svg>
                              ) : (
                                <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 9l4-4 4 4m0 6l-4 4-4-4" />
                                </svg>
                              )}
                            </div>
                            <div className="min-w-0">
                              <p className="font-medium text-slate-900">{tx.type}</p>
                              <p className="text-sm text-slate-500">{tx.timestamp.toLocaleString()}</p>
                            </div>
                          </div>

                          <div className="text-left sm:text-right">
                            {amountLines.length > 0 ? (
                              <div className="space-y-1">
                                {amountLines.map((amount, index) => (
                                  <p
                                    key={`${tx.digest}-${amount.direction}-${amount.coinType}-${index}`}
                                    className={`font-semibold ${amount.className}`}
                                  >
                                    {amount.prefix}{amount.formattedAmount} {amount.symbol}
                                  </p>
                                ))}
                              </div>
                            ) : (
                              <p className="font-semibold text-slate-900">No balance change</p>
                            )}
                            <div className="mt-2 flex items-center gap-2 sm:justify-end">
                              <span className={`inline-flex rounded-full px-2 py-1 text-xs font-medium ${
                                tx.status === 'Success' ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'
                              }`}>
                                {tx.status}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="mt-4 flex flex-col gap-2 border-t border-stone-200 pt-4 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between">
                          <div className="flex flex-wrap items-center gap-3">
                            <span>Gas: {tx.gasFee.toFixed(6)} SUI</span>
                            <span className="font-mono">{tx.digest.slice(0, 8)}...{tx.digest.slice(-8)}</span>
                          </div>
                          <a
                            href={tx.explorerUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center font-medium text-slate-700 transition hover:text-slate-950"
                          >
                            View on explorer
                            <svg className="ml-1 h-3 w-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
                            </svg>
                          </a>
                        </div>
                      </div>
                    );
                  })}
                  {olderHistory.kind === 'more' ? (
                    <div className="flex flex-col items-center gap-2 pt-2 text-center">
                      <p role="note" className="text-sm text-slate-500">
                        {historyOlderNotice(transactionHistory.length, olderHistory.cursor !== null)}
                      </p>
                      {olderHistoryError ? (
                        <p role="alert" className="text-sm text-red-600">{olderHistoryError}</p>
                      ) : null}
                      {olderHistory.cursor !== null ? (
                        <button
                          type="button"
                          onClick={() => {
                            void loadOlderTransactions();
                          }}
                          disabled={isLoadingOlderHistory}
                          className="rounded-full border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-stone-50 hover:text-slate-950 disabled:cursor-wait disabled:opacity-60"
                        >
                          {isLoadingOlderHistory ? HISTORY_LOADING_OLDER : HISTORY_SHOW_OLDER}
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              )}
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <Dialog.Root
        open={isCoinbaseLauncherOpen}
        onOpenChange={(open) => {
          if (!open) {
            closeCoinbaseLauncher();
          }
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-slate-950/55 backdrop-blur-sm" />
          <Dialog.Content className={onrampDialogContentClass}>
            <div className="border-b border-[#e7dfd4] bg-[linear-gradient(135deg,rgba(243,246,251,0.96),rgba(251,250,247,0.94))] px-5 py-5 sm:px-7 sm:py-6">
              <div className="flex items-start justify-between gap-3 sm:gap-4">
                <div className="max-w-xl">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-[#717784]">
                    Instant onramp
                  </p>
                  <Dialog.Title className="mt-3 text-[1.75rem] font-semibold leading-[0.98] tracking-[-0.05em] text-[#171923] sm:text-[2rem] sm:leading-tight sm:tracking-[-0.04em]">
                    Buy {onrampAssetLabel}
                  </Dialog.Title>
                  <Dialog.Description className="mt-3 max-w-lg text-sm leading-6 text-[#5f6674]">
                    Secure checkout through a regulated partner with a clean
                    handoff back to your wallet. When the flow completes, the
                    dashboard can refresh balances and onramp status.
                  </Dialog.Description>

                  <div className="mt-5 flex flex-wrap gap-2 sm:gap-3">
                    <span className="inline-flex items-center gap-2 rounded-full border border-[#dde5ef] bg-white px-3 py-1.5 text-xs font-medium text-[#51627b] sm:py-2 sm:text-sm">
                      Local currency supported
                    </span>
                    <span className="inline-flex items-center gap-2 rounded-full border border-[#dde5ef] bg-white px-3 py-1.5 text-xs font-medium text-[#51627b] sm:py-2 sm:text-sm">
                      Opens in secure browser tab
                    </span>
                    <span className="inline-flex items-center gap-2 rounded-full border border-[#dde5ef] bg-white px-3 py-1.5 text-xs font-medium text-[#51627b] sm:py-2 sm:text-sm">
                      Asset: {onrampAssetLabel}
                    </span>
                  </div>
                </div>
                <Dialog.Close
                  className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#d7cec1] bg-white text-[#667085] transition-colors hover:bg-[#f6f3ee] hover:text-[#171923] focus:outline-none sm:h-10 sm:w-10"
                  aria-label="Close"
                >
                  <X className="h-4 w-4" />
                </Dialog.Close>
              </div>
            </div>

            <div className="min-h-0 overflow-y-auto overscroll-contain space-y-3 bg-[#f6f3ee]/65 px-5 py-5 sm:space-y-4 sm:px-7 sm:py-6">
              <div className="rounded-[22px] border border-[#e7dfd4] bg-white p-4 shadow-[0_24px_70px_-58px_rgba(15,23,42,0.3)] sm:rounded-[24px] sm:p-5">
                <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-[#717784]">
                  Choose a provider
                </p>
                <RampPicker
                  className="mt-3"
                  walletAddress={userAddress || ''}
                  preferredAssetIntent={coinbaseAssetIntent}
                  amountUsd={50}
                  coinbase={{
                    providerFlag: onrampProviderFlag,
                    disabled: !userAddress,
                    buttonLabel: 'Continue with Coinbase',
                    uiVariant: 'refined',
                    onCancel: handleCoinbaseCancel,
                  }}
                  onLaunched={handleRampLaunched}
                  onProviderError={handleRampProviderError}
                  onAddFunds={openAddFundsFromPicker}
                />
              </div>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <ReceiveFundsModal
        isOpen={isReceiveOpen}
        onClose={() => setIsReceiveOpen(false)}
        walletAddress={userAddress || ''}
        pollBalance={pollFundingBalances}
        onArrived={handleFundsArrived}
      />

      <CashOutGuide
        isOpen={isCashOutOpen}
        onClose={() => setIsCashOutOpen(false)}
        availableUsdc={walletCoinAmount(findSupportedWalletCoin(allCoins, 'USDC')) ?? 0}
        availableSui={walletCoinAmount(findSupportedWalletCoin(allCoins, 'SUI')) ?? 0}
        balancesUnavailable={!walletBalanceKnown}
        onSend={async ({ toAddress, amountText, coin }) => {
          const sendCoin = supportedCoinBySymbol(coin, getCurrentNetwork());
          if (!sendCoin) {
            throw new Error(`${coin} is not configured for this network.`);
          }
          // Exact, from the amount as typed: Math.floor(0.29 * 1e6) is 289999,
          // not 290000.
          const smallestUnit = parseCoinAmount(amountText, sendCoin.decimals);
          if (smallestUnit === null || smallestUnit <= BigInt(0)) {
            throw new Error(`Enter an amount with at most ${sendCoin.decimals} decimal places.`);
          }
          const result = await sendTokens({
            recipientAddress: toAddress,
            amount: smallestUnit.toString(),
            coinType: sendCoin.coinType,
          });
          if (!result.success) {
            throw new Error('Send failed. Check the address and your balance, then try again.');
          }
          if (userAddress) clearWalletBalanceCache(userAddress);
          void fetchBalance();
          return { digest: result.digest };
        }}
      />
    </div>
  );
}
