import React, { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/router';
import { useAuth } from '@/contexts/AuthContext';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { getCircleConfigFieldsFromDynamicFields } from '@/lib/circle-config';
import {
  extractPackageIdFromMoveType,
  normalizePackageId,
  resolveCircleLifecycleState,
} from '@/lib/circle-chain';
import {
  getSuiRpcErrorMessage,
  isTransientSuiRpcError,
} from '@/services/sui-rpc-failover';
import {
  isDynamicFieldMissingResponse,
  isGoneObjectResponse,
  listDynamicFields,
  readAllEvents,
  readDynamicFieldObject,
  readObject,
} from '@/lib/sui-read';
import { getReadingSuiClient } from '@/lib/reading-sui-client';
import { logSuiReadError } from '@/services/sui-rpc-failover';
import { priceService } from '@/services/price-service';
import { circleMoveTypes, getSuiClientFromPool } from '../../../../services/circle-service';
import { getCurrentRpcUrl } from '../../../../services/network-config';
import { LoginButton } from '@/components/LoginButton';
import { useTranslation } from '@/hooks/useTranslation';
import { Seo } from '@/components/Seo';
import { SITE_URL } from '@/lib/structured-data';
import { JOIN_REQUEST_CHECK_FAILED, readJoinRequestCheck } from '@/lib/join-request-access-copy';
import { rememberSentJoinRequest } from '@/lib/sent-join-requests';
import type { GetServerSideProps } from 'next';
import {
  buildInviteShareCopy,
  normalizeCircleIdParam,
  readInviteDetails,
  type InvitePreview,
  type InviteTerms,
} from '@/lib/invite-preview';
import { getCurrentNetwork } from '@/services/network-config';
import { circleCoinFromConfig, formatUsdcFromCents, type CircleCoin } from '@/lib/circle-coin-display';
import { JOIN_CLOSED_COPY, joinPaysInCoin } from '@/lib/join-page-labels';
import { CIRCLE_READ_RETRY_WAITS_MS, isRetryableCircleReadFailure } from '@/lib/circle-read-retry';
import { circleScheduleSummary } from '@/lib/circle-schedule-summary';
import { Button, ButtonLink, EmptyState, Notice, Screen, Section, Skeleton, StageHeader, Status } from '@/components/njangi';
import { JoinFact, JoinFacts, NextSteps, SeatsRing } from '@/components/join/parts';

// Define Circle type
interface Circle {
  id: string;
  name: string;
  admin: string;
  contributionAmount: number; // Calculated SUI amount
  contributionAmountUsd: number; // USD amount (cents/100)
  currencyType?: string; // Add currency type field
  securityDeposit: number; // Calculated SUI amount
  securityDepositUsd: number; // USD amount (cents/100)
  /** The coin members pay in (the circle's SUI/USDC mode); null when its config could not be read. */
  coin: CircleCoin | null;
  /** What a USDC circle charges, e.g. "0.30 USDC", from the stored USD cents; null when not read. */
  contributionUsdc: string | null;
  securityDepositUsdc: string | null;
  cycleLength: number;
  cycleDay: number;
  maxMembers: number;
  currentMembers: number;
  nextPayoutTime: number;
  isActive: boolean;
  paused: boolean;
}

// Define CircleFields type
interface CircleFields {
  name: string;
  admin: string;
  // Allow potentially missing direct fields after refactor
  contribution_amount?: string;
  contribution_amount_usd?: string; // Legacy field
  contribution_amount_local?: string; // New field
  security_deposit?: string;
  security_deposit_usd?: string; // Legacy field
  security_deposit_local?: string; // New field
  currency_type?: string; // New field
  cycle_length?: string;
  cycle_day?: string;
  max_members?: string;
  current_members: string; // Assume this is still reliable
  next_payout_time: string;
  is_active?: boolean | string;
  paused_after_cycle?: boolean | string;
  usd_amounts?: object | string;
  [key: string]: string | number | boolean | object | unknown;
}

// Define CircleCreationEventData type
interface CircleCreationEventData {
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

// Define type for transaction input data (same as dashboard)
interface TransactionInputData {
  cycle_day?: number;
  currency_type?: string;
  [key: string]: unknown;
}

interface JoinCircleProps {
  /** Server-side read for the share card; null when the read failed or the id was bad. */
  invitePreview: InvitePreview | null;
  /**
   * The rest of the terms from the same server read, shown with the name
   * until the page's own read answers; null when the read failed.
   */
  inviteTerms: InviteTerms | null;
}

/**
 * Renders the share tags on the server so WhatsApp/iMessage link cards read
 * as an invitation ("You've been invited to join <circle>") instead of the
 * site's marketing card. The read is bounded and never throws; a failure
 * still yields generic invitation copy. Cached at the edge for a few
 * minutes — crawlers re-fetch a link every time it is pasted.
 */
export const getServerSideProps: GetServerSideProps<JoinCircleProps> = async ({ params, res }) => {
  const circleId = normalizeCircleIdParam(params?.id);
  res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=3600');
  if (!circleId) {
    return { props: { invitePreview: null, inviteTerms: null } };
  }
  // The reading client: without one the helper reads over JSON-RPC, which
  // testnet no longer serves, and every card falls back to generic copy.
  const network = getCurrentNetwork();
  const details = await readInviteDetails(circleId, network, getReadingSuiClient(network));
  return { props: { invitePreview: details?.preview ?? null, inviteTerms: details?.terms ?? null } };
};

export default function JoinCircle({ invitePreview, inviteTerms }: JoinCircleProps) {
  const router = useRouter();
  const { id } = router.query;
  const { t, locale } = useTranslation();
  const {
    isAuthenticated,
    userAddress,
    account
  } = useAuth();
  const [loading, setLoading] = useState(true);
  const [circle, setCircle] = useState<Circle | null>(null);
  // A failed read is not a missing circle: `circleGone` only when the network
  // answered that the object does not exist; any other failure is a load
  // error the page offers to retry.
  const [circleGone, setCircleGone] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [isMember, setIsMember] = useState(false);
  const [suiPrice, setSuiPrice] = useState(1.25); // Default price until we fetch real price
  const [hasPendingRequest, setHasPendingRequest] = useState(false);
  // Set when the "already asked?" check couldn't be answered. That is not
  // "no request": the page offers a retry, never "Send your request".
  const [pendingCheckError, setPendingCheckError] = useState<string | null>(null);
  const [checkingRequest, setCheckingRequest] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    // Fetch the current SUI price
    const fetchSuiPrice = async () => {
      try {
        const price = await priceService.getSUIPrice();
        if (price && !isNaN(price) && price > 0) {
          setSuiPrice(price);
          console.log('Fetched SUI price:', price);
        }
      } catch (error) {
        console.error('Error fetching SUI price:', error);
        // Keep using default price
      }
    };
    
    fetchSuiPrice();
  }, []);

  useEffect(() => {
    // A previous circle's or account's answer says nothing about this one.
    setHasPendingRequest(false);
    setPendingCheckError(null);
    // Check if this user already has a pending request for this circle
    if (router.isReady && id && userAddress) {
      checkPendingRequest();
    }
    // `checkPendingRequest` closes over id/userAddress already.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, userAddress, router.isReady]);

  useEffect(() => {
    if (router.isReady && id) {
      fetchCircleDetails();

      // Only store viewed circles for authenticated users
      if (isAuthenticated) {
        // Store this circle ID in localStorage for notifications
        try {
          const existingCircleIds = localStorage.getItem('viewedCircles');
          let circleIds: string[] = [];

          if (existingCircleIds) {
            circleIds = JSON.parse(existingCircleIds);
          }

          if (!circleIds.includes(id as string)) {
            circleIds.push(id as string);
            localStorage.setItem('viewedCircles', JSON.stringify(circleIds));
          }
        } catch (error) {
          console.error('Error storing circle ID in localStorage:', error);
        }
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, userAddress, isAuthenticated, router.isReady]);

  // Which load is current: a load superseded while it reads or waits to
  // retry (a new id or account, "Try again", leaving the page) stops instead
  // of setting state, or redirecting, for what is no longer on screen.
  const circleLoad = useRef(0);
  useEffect(() => () => {
    circleLoad.current += 1;
  }, []);

  // The circle is loaded by the effect above (one load per id, account and
  // sign-in state) and by "Try again". A read that no source answered, was
  // rate limited or failed in transit is tried again after 1 s, 3 s and 6 s
  // (circle-read-retry.ts) while the page stays on its loading state; only
  // then does it say it couldn't load the circle.
  const fetchCircleDetails = async (retry?: { attempt: number; load: number }) => {
    if (!id) return;
    const attempt = retry?.attempt ?? 0;
    const load = retry?.load ?? (circleLoad.current += 1);
    console.log('Join - Fetching circle details for:', id);
    
    setLoading(true);
    setLoadError(false);
    setCircleGone(false);
    try {
      // Reads go through the shared read layer (Sui gRPC, then GraphQL),
      // complete or thrown. This pooled client serves only getTransactionBlock,
      // which nothing serves off JSON-RPC: its failure is caught below.
      const client = getSuiClientFromPool(getCurrentRpcUrl());

      // The circle's dynamic fields need only its id, so their read starts
      // with the object's instead of after it. Awaited below; a failure there
      // throws to the load error like any other read.
      const dynamicFieldsRead = listDynamicFields(id as string);
      dynamicFieldsRead.catch(() => undefined);

      // Get circle object (any other Move type throws: it is not a circle)
      const objectData = await readObject(
        id as string,
        { showContent: true, showType: true },
        { expectType: circleMoveTypes() },
      );
      if (load !== circleLoad.current) return;
      if (isGoneObjectResponse(objectData)) {
        // The network answered that the object does not exist.
        console.log('Join - Circle object is gone:', id);
        setCircle(null);
        setCircleGone(true);
        return;
      }

      if (!objectData.data?.content || !('fields' in objectData.data.content)) {
        throw new Error('Invalid circle object data received');
      }
      // The package that defines this circle's type: its events carry it.
      // (The type check above already pinned it to this app's packages.)
      const determinedPackageId = normalizePackageId(extractPackageIdFromMoveType(objectData.data.type));
      if (!determinedPackageId) {
        throw new Error('Join - the circle was read without its Move type');
      }
      const fields = objectData.data.content.fields as CircleFields;
      const lifecycle = resolveCircleLifecycleState(fields);
      console.log('Join - Using package ID:', determinedPackageId);
      console.log('Join - Raw Circle Object Fields:', fields);
      console.log('Join - Circle lifecycle:', lifecycle);

      // Get dynamic fields: the whole list, or a throw (a partial list would
      // hide the CircleConfig and leave the terms at their defaults).
      const dynamicFields = await dynamicFieldsRead;
      console.log('Join - Dynamic Fields:', dynamicFields);

      // The CircleConfig the complete list names. A failed read throws to the
      // load error, never to the default terms; null means only that the
      // list has no CircleConfig field.
      const configFields = await getCircleConfigFieldsFromDynamicFields(
        getReadingSuiClient(),
        dynamicFields,
      );

      // --- Fetch Event/Transaction Data (like dashboard) ---
      let transactionInput: TransactionInputData | undefined;
      let circleCreationEventData: CircleCreationEventData | undefined;
      let creationTxUnread = false;

      // The creation event and transaction only fill in what a circle without
      // a CircleConfig lacks: the config holds every term they carry, and its
      // values win below. A circle with a config skips this package-wide
      // event scan and its transaction read (four round trips on a phone).
      if (!configFields) {
        // 1. Fetch CircleCreated event: every event, or a throw to the load error.
        const circleEvents = await readAllEvents({
          MoveEventType: `${determinedPackageId}::njangi_circles::CircleCreated`,
        });
        const createEvent = circleEvents.find(event =>
          (event.parsedJson as { circle_id?: string })?.circle_id === id
        );
        console.log('Join - Found creation event:', !!createEvent);

        if (createEvent?.parsedJson) {
          circleCreationEventData = createEvent.parsedJson as CircleCreationEventData;
        }

        try {
          // 2. Fetch Transaction Block for inputs (if possible)
          if (createEvent?.id?.txDigest) {
            const txData = await client.getTransactionBlock({
              digest: createEvent.id.txDigest,
              options: { showInput: true } // Only need inputs
            });
            console.log('Join - Transaction data fetched:', !!txData);
            if (txData?.transaction?.data?.transaction?.kind === 'ProgrammableTransaction') {
              const tx = txData.transaction.data.transaction;
              const inputs = tx.inputs || [];
              console.log('Join - Transaction inputs:', inputs);
              // Try to find cycle_day and currency_type
              if (inputs.length > 6 && inputs[6].type === 'pure' && inputs[6].valueType === 'u64') {
                transactionInput = { cycle_day: Number(inputs[6].value) };
                console.log(`Join - Found cycle_day ${transactionInput.cycle_day} from tx`);
              }
              // Look for currency_type in transaction inputs
              const currencyInput = inputs.find((input) => 
                input.type === 'pure' && 
                'value' in input &&
                typeof input.value === 'string' && 
                ['USD', 'XAF', 'NGN', 'EUR', 'GBP'].includes(input.value)
              );
              if (currencyInput && 'value' in currencyInput) {
                transactionInput = { 
                  ...transactionInput, 
                  currency_type: currencyInput.value as string
                };
                console.log(`Join - Found currency_type ${currencyInput.value} from tx`);
              }
            }
          }
        } catch (error) {
          // Not served off JSON-RPC. The CircleConfig below supplies what this
          // gave; when there is none, the check after it stops the load.
          creationTxUnread = true;
          logSuiReadError('Join - Error fetching the creation transaction:', error);
        }
      }

      // --- Process Extracted Data (Prioritize sources) ---
      const configValues = {
        contributionAmount: 0,      // SUI
        contributionAmountUsd: 0,   // USD cents / 100
        securityDeposit: 0,         // SUI
        securityDepositUsd: 0,      // USD cents / 100
        cycleLength: 0,             // 0=weekly, 1=monthly, 2=quarterly
        cycleDay: 1,                // Default to 1st day
        maxMembers: 3,              // Default max members
        // Read from the CircleConfig only: the creation event cannot say,
        // because the admin can switch the mode before the circle starts.
        coin: null as CircleCoin | null,
        contributionUsdc: null as string | null,
        securityDepositUsdc: null as string | null,
      };

      // 1. Use values from transaction/event first
      if (circleCreationEventData) {
        if (circleCreationEventData.contribution_amount) configValues.contributionAmount = Number(circleCreationEventData.contribution_amount) / 1e9;
        if (circleCreationEventData.contribution_amount_local) configValues.contributionAmountUsd = Number(circleCreationEventData.contribution_amount_local) / 100;
        if (circleCreationEventData.security_deposit_local) configValues.securityDepositUsd = Number(circleCreationEventData.security_deposit_local) / 100;
        if (circleCreationEventData.cycle_length) configValues.cycleLength = Number(circleCreationEventData.cycle_length);
        if (circleCreationEventData.max_members) configValues.maxMembers = Number(circleCreationEventData.max_members);
      }
      if (transactionInput?.cycle_day !== undefined) {
        configValues.cycleDay = transactionInput.cycle_day;
      }
      console.log('Join - Config after Tx/Event:', configValues);

      if (configFields) {
        console.log('Join - CircleConfig fields:', configFields);

        if (configFields.contribution_amount) {
          configValues.contributionAmount = Number(configFields.contribution_amount) / 1e9;
        }
        if (configFields.contribution_amount_local) {
          configValues.contributionAmountUsd = Number(configFields.contribution_amount_local) / 100;
        }
        if (configFields.security_deposit) {
          configValues.securityDeposit = Number(configFields.security_deposit) / 1e9;
        }
        if (configFields.security_deposit_local) {
          configValues.securityDepositUsd = Number(configFields.security_deposit_local) / 100;
        }
        if (configFields.cycle_length) {
          configValues.cycleLength = Number(configFields.cycle_length);
        }
        if (configFields.cycle_day) {
          configValues.cycleDay = Number(configFields.cycle_day);
        }
        if (configFields.max_members) {
          configValues.maxMembers = Number(configFields.max_members);
          console.log('Join - Extracted max_members from CircleConfig:', configValues.maxMembers);
        }
        // The coin members pay in. A USDC circle charges its stored USD
        // cents in USDC; a SUI circle its stored SUI amount.
        configValues.coin = circleCoinFromConfig(configFields.auto_swap_enabled);
        configValues.contributionUsdc = formatUsdcFromCents(configFields.contribution_amount_usd);
        configValues.securityDepositUsdc = formatUsdcFromCents(configFields.security_deposit_usd);
      } else if (creationTxUnread && fields.cycle_day === undefined) {
        // No CircleConfig and no cycle day on the object: only the creation
        // transaction had it, and it could not be read. Unknown, not day 1.
        throw new Error('Join - no CircleConfig, and the creation transaction could not be read');
      }
      console.log('Join - Config after Dynamic Fields:', configValues);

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
      // Fallback for cycle info only if not set by higher priority sources
      if (configValues.cycleLength === 0 && fields.cycle_length !== undefined && !isNaN(Number(fields.cycle_length))) configValues.cycleLength = Number(fields.cycle_length);
      if (configValues.cycleDay === 1 && fields.cycle_day !== undefined && !isNaN(Number(fields.cycle_day))) configValues.cycleDay = Number(fields.cycle_day);
      if (configValues.maxMembers === 3 && fields.max_members !== undefined && !isNaN(Number(fields.max_members))) configValues.maxMembers = Number(fields.max_members);
      console.log('Join - Config after Direct Fields Fallback:', configValues);
      
      // 4. Calculate SUI amounts from USD if SUI amount is still zero (and price is available)
      const effectiveSuiPrice = suiPrice > 0 ? suiPrice : 1.0; // Use 1.0 as fallback price to avoid division by zero
      if (configValues.contributionAmount === 0 && configValues.contributionAmountUsd > 0) {
          configValues.contributionAmount = configValues.contributionAmountUsd / effectiveSuiPrice;
          console.log(`Join - Calculated contribution SUI from USD: ${configValues.contributionAmount}`);
      }
      if (configValues.securityDeposit === 0 && configValues.securityDepositUsd > 0) {
          configValues.securityDeposit = configValues.securityDepositUsd / effectiveSuiPrice;
          console.log(`Join - Calculated security deposit SUI from USD: ${configValues.securityDeposit}`);
      }

      // --- Member count and the viewer's membership, from current state ---
      // The circle's own current_members (the contract adds the admin and
      // every member to it and takes removed members off) and the viewer's
      // entry in its members table, not package-wide event scans: those grow
      // with every circle in the package. A read that fails throws to the
      // load error, never to "not a member" or a count.
      let isUserAdmin = false;
      const currentMembersField = fields.current_members as unknown;
      const memberCount =
        typeof currentMembersField === 'string' && /^\d+$/.test(currentMembersField)
          ? Number(currentMembersField)
          : typeof currentMembersField === 'number' && Number.isSafeInteger(currentMembersField) && currentMembersField >= 0
            ? currentMembersField
            : null;
      if (memberCount === null) {
        throw new Error('Join - the circle was read without a readable member count');
      }
      console.log(`Join - Member count: ${memberCount}`);

      // If user is authenticated, check membership
      if (userAddress) {
        console.log('Join - Checking if user is admin or member');
        isUserAdmin = fields.admin === userAddress;

        // A member has an entry in the members table; a removed member's entry
        // is deleted, so they may join again. Only a confirmed absence is "not
        // a member".
        let isUserMember = isUserAdmin;
        if (!isUserAdmin) {
          const membersTableId = (fields.members as { fields?: { id?: { id?: unknown } } } | undefined)?.fields?.id?.id;
          if (typeof membersTableId !== 'string') {
            throw new Error('Join - the circle was read without its members table');
          }
          const entry = await readDynamicFieldObject(membersTableId, { type: 'address', value: userAddress });
          if (!entry.data && !isDynamicFieldMissingResponse(entry)) {
            throw new Error('Join - the members table did not answer');
          }
          isUserMember = Boolean(entry.data);
        }
        if (load !== circleLoad.current) return;
        setIsMember(isUserMember);

        // Show toast and redirect IF user is authenticated AND is admin/member
        if (isUserAdmin) {
          console.log('Join - User is the admin of this circle');
          toast('You’re the organizer of this circle.');
          router.push(`/circle/${id}`); // Redirect admin
          return; // Exit early
        } else if (isUserMember) {
          console.log('Join - User is already a member (members table)');
          toast('You are already a member of this circle.');
          router.push(`/circle/${id}`); // Redirect member
          return; // Exit early
        }
      } else {
        console.log('Join - User not authenticated, skipping membership checks');
      }

      if (load !== circleLoad.current) return;
      // --- Final State Update ---
      console.log('Join - Setting circle state with data:', {
        id,
        name: fields.name,
        contributionAmount: configValues.contributionAmount,
        contributionAmountUsd: configValues.contributionAmountUsd,
        memberCount
      });
      
      setCircle({
        id: id as string,
        name: typeof fields.name === 'string' ? fields.name : '',
        admin: typeof fields.admin === 'string' ? fields.admin : '',
        contributionAmount: configValues.contributionAmount,
        contributionAmountUsd: configValues.contributionAmountUsd,
        currencyType:
          transactionInput?.currency_type ||
          circleCreationEventData?.currency_type ||
          (typeof configFields?.currency_type === 'string' ? configFields.currency_type : '') ||
          fields.currency_type ||
          'USD', // Get currency type from transaction input, creation event, CircleConfig, or fields
        securityDeposit: configValues.securityDeposit,
        securityDepositUsd: configValues.securityDepositUsd,
        coin: configValues.coin,
        contributionUsdc: configValues.contributionUsdc,
        securityDepositUsdc: configValues.securityDepositUsdc,
        cycleLength: configValues.cycleLength,
        cycleDay: configValues.cycleDay,
        maxMembers: configValues.maxMembers,
        currentMembers: memberCount, // Use accurately fetched count
        nextPayoutTime: Number(fields.next_payout_time || 0),
        isActive: lifecycle.isActive,
        paused: lifecycle.isPausedAfterCycle,
      });
        
    } catch (error) {
      if (load !== circleLoad.current) return;
      const wait = CIRCLE_READ_RETRY_WAITS_MS[attempt];
      if (wait !== undefined && isRetryableCircleReadFailure(error)) {
        console.warn(`Join - the circle read failed; trying again in ${wait} ms:`, error);
        await new Promise((resolve) => setTimeout(resolve, wait));
        if (load !== circleLoad.current) return;
        await fetchCircleDetails({ attempt: attempt + 1, load });
        return;
      }
      // A failed read is not a missing circle and not a set of default terms:
      // the page says it couldn't load and offers a retry.
      setCircle(null);
      setLoadError(true);
      if (isTransientSuiRpcError(error)) {
        // RPC is momentarily unavailable (rate-limit / failover cooldown).
        console.warn(
          'Join - Circle details fetch deferred (transient RPC):',
          getSuiRpcErrorMessage(error),
        );
        toast.error('Network busy — try again shortly');
        return;
      }
      console.error('Join - Error fetching circle details:', error);
      toast.error('Could not load circle information');
    } finally {
      if (load === circleLoad.current) setLoading(false);
    }
  };

  const checkPendingRequest = async () => {
    if (!id || !userAddress) return;

    setCheckingRequest(true);
    try {
      console.log(`[JoinPage] Checking if user ${userAddress} has pending request for circle ${id}`);

      const response = await fetch(`/api/join-requests/check?circleId=${id}&userAddress=${userAddress}`);
      const data = await response.json().catch(() => null);
      console.log('[JoinPage] Pending request check response:', response.status, data);

      // Only a real answer changes what the page says. A failed check keeps
      // a request this page just sent, and otherwise asks for a retry.
      const check = readJoinRequestCheck(response.status, data);
      if (check.ok) {
        setHasPendingRequest(check.hasPendingRequest);
        setPendingCheckError(null);
        // The dashboard watches a pending request until it is answered.
        if (check.hasPendingRequest) rememberJoinRequest();
      } else {
        console.error('[JoinPage] Failed to check pending request:', response.status, response.statusText);
        setPendingCheckError(check.message);
      }
    } catch (error) {
      console.error('[JoinPage] Error checking pending request:', error);
      setPendingCheckError(JOIN_REQUEST_CHECK_FAILED);
    } finally {
      setCheckingRequest(false);
    }
  };

  // Remembers this account's request in this browser, so the dashboard can
  // tell when it is answered (sent-join-requests.ts).
  const rememberJoinRequest = () => {
    if (!id || !userAddress || typeof window === 'undefined') return;
    rememberSentJoinRequest(window.localStorage, getCurrentNetwork(), userAddress, {
      circleId: id as string,
      circleName: circle?.name ?? null,
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!id || !userAddress) {
      return;
    }

    if (circle?.isActive && !circle.paused) {
      toast.error(JOIN_CLOSED_COPY.toast);
      return;
    }

    console.log(`[JoinPage] Submitting join request for circle ${id} and user ${userAddress}`);
    
    try {
      // Show submitting state
      setIsSubmitting(true);
      toast.loading('Submitting join request...', {id: 'submit-request'});
      
      // Make API call to create join request
      const response = await fetch('/api/join-requests/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          circleId: id,
          circleName: circle?.name || 'Unknown Circle',
          userAddress: userAddress,
          userName: account?.name || 'Anonymous',
        }),
      });

      const data = await response.json().catch(() => null);
      
      if (!response.ok) {
        console.error('[JoinPage] Failed to create join request:', response.status, response.statusText);
        toast.error(data?.message || 'Failed to submit join request. Please try again.', {id: 'submit-request'});
        return;
      }

      console.log('[JoinPage] Join request creation response:', data);
      
      if (data?.success) {
        // Update UI state
        setHasPendingRequest(true);
        rememberJoinRequest();
        toast.success('Join request submitted successfully', {id: 'submit-request'});
        
        // Recheck pending request status to confirm
        setTimeout(checkPendingRequest, 1000);
      } else {
        toast.error(data?.message || 'Failed to submit join request', {id: 'submit-request'});
      }
    } catch (error) {
      console.error('[JoinPage] Error submitting join request:', error);
      toast.error('An error occurred. Please try again.', {id: 'submit-request'});
    } finally {
      setIsSubmitting(false);
    }
  };

  // Format cycle info
  const formatCycleInfo = (cycleLength: number, cycleDay: number) => {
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
    
    // Return formatted string
    return `${cyclePeriod} (${dayFormat})`;
  };

  // Helper to format dates with ordinal suffix
  const getOrdinalSuffix = (day: number) => {
    // Handle special cases for 11th, 12th, 13th
    if (day >= 11 && day <= 13) {
      return `${day}th`;
    }
    
    // Handle other cases based on last digit
    const lastDigit = day % 10;
    switch (lastDigit) {
      case 1:
        return `${day}st`;
      case 2:
        return `${day}nd`;
      case 3:
        return `${day}rd`;
      default:
        return `${day}th`;
    }
  };

  // Add formatCurrency function to handle different currency types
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
    
    // For currencies like XAF that use the symbol after the amount
    if (currencyType === 'XAF') {
      return `${amount.toLocaleString(format.locale, { minimumFractionDigits: 0, maximumFractionDigits: 0 })} ${format.symbol}`;
    }
    
    // For other currencies, use the symbol before the amount
    return `${format.symbol}${amount.toLocaleString(format.locale, { 
      minimumFractionDigits: currencyType === 'USD' ? 2 : 0, 
      maximumFractionDigits: currencyType === 'USD' ? 2 : 0 
    })}`;
  };

  // The amount in the circle's currency, and below it in the coin members
  // actually pay: USDC for a USDC circle, SUI for a SUI circle, nothing when
  // the circle's mode could not be read. (Every circle used to read "X SUI".)
  const CurrencyDisplay = ({
    usd,
    sui,
    usdc,
    coin,
    currencyType = 'USD',
    className = ''
  }: {
    usd?: number;
    sui?: number;
    usdc: string | null;
    coin: CircleCoin | null;
    currencyType?: string;
    className?: string;
  }) => {
    // Ensure we have valid numbers
    const usdValue = usd !== undefined && !isNaN(usd) ? usd : 0;
    
    // For SUI, check if the value is unreasonably large (blockchain raw value)
    // If so, calculate it from USD instead
    let displaySuiValue: number;
    if (sui !== undefined && !isNaN(sui) && sui < 1_000_000) { // If SUI value is reasonable
      displaySuiValue = sui;
    } else if (usdValue && suiPrice > 0) { // Otherwise calculate from USD
      // Calculate SUI based on USD value and current price
      displaySuiValue = usdValue / suiPrice;
    } else {
      displaySuiValue = 0;
    }
    
    // Format the SUI value based on its magnitude
    const formattedSui = displaySuiValue >= 1000 
      ? displaySuiValue.toLocaleString('en-US', { maximumFractionDigits: 0 })
      : displaySuiValue.toLocaleString('en-US', { maximumFractionDigits: 2 });
    
    const coinLine = coin === 'USDC' ? usdc : coin === 'SUI' ? `${formattedSui} SUI` : null;

    return (
      <span className={`flex flex-col items-end ${className}`}>
        <span className="font-display text-[26px] font-bold leading-none tracking-tight">
          {formatCurrency(usdValue, currencyType)}
        </span>
        {coinLine ? (
          <span className="mt-1 text-[15px] font-normal text-soot-2">
            {coinLine}
          </span>
        ) : null}
      </span>
    );
  };

  // Store the current URL for redirect after login
  useEffect(() => {
    if (!router.isReady) return; // Wait for router to be ready
    
    if (!isAuthenticated && id) {
      // Store the current join URL so user can be redirected back after login
      const currentUrl = window.location.href;
      localStorage.setItem('redirectAfterLogin', currentUrl);
      console.log('Stored redirect URL for after login:', currentUrl);
    } else if (isAuthenticated) {
      // Clear redirect URL if user is already authenticated
      localStorage.removeItem('redirectAfterLogin');
    }
    
    // Cleanup function to remove redirect URL when component unmounts
    return () => {
      // Only clear if user is not authenticated (to avoid clearing during login flow)
      if (!isAuthenticated) {
        localStorage.removeItem('redirectAfterLogin');
      }
    };
  }, [isAuthenticated, id, router.isReady]);

  // Generate page title & description based on circle data
  const joinRequestsOpen = circle ? (!circle.isActive || circle.paused) : false;
  // One copy builder for the server-rendered card (what link previews
  // show) and the client-side tab title once the circle has loaded. The
  // client-loaded circle wins when present; otherwise the SSR preview.
  const shareCopy = buildInviteShareCopy(
    circle
      ? {
          name: circle.name,
          currentMembers: circle.currentMembers,
          maxMembers: circle.maxMembers,
          contributionUsd: circle.contributionAmountUsd,
          cycleLength: circle.cycleLength,
        }
      : invitePreview,
  );
  const pageTitle = shareCopy.title;
  const pageDescription = shareCopy.description;
  const shareCard = (
    <Seo
      title={pageTitle}
      titleAbsolute
      description={pageDescription}
      canonical={`${SITE_URL}/circle/${typeof id === 'string' ? id : ''}/join`}
      image={{
        url: '/og/join.png',
        alt: `Join ${circle?.name || invitePreview?.name || 'a njangi'} circle on Njangi On-Chain`,
      }}
    />
  );

  // Update document title when circle data is loaded
  useEffect(() => {
    if (circle) {
      document.title = pageTitle;
    }
  }, [circle, pageTitle]);

  const backDestination = isAuthenticated ? '/dashboard' : '/';
  const backLabel = isAuthenticated ? t('join.backToDashboard') : t('join.backToHome');
  const back = { href: backDestination, label: backLabel };

  // --- Presentation only below ---------------------------------------------
  // "You're invited to <name>" in English; the other languages keep the name
  // and the sentence they already have (src/lib/i18n.ts).
  const invitedTitle = (name: string) => (locale === 'en' ? <>You&apos;re invited to {name}</> : name);
  const invitedLine =
    locale === 'en' ? 'Check what you would agree to, then ask the organizer to let you in.' : t('join.reviewTerms');

  // When rounds fall due, in the words the circle page uses
  // (circle-schedule-summary.ts): "Monthly (1st)" alone reads as "pay on the
  // 1st of each month", which is not what a circle does.
  const scheduleFacts = (cycleLength: number, cycleDay: number, members: number | null) => {
    const summary = circleScheduleSummary({ cycleLength, cycleDay, members, started: 'unknown' });
    return {
      due: summary.roundsDue,
      note: `${summary.fullTurn ? `${summary.fullTurn}. ` : ''}Set up as ${formatCycleInfo(cycleLength, cycleDay).toLowerCase()}.`,
    };
  };

  const checkingLine = (
    <p className="flex items-center gap-3 text-base leading-relaxed text-soot-2" role="status">
      <Loader2 aria-hidden className="h-5 w-5 shrink-0 animate-spin motion-reduce:animate-none" />
      <span>
        We&apos;re checking the contribution terms and whether you already
        have an active request.
      </span>
    </p>
  );

  const nextSteps = (
    <Section title="What happens next">
      <NextSteps
        steps={[
          {
            title: 'Check the amounts',
            body: 'Make sure the contribution, how often you pay and the security deposit work for you.',
          },
          { title: 'Ask to join', body: 'The organizer gets your request. You pay nothing yet.' },
          {
            title: 'Pay once you are approved',
            body: 'When the organizer says yes, the circle shows on your home page and tells you what to pay and when.',
          },
        ]}
      />
    </Section>
  );

  const renderSignInSection = () => (
    <div>
      <h2 className="text-[21px] font-semibold leading-tight tracking-tight">{t('join.signInToRequest')}</h2>
      <p className="mt-2 text-base leading-relaxed text-soot-2">{t('join.signInBody')}</p>
      <LoginButton
        variant="landing"
        className="mt-4 sm:!grid-cols-1"
      />
    </div>
  );

  /** The stage's picture of the circle: the seats, and how many are taken. */
  const renderSeats = (taken: number, seats: number, extra?: React.ReactNode) => {
    const countLabel = t('join.members', { current: taken, max: seats });
    return (
      <div className="mt-6 flex items-center gap-5">
        <SeatsRing taken={taken} seats={seats} countLabel={countLabel} className="!w-[120px] shrink-0 sm:hidden" />
        <SeatsRing taken={taken} seats={seats} countLabel={countLabel} showCount className="hidden !w-[176px] shrink-0 sm:block" />
        <div className="min-w-0 space-y-2">
          <p className="text-[19px] font-semibold leading-tight">{countLabel}</p>
          {taken >= seats && (
            <p className="text-[15px] leading-snug text-mist-2">
              Every seat is taken right now. You can still ask: the organizer decides.
            </p>
          )}
          {extra}
        </div>
      </div>
    );
  };

  // Update the component's return statement to safely check auth state
  if (!router.isReady) {
    // Show loading while router is initializing. The share card still goes
    // out: this is the branch crawlers used to hit, and it had no tags.
    return (
      <>
      {shareCard}
      <Screen
        width="narrow"
        stage={
          <StageHeader back={back} title="Opening your invitation">
            Loading the circle terms, member count, and approval state.
          </StageHeader>
        }
      >
        <div className="space-y-4" aria-hidden>
          <Skeleton className="h-7 w-48" />
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      </Screen>
      </>
    );
  }

  if (!id) {
    return (
      <>
      {shareCard}
      <Screen width="narrow" stage={<StageHeader back={back} title="Invalid circle link" />}>
        <EmptyState
          title="This link is incomplete"
          action={
            <ButtonLink href="/dashboard" tone="quiet" icon={<ArrowLeft aria-hidden className="h-5 w-5 rtl:rotate-180" />}>
              Go to dashboard
            </ButtonLink>
          }
        >
          This join page is missing a valid circle identifier. Return to the
          dashboard and open the invitation again.
        </EmptyState>
      </Screen>
      </>
    );
  }

  return (
    <>
      {/* This is the most-shared URL in the product — invite links land here
          from WhatsApp. It stays noindex (inherited from _app: /circle is an
          app route) but keeps a full share card, since robots directives and
          Open Graph are orthogonal.

          The image was /og-image.png, a stale blue-brand card left over from
          the previous visual identity. */}
      {shareCard}

            {loading && invitePreview?.name ? (
              // The server's read of this circle, in the first HTML: a friend
              // on a slow phone sees the name, the terms and how to ask while
              // the page's own read runs; that read then replaces all of it.
              // Only what the server read is shown, never a default.
              <Screen
                width="narrow"
                stage={
                  <>
                    <StageHeader back={back} title={invitedTitle(invitePreview.name)}>
                      {invitedLine}
                    </StageHeader>
                    {invitePreview.currentMembers !== null && invitePreview.maxMembers !== null
                      ? renderSeats(
                          invitePreview.currentMembers,
                          invitePreview.maxMembers,
                          joinPaysInCoin(inviteTerms?.coin) ? (
                            <p className="text-[15px] text-mist-2">
                              {t('join.paysIn', { coin: joinPaysInCoin(inviteTerms?.coin) as string })}
                            </p>
                          ) : null,
                        )
                      : null}
                  </>
                }
              >
                  {invitePreview.contributionUsd !== null ? (
                    <Section title="What you agree to" intro="By asking to join, you agree to:">
                      <JoinFacts>
                        <JoinFact
                          label="Your share each round"
                          value={
                            <CurrencyDisplay
                              usd={invitePreview.contributionUsd}
                              sui={inviteTerms?.contributionSui ?? undefined}
                              usdc={inviteTerms?.contributionUsdc ?? null}
                              coin={inviteTerms?.coin ?? null}
                              currencyType={inviteTerms?.currencyType ?? 'USD'}
                            />
                          }
                        />
                        {invitePreview.cycleLength !== null && inviteTerms && inviteTerms.cycleDay !== null ? (
                          <JoinFact
                            label="A round is due"
                            value={scheduleFacts(invitePreview.cycleLength, inviteTerms.cycleDay, invitePreview.maxMembers).due}
                            note={scheduleFacts(invitePreview.cycleLength, inviteTerms.cycleDay, invitePreview.maxMembers).note}
                          />
                        ) : null}
                        {inviteTerms && inviteTerms.depositUsd !== null ? (
                          <JoinFact
                            label={t('join.securityDeposit')}
                            value={
                              <CurrencyDisplay
                                usd={inviteTerms.depositUsd}
                                sui={inviteTerms.depositSui ?? undefined}
                                usdc={inviteTerms.depositUsdc}
                                coin={inviteTerms.coin}
                                currencyType={inviteTerms.currencyType ?? 'USD'}
                              />
                            }
                            note="Once. The deposit comes back to you when the circle is closed or stopped."
                          />
                        ) : null}
                      </JoinFacts>
                    </Section>
                  ) : null}

                <Section>
                  <div className="space-y-6">
                  {/* Signing in is safe to offer before the page's own read:
                      the request itself is sent only after it. */}
                  {inviteTerms?.requestsOpen === true && !isAuthenticated ? renderSignInSection() : null}
                  {checkingLine}
                  </div>
                </Section>
              </Screen>
            ) : loading ? (
              <Screen
                width="narrow"
                stage={
                  <StageHeader back={back} title="Opening your invitation">
                    We&apos;re checking the contribution terms and whether you already
                    have an active request.
                  </StageHeader>
                }
              >
                <div className="space-y-4" role="status" aria-label="Loading the circle">
                  <Skeleton className="h-7 w-48" />
                  <Skeleton className="h-16 w-full" />
                  <Skeleton className="h-16 w-full" />
                  <Skeleton className="h-16 w-full" />
                </div>
              </Screen>
            ) : circle ? (
              <Screen
                width="narrow"
                stage={
                  <>
                    <StageHeader
                      back={back}
                      title={invitedTitle(circle.name)}
                      status={
                        hasPendingRequest ? (
                          <Status tone="done" onNight>Request sent</Status>
                        ) : (
                          <Status tone={joinRequestsOpen ? 'done' : 'attention'} onNight>
                            {joinRequestsOpen ? t('join.requestsOpen') : t('join.requestsPaused')}
                          </Status>
                        )
                      }
                    >
                      {joinRequestsOpen ? invitedLine : JOIN_CLOSED_COPY.title}
                    </StageHeader>
                    {renderSeats(
                      circle.currentMembers,
                      circle.maxMembers,
                      joinPaysInCoin(circle.coin) ? (
                        <p className="text-[15px] text-mist-2">
                          {t('join.paysIn', { coin: joinPaysInCoin(circle.coin) as string })}
                        </p>
                      ) : null,
                    )}
                  </>
                }
              >
                {/* The terms, the risk and the button come before the
                    explainer: an invited member should not scroll past it to act. */}
                <Section title="What you agree to" intro="By asking to join, you agree to:">
                  <JoinFacts>
                    <JoinFact
                      label="Your share each round"
                      value={
                        <CurrencyDisplay
                          usd={circle.contributionAmountUsd}
                          sui={circle.contributionAmount}
                          usdc={circle.contributionUsdc}
                          coin={circle.coin}
                          currencyType={circle.currencyType}
                        />
                      }
                    />
                    <JoinFact
                      label="A round is due"
                      value={scheduleFacts(circle.cycleLength, circle.cycleDay, circle.isActive ? circle.currentMembers : circle.maxMembers).due}
                      note={scheduleFacts(circle.cycleLength, circle.cycleDay, circle.isActive ? circle.currentMembers : circle.maxMembers).note}
                    />
                    <JoinFact
                      label={t('join.securityDeposit')}
                      value={
                        <CurrencyDisplay
                          usd={circle.securityDepositUsd}
                          sui={circle.securityDeposit}
                          usdc={circle.securityDepositUsdc}
                          coin={circle.coin}
                          currencyType={circle.currencyType}
                        />
                      }
                      note="Once. The deposit comes back to you when the circle is closed or stopped."
                    />
                    <JoinFact
                      label="People"
                      value={circle.maxMembers}
                      note={`${circle.currentMembers} in the circle so far. Each round, one of them collects the pot.`}
                    />
                  </JoinFacts>

                  {circle.contributionAmountUsd > 0 && circle.maxMembers > 1 && (
                    <div className="mt-6">
                      <Notice tone="attention">
                        {t('join.missedPaymentRisk', {
                          amount: formatCurrency(
                            // The last to collect pays into every other member's round first.
                            circle.contributionAmountUsd * (circle.maxMembers - 1),
                            circle.currencyType,
                          ),
                        })}
                      </Notice>
                    </div>
                  )}

                  <div className="mt-8">
                    {!joinRequestsOpen ? (
                      <Notice tone="attention" title={JOIN_CLOSED_COPY.title}>
                        <p>
                          {JOIN_CLOSED_COPY.body}
                        </p>
                        <p className="mt-2">
                          {JOIN_CLOSED_COPY.reopen}
                        </p>
                      </Notice>
                    ) : !isAuthenticated ? (
                      renderSignInSection()
                    ) : hasPendingRequest ? (
                      <Notice tone="done" title="Request sent">
                        <p>
                          Your request is already with the organizer. You&apos;ll
                          be able to join once it has been approved.
                        </p>
                        <p className="mt-2">
                          No further action is needed right now. You can safely leave
                          this page and return later to check the decision.
                        </p>
                      </Notice>
                    ) : pendingCheckError && !isMember ? (
                      <Notice
                        tone="attention"
                        title={<>We couldn&apos;t check your request</>}
                        action={
                          <Button
                            size="sm"
                            onClick={() => checkPendingRequest()}
                            disabled={checkingRequest}
                          >
                            {checkingRequest ? 'Checking…' : 'Try again'}
                          </Button>
                        }
                      >
                        <p role="alert">
                          {pendingCheckError}
                        </p>
                      </Notice>
                    ) : (
                      <div>
                        <Button
                          tone="gold"
                          full
                          onClick={handleSubmit}
                          busy={isSubmitting}
                          disabled={
                            isSubmitting ||
                            isMember ||
                            hasPendingRequest ||
                            !joinRequestsOpen
                          }
                        >
                          {isSubmitting
                            ? t('join.submitting')
                            : isMember
                              ? t('join.alreadyMember')
                              : t('join.requestToJoin')}
                        </Button>
                        <p className="mt-3 text-base leading-relaxed text-soot-2">
                          Asking to join costs nothing. You only pay after the
                          organizer approves you. The organizer decides who joins. You will see their answer
                          on your home page.
                        </p>
                      </div>
                    )}
                  </div>
                </Section>

                {nextSteps}
              </Screen>
            ) : circleGone ? (
              <Screen width="narrow" stage={<StageHeader back={back} title="Circle not found" />}>
                <EmptyState
                  title="This circle no longer exists"
                  action={
                    <ButtonLink href={backDestination} tone="quiet" icon={<ArrowLeft aria-hidden className="h-5 w-5 rtl:rotate-180" />}>
                      {backLabel}
                    </ButtonLink>
                  }
                >
                  The network says this circle no longer exists. Ask the organizer for
                  a new invitation link.
                </EmptyState>
              </Screen>
            ) : (
              <Screen
                width="narrow"
                stage={<StageHeader back={back} title={<>We couldn&apos;t load this circle just now</>} />}
              >
                <EmptyState
                  title="Try again in a moment"
                  action={
                    <>
                      <Button
                        tone="gold"
                        onClick={() => {
                          void fetchCircleDetails();
                        }}
                      >
                        Try again
                      </Button>
                      <ButtonLink href={backDestination} tone="quiet">
                        {backLabel}
                      </ButtonLink>
                    </>
                  }
                >
                  <p role={loadError ? 'alert' : undefined}>
                    The network did not answer when we read this circle. That is not
                    the same as the circle being gone, so try again in a moment.
                  </p>
                </EmptyState>
              </Screen>
            )}
    </>
  );
}
