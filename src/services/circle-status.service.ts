/**
 * Circle Status Service
 * 
 * Fetches on-chain circle data for WhatsApp status responses
 */

import { isFullPeriodPace } from '../config/feature-flags';
import { getConfiguredNetworkFromEnv, type NetworkType } from '@/config/public-env';
import { getNetworkConfig } from './network-config';
import joinRequestDatabase from './join-request-database';
import { readObject, queryEventsCached } from '@/lib/sui-read';
import { getReadingSuiClient } from '@/lib/reading-sui-client';
import { circleMoveTypes } from '@/lib/app-packages';
import { resolveCircleLifecycleState } from '@/lib/circle-chain';
import { resolveCustodyWalletId } from '@/lib/custody-wallet-discovery';
import { circleRoundNumber } from '@/lib/round-number';
import { circleStartedFromFields } from '@/lib/cycle-escrow-discovery';
import { nextPayoutView, readCurrentRound, type NextPayoutView } from '@/lib/next-payout';

export interface CircleStatusData {
  name: string;
  admin: string;
  isActive: boolean;
  /** The rotation LAP (on-chain current_cycle), shared by every round in it. */
  currentCycle: number;
  /**
   * The circle-wide round the rotation pointer stands on (round-number.ts);
   * null before the circle starts or when it cannot be placed.
   */
  currentRound: number | null;
  maxMembers: number;
  currentMembers: number;
  contributionAmount: number; // in SUI
  contributionAmountUsd: number;
  securityDeposit: number; // in SUI
  securityDepositUsd: number;
  currencyType: string;
  cycleLength: number; // days (0 = weekly)
  cycleDay: number; // day of week (0-6) for weekly, day of month (1-31) for monthly
  payoutDayType: number; // 0 = day of week, 1 = day of month
  /**
   * The circle object's next_payout_time. Never shown: the round model does
   * not advance it, so it reads weeks in the past (NJA-4811). `nextPayout`
   * is what the reply says.
   */
  nextPayoutTime: number; // timestamp
  /**
   * What the reply says under "Next Payout", from the circle's lifecycle and
   * current round (next-payout.ts). Absent when it was not built.
   */
  nextPayout?: NextPayoutView;
  members: {
    address: string;
    position?: number;
    depositPaid: boolean;
    isAdmin: boolean;
  }[];
  rotationOrder: string[];
  currentBeneficiary?: string;
  totalCollected?: number; // Estimated based on contributions
  custodyBalance?: number; // Total custody wallet balance in SUI
  securityDepositBalance?: number; // Security deposits held in SUI
  contributionBalance?: number; // Cycle contributions held in SUI
  custodyWalletId?: string;
  /**
   * The custody wallet could not be found, or its balance could not be read.
   * The reply says so instead of dropping the balance lines, which reads as
   * nothing being held.
   */
  custodyBalanceUnavailable?: boolean;
}

/**
 * Fetch comprehensive circle status from blockchain
 * @param circleId - The circle object ID
 * @param network - Optional network override. If not provided, uses getCurrentNetwork()
 */
export async function getCircleStatus(circleId: string, network?: 'testnet' | 'mainnet'): Promise<CircleStatusData | null> {
  const targetNetwork: NetworkType = network || getConfiguredNetworkFromEnv();
  const networkConfig = getNetworkConfig(targetNetwork);
  const rpcUrl = networkConfig.rpcUrl;
  console.log('[CircleStatus] Fetching status for circle:', circleId, 'using RPC:', rpcUrl, 'network:', targetNetwork);
  
  try {
    // Reads only, off JSON-RPC: Sui gRPC then GraphQL for objects and
    // dynamic fields, GraphQL for events (src/lib/reading-sui-client.ts).
    // Any read that fails ends in the catch below and returns null, which
    // the WhatsApp reply turns into a link to the circle page, never a
    // status built from defaults.
    const client = getReadingSuiClient(targetNetwork);

    // Get circle object
    console.log('[CircleStatus] Getting circle object...');
    const objectData = await readObject(
      circleId,
      { showContent: true, showType: true },
      { network: targetNetwork, expectType: circleMoveTypes(targetNetwork) },
    );
    
    console.log('[CircleStatus] Object data received:', objectData.data ? 'found' : 'not found');
    
    if (!objectData.data?.content || !('fields' in objectData.data.content)) {
      console.error('[CircleStatus] Circle not found or invalid:', circleId, 'data:', JSON.stringify(objectData));
      return null;
    }
    
    const fields = objectData.data.content.fields as Record<string, unknown>;
    const adminStr = typeof fields.admin === 'string' ? fields.admin : '';
    console.log('[CircleStatus] Circle fields:', { 
      name: fields.name, 
      admin: adminStr.slice(0, 10), 
      hasRotationOrder: !!fields.rotation_order 
    });
    
    // Get package ID for this circle using the correct network client
    console.log('[CircleStatus] Getting package ID for network:', targetNetwork);
    
    // Instead of using getCirclePackageId which queries wrong network,
    // extract package ID directly from the circle object type
    // Fall back to env variable if extraction fails
    let packageId = networkConfig.packageId;
    
    if (objectData.data?.type) {
      const match = objectData.data.type.match(/^(0x[a-f0-9]+)::/);
      if (match && match[1]) {
        packageId = match[1];
        console.log('[CircleStatus] Extracted package ID from object type:', packageId?.slice(0, 15));
      }
    }
    
    console.log('[CircleStatus] Using package ID:', packageId?.slice(0, 15));
    
    // Get dynamic fields for config
    const dynamicFieldsResult = await client.getDynamicFields({ parentId: circleId });
    console.log('[CircleStatus] Dynamic fields count:', dynamicFieldsResult.data.length);
    
    // Initialize config values
    let contributionAmount = 0;
    let contributionAmountUsd = 0;
    let securityDeposit = 0;
    let securityDepositUsd = 0;
    let cycleLength = 30;
    let cycleDay = 1;
    let payoutDayType = 1; // 0 = day of week (weekly), 1 = day of month (monthly)
    let maxMembers = 10;
    let currencyType = 'USD';
    let custodyWalletId: string | undefined;
    let custodyBalance = 0;
    let securityDepositBalance = 0;
    let contributionBalance = 0;
    
    // Try to get config from dynamic fields
    for (const field of dynamicFieldsResult.data) {
      if (field.objectType && typeof field.objectType === 'string' && field.objectType.includes('::CircleConfig')) {
        if (field.objectId) {
          try {
            const configData = await readObject(
              field.objectId,
              { showContent: true },
              { network: targetNetwork },
            );
            
            if (configData.data?.content && 'fields' in configData.data.content) {
              const outerFields = configData.data.content.fields as { value?: { fields?: Record<string, unknown> } };
              if (outerFields?.value?.fields) {
                const configFields = outerFields.value.fields as Record<string, unknown>;
                if (configFields.contribution_amount) contributionAmount = Number(configFields.contribution_amount) / 1e9;
                if (configFields.contribution_amount_usd) contributionAmountUsd = Number(configFields.contribution_amount_usd) / 100;
                if (configFields.security_deposit) securityDeposit = Number(configFields.security_deposit) / 1e9;
                if (configFields.security_deposit_usd) securityDepositUsd = Number(configFields.security_deposit_usd) / 100;
                if (configFields.cycle_length !== undefined) cycleLength = Number(configFields.cycle_length);
                if (configFields.cycle_day !== undefined) cycleDay = Number(configFields.cycle_day);
                if (configFields.payout_day_type !== undefined) payoutDayType = Number(configFields.payout_day_type);
                if (configFields.max_members !== undefined) maxMembers = Number(configFields.max_members);
              }
            }
          } catch (error) {
            // A config that cannot be read is not the default config: fail
            // the whole status rather than reply with default amounts.
            console.error('Error fetching config object:', error);
            throw error;
          }
        }
      }
    }
    
    // Find the custody wallet the way every page does (custody-wallet-
    // discovery.ts): the wallet_id field and the circle's creation
    // transaction first, the CustodyWalletCreated scan only as a fallback.
    // The scan alone (the newest 100 events, from the one endpoint that
    // serves them) missed every circle outside its window, and the balance
    // lines silently dropped out of the reply.
    let custodyBalanceUnavailable = false;
    try {
      const custodyResolution = await resolveCustodyWalletId({
        client,
        circleId,
        packageId,
        queryEvents: (params) => queryEventsCached(params, { network: targetNetwork }),
      });
      custodyWalletId = custodyResolution?.walletId;
      if (custodyWalletId) {
        console.log('[CircleStatus] Found custody wallet ID:', custodyWalletId.slice(0, 15), 'via', custodyResolution?.source);
      }
    } catch (error) {
      console.error('[CircleStatus] Error resolving custody wallet:', error);
    }
    
    // Fetch custody wallet balance if we have the wallet ID
    if (custodyWalletId) {
      try {
        let mainSuiBalance = 0;
        let dynamicFieldSuiBalance = 0;
        
        // 1. Fetch the CustodyWallet object itself
        const custodyData = await client.getObject({
          id: custodyWalletId,
          options: { showContent: true }
        });
        
        console.log('[CircleStatus] Custody wallet object:', JSON.stringify(custodyData.data?.content, null, 2)?.slice(0, 500));
        
        if (custodyData.data?.content && 'fields' in custodyData.data.content) {
          const wf = custodyData.data.content.fields as Record<string, unknown>;
          
          // Extract the main balance (contributions) - Balance<SUI> is stored as balance.fields.value
          if (wf.balance && typeof wf.balance === 'object' && 'fields' in wf.balance) {
            mainSuiBalance = Number((wf.balance.fields as Record<string, unknown>)?.value || 0) / 1e9;
          } else if (wf.balance) {
            // Handle case where balance might be a direct value
            mainSuiBalance = Number(wf.balance) / 1e9;
          }
          console.log('[CircleStatus] Main balance (contributions):', mainSuiBalance, 'SUI');
        } else {
          // The resolver just validated this wallet, so a reply without its
          // content is a failed read, not an empty wallet.
          throw new Error('custody wallet object came back without content');
        }
        
        // 2. Fetch dynamic fields to find the SUI Coin object (security deposits)
        const dynamicFieldsResult = await client.getDynamicFields({ parentId: custodyWalletId });
        
        for (const field of dynamicFieldsResult.data) {
          if (field.objectType && field.objectType.includes('::coin::Coin<0x2::sui::SUI>')) {
            console.log('[CircleStatus] Found SUI Coin dynamic field:', field.objectId);
            const coinData = await client.getObject({
              id: field.objectId,
              options: { showContent: true }
            });
            if (coinData.data?.content && 'fields' in coinData.data.content) {
              const coinFields = coinData.data.content.fields as Record<string, unknown>;
              if (coinFields.balance) {
                dynamicFieldSuiBalance = Number(coinFields.balance) / 1e9;
                console.log('[CircleStatus] Dynamic field balance (security deposits):', dynamicFieldSuiBalance, 'SUI');
                break; // Assuming only one SUI coin dynamic field for security deposits
              }
            }
          }
        }
        
        // Store separate balances
        contributionBalance = mainSuiBalance;
        securityDepositBalance = dynamicFieldSuiBalance;
        custodyBalance = mainSuiBalance + dynamicFieldSuiBalance;
        console.log('[CircleStatus] Custody balances - Total:', custodyBalance, 'SUI, Contributions:', contributionBalance, 'SUI, Security Deposits:', securityDepositBalance, 'SUI');
      } catch (error) {
        console.error('[CircleStatus] Error fetching custody wallet:', error);
        custodyBalanceUnavailable = true;
      }
    } else {
      // Every circle is created with a custody wallet, so "not found" means
      // every discovery tier failed, not that there is nothing to report.
      console.warn('[CircleStatus] Custody wallet unresolved for circle:', circleId?.slice(0, 15));
      custodyBalanceUnavailable = true;
    }
    
    // Fallback to direct fields
    if (contributionAmount === 0 && fields.contribution_amount) contributionAmount = Number(fields.contribution_amount) / 1e9;
    if (contributionAmountUsd === 0 && fields.contribution_amount_usd) contributionAmountUsd = Number(fields.contribution_amount_usd) / 100;
    if (securityDeposit === 0 && fields.security_deposit) securityDeposit = Number(fields.security_deposit) / 1e9;
    if (securityDepositUsd === 0 && fields.security_deposit_usd) securityDepositUsd = Number(fields.security_deposit_usd) / 100;
    
    // Get creation event for currency type
    try {
      const circleEvents = await queryEventsCached({
        query: { MoveEventType: `${packageId}::njangi_circles::CircleCreated` },
        limit: 50
      }, { network: targetNetwork });
      
      const createEvent = circleEvents.data.find(event => 
        (event.parsedJson as { circle_id?: string })?.circle_id === circleId
      );
      
      if (createEvent?.parsedJson) {
        const eventData = createEvent.parsedJson as { currency_type?: string };
        if (eventData.currency_type) currencyType = eventData.currency_type;
      }
    } catch (error) {
      // Not "USD": the currency could not be read.
      console.error('[CircleStatus] Error fetching the creation event:', error);
      throw error;
    }
    
    // Get members from blockchain
    const memberAddresses = new Set<string>();
    if (typeof fields.admin === 'string') memberAddresses.add(fields.admin);
    
    // Fetch member events as fallback
    try {
      const memberEvents = await queryEventsCached({
        query: { MoveEventType: `${packageId}::njangi_circles::MemberJoined` },
        limit: 100
      }, { network: targetNetwork });
      
      memberEvents.data
        .filter(event => (event.parsedJson as { circle_id?: string })?.circle_id === circleId)
        .forEach(event => {
          const memberAddr = (event.parsedJson as { member?: string })?.member;
          if (memberAddr) memberAddresses.add(memberAddr);
        });
    } catch (error) {
      // A member list without its join events would under-count members.
      console.error('Error fetching member events:', error);
      throw error;
    }
    
    // Get rotation order
    const rotationOrder: string[] = [];
    console.log('[CircleStatus] Raw rotation_order from blockchain:', fields.rotation_order);
    if (fields.rotation_order && Array.isArray(fields.rotation_order)) {
      (fields.rotation_order as string[]).forEach((addr: string) => {
        console.log('[CircleStatus] Processing rotation address:', addr);
        if (addr && addr !== '0x0' && addr !== '0x0000000000000000000000000000000000000000000000000000000000000000') {
          rotationOrder.push(addr);
          // Also add to memberAddresses if not already there
          memberAddresses.add(addr);
        }
      });
    }
    console.log('[CircleStatus] Final rotation order:', rotationOrder);
    console.log('[CircleStatus] Total member addresses:', Array.from(memberAddresses));
    
    // Build members list with positions
    const members = Array.from(memberAddresses).map(address => {
      const position = rotationOrder.indexOf(address);
      return {
        address,
        position: position >= 0 ? position : undefined,
        depositPaid: true, // Simplified - would need more complex check
        isAdmin: address === fields.admin
      };
    });
    
    // Sort by position
    members.sort((a, b) => {
      if (a.position === undefined && b.position === undefined) return 0;
      if (a.position === undefined) return 1;
      if (b.position === undefined) return -1;
      return a.position - b.position;
    });
    
    // Determine current beneficiary using current_position from contract
    // current_position tracks the actual position in rotation (0-indexed)
    const currentCycle = Number(fields.current_cycle || 0);
    const currentPosition = Number(fields.current_position || 0);
    console.log('[CircleStatus] Current cycle:', currentCycle, 'Current position:', currentPosition);
    
    // Use current_position directly to get the beneficiary
    const currentBeneficiary = rotationOrder[currentPosition] || members[currentPosition]?.address;
    // current_position indexes the raw rotation_order, empty seats included.
    const currentRound = circleRoundNumber({
      currentCycle,
      currentPosition,
      rotationOrder: Array.isArray(fields.rotation_order)
        ? (fields.rotation_order as unknown[]).filter((a): a is string => typeof a === 'string')
        : null,
    });
    console.log('[CircleStatus] Current beneficiary at position', currentPosition, ':', currentBeneficiary?.slice(0, 15));
    
    // Upper bound, not a reading. This is contribution_amount x members x
    // cycles — an arithmetic estimate with no on-chain read behind it, and
    // it is delivered to members over WhatsApp. Callers must present it as
    // an estimate; see `totalCollectedIsEstimate` on the return value.
    const totalCollected = contributionAmountUsd * members.length * currentCycle;

    // Field first, activation event only as a fallback — the shared
    // resolver, so this path cannot disagree with the rest of the app.
    //
    // The previous order was inverted: a SUCCESSFUL-but-empty event scan
    // set isActive=false, and only a thrown error fell back to the field.
    // Once CircleActivated aged out of RPC retention, an active circle
    // started telling its members "this circle is not active" over
    // WhatsApp.
    let activationEventFound = false;
    try {
      const activationEvents = await queryEventsCached({
        query: { MoveEventType: `${packageId}::njangi_circles::CircleActivated` },
        limit: 50
      }, { network: targetNetwork });
      activationEventFound = activationEvents.data.some(event =>
        (event.parsedJson as { circle_id?: string })?.circle_id === circleId
      );
    } catch (error) {
      // Scan unavailable; the on-chain field below is authoritative. Without
      // the field the scan was the only source, so its failure is no answer.
      if (typeof fields.is_active !== 'boolean') throw error;
    }
    const lifecycle = resolveCircleLifecycleState(
      {
        is_active: fields.is_active,
        paused_after_cycle: fields.paused_after_cycle,
        current_cycle: fields.current_cycle,
      } as Parameters<typeof resolveCircleLifecycleState>[0],
      { activationEventFound, defaultCurrentCycle: currentCycle },
    );
    const isActive = lifecycle.isActive;

    // "Next Payout" from the current round, never next_payout_time. The
    // round is read only for an active circle not paused between laps; for
    // any other the lifecycle alone answers and the round is not consulted.
    const pausedAfterCycle = lifecycle.isPausedAfterCycle ?? null;
    const nextPayout = nextPayoutView({
      isActive,
      pausedAfterCycle,
      started: circleStartedFromFields(fields),
      round:
        isActive && pausedAfterCycle !== true
          ? await readCurrentRound(targetNetwork, circleId, client)
          : { status: 'none' },
    });

    return {
      name: typeof fields.name === 'string' ? fields.name : 'Unknown Circle',
      admin: typeof fields.admin === 'string' ? fields.admin : '',
      isActive,
      currentCycle,
      currentRound,
      maxMembers,
      currentMembers: members.length,
      contributionAmount,
      contributionAmountUsd,
      securityDeposit,
      securityDepositUsd,
      currencyType,
      cycleLength,
      cycleDay,
      payoutDayType,
      nextPayoutTime: Number(fields.next_payout_time || 0),
      nextPayout,
      members,
      rotationOrder,
      currentBeneficiary,
      totalCollected,
      custodyBalance: custodyBalance > 0 ? custodyBalance : undefined,
      securityDepositBalance: securityDepositBalance > 0 ? securityDepositBalance : undefined,
      contributionBalance: contributionBalance > 0 ? contributionBalance : undefined,
      custodyWalletId,
      custodyBalanceUnavailable
    };
  } catch (error) {
    console.error('[CircleStatus] Error fetching circle status:', {
      circleId,
      error: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined
    });
    return null;
  }
}

/**
 * The status reply's round line. current_cycle counts laps, so it used to
 * print "Round 6" for every round of lap 6; the round is the circle-wide
 * number (round-number.ts), with the lap beside it.
 */
export function formatRoundLine(status: Pick<CircleStatusData, 'currentCycle' | 'currentRound'>): string {
  if (status.currentCycle <= 0) return '*Round:* Not started';
  return status.currentRound !== null
    ? `*Round:* ${status.currentRound} (lap ${status.currentCycle})`
    : `*Lap:* ${status.currentCycle}`;
}

/**
 * The status reply's "Status" word. A circle that is not active has either
 * never started (no lap yet, as the round line reads it) or ran and is no
 * longer running (stopped or closed): "Not started yet" is only the first.
 */
export function formatStatusText(status: Pick<CircleStatusData, 'isActive' | 'currentCycle'>): string {
  if (status.isActive) return 'Active';
  return status.currentCycle <= 0 ? 'Not started yet' : 'Not running';
}

/**
 * The status reply's "Next Payout" line (next-payout.ts), never a date read
 * from next_payout_time. A status built without one says it couldn't check.
 */
export function formatNextPayoutLine(status: Pick<CircleStatusData, 'nextPayout'>): string {
  if (!status.nextPayout) return "• Next Payout: couldn't check right now";
  const { headline, detail } = status.nextPayout;
  return detail ? `• Next Payout: ${headline}\n   ${detail}` : `• Next Payout: ${headline}`;
}

/**
 * Format circle status for WhatsApp message with member names
 */
export async function formatCircleStatusForWhatsAppWithNames(status: CircleStatusData, circleId: string): Promise<string> {
  const shortenAddress = (addr: string) => `${addr.slice(0, 6)}...${addr.slice(-4)}`;
  
  // Look up member names from join requests database. Read in-process:
  // /api/join-requests/lookup-user answers only a signed-in admin or member
  // of the circle, and this server-side caller has no session.
  const memberNames = new Map<string, string>();
  
  try {
    // Fetch names for all members
    for (const member of status.members.slice(0, 10)) {
      try {
        const row = await joinRequestDatabase.getUserByAddress(circleId, member.address);
        if (row?.user_name) {
          memberNames.set(member.address, row.user_name);
        }
      } catch (err) {
        // Silently fail for individual lookups
        console.error('Error looking up member name:', err);
      }
    }
  } catch (error) {
    console.error('Error fetching member names:', error);
  }
  
  // Format currency
  const formatCurrency = (amount: number, currency: string = 'USD') => {
    if (currency === 'USD') return `$${amount.toFixed(2)}`;
    if (currency === 'XAF') return `${amount.toLocaleString()} XAF`;
    if (currency === 'NGN') return `₦${amount.toLocaleString()}`;
    if (currency === 'KES') return `KSh ${amount.toLocaleString()}`;
    if (currency === 'GHS') return `GH₵${amount.toFixed(2)}`;
    if (currency === 'ZAR') return `R${amount.toFixed(2)}`;
    return `${amount.toFixed(2)} ${currency}`;
  };
  
  // Get cycle day suffix
  const getOrdinal = (n: number) => {
    const s = ['th', 'st', 'nd', 'rd'];
    const v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
  };
  
  // Get day of week name (contract uses Monday=0, Tuesday=1, etc.)
  const getDayOfWeek = (day: number) => {
    const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
    return days[day % 7] || 'Unknown';
  };
  
  // Format payout schedule based on type
  const formatPayoutSchedule = () => {
    // cycle_length: 0 = weekly, 1 = monthly, 2 = every 3 months, 3 = every 2 weeks
    if (status.cycleLength === 3) return `${isFullPeriodPace() ? 'Every 2 weeks on' : 'Every'} ${getDayOfWeek(status.cycleDay)}`;
    if (status.cycleLength === 2) return `${getOrdinal(status.cycleDay)} of every third month`;
    const isWeekly = status.cycleLength === 0;
    const isMonthly = status.cycleLength === 1;
    
    if (isWeekly || status.payoutDayType === 0) {
      return `Every ${getDayOfWeek(status.cycleDay)}`;
    } else if (isMonthly || status.payoutDayType === 1) {
      return `${getOrdinal(status.cycleDay)} of each month`;
    } else {
      return `Every ${status.cycleLength} days`;
    }
  };
  
  // Format cycle length display
  const formatCycleLength = () => {
    if (status.cycleLength === 0) return 'Weekly';
    if (status.cycleLength === 1) return 'Monthly';
    if (status.cycleLength === 2) return 'Every 3 months';
    if (status.cycleLength === 3) return 'Every 2 weeks';
    return `${status.cycleLength} days`;
  };
  
  // Build member list with positions and names - SHOW ALL MEMBERS
  console.log('[WhatsApp] Building member list, total members:', status.members.length);
  
  const memberList = status.members
    .map((m, i) => {
      const positionNum = m.position !== undefined ? m.position + 1 : i + 1;
      const isBeneficiary = m.address === status.currentBeneficiary;
      const isAdmin = m.isAdmin;
      const name = memberNames.get(m.address);
      
      let label = `${positionNum}. `;
      if (name) {
        label += `${name} (${shortenAddress(m.address)})`;
      } else {
        label += shortenAddress(m.address);
      }
      
      if (isBeneficiary) label += ' 🎯';
      if (isAdmin) label += ' 👑';
      
      console.log('[WhatsApp] Member line:', label);
      return label;
    })
    .join('\n');
  
  console.log('[WhatsApp] Final member list:', memberList);
  const moreMembers = '';
  
  // Status emoji
  const statusEmoji = status.isActive ? '🟢' : '🟡';
  const statusText = formatStatusText(status);
  
  // Build the message
  const message = `📊 *${status.name}* ${statusEmoji}

*Status:* ${statusText}
${formatRoundLine(status)}

━━━━━━━━━━━━━━━━━━
👥 *Members* (${status.currentMembers}/${status.maxMembers})
━━━━━━━━━━━━━━━━━━
${memberList}${moreMembers}

${status.currentBeneficiary ? `🎯 *Current Beneficiary:*\n   ${shortenAddress(status.currentBeneficiary)}` : ''}

━━━━━━━━━━━━━━━━━━
💰 *Financials*
━━━━━━━━━━━━━━━━━━
• Contribution: ${formatCurrency(status.contributionAmountUsd, status.currencyType)}
• Security Deposit: ${formatCurrency(status.securityDepositUsd, status.currencyType)}
${status.custodyBalance !== undefined ? `
📦 *Custody Wallet:*
• Security Deposits: ${status.securityDepositBalance !== undefined ? status.securityDepositBalance.toFixed(4) : '0'} SUI
• Contributions: ${status.contributionBalance !== undefined ? status.contributionBalance.toFixed(4) : '0'} SUI
• Total: ${status.custodyBalance.toFixed(4)} SUI` : status.custodyBalanceUnavailable ? `
📦 *Custody Wallet:* couldn't check the balance right now` : ''}
${status.totalCollected && status.totalCollected > 0 ? `• Est. Total Collected: ~${formatCurrency(status.totalCollected, status.currencyType)}` : ''}

━━━━━━━━━━━━━━━━━━
📅 *Schedule*
━━━━━━━━━━━━━━━━━━
• Cycle Length: ${formatCycleLength()}
• Payout Day: ${formatPayoutSchedule()}
${formatNextPayoutLine(status)}

🔗 *View Full Details:*
https://njangionchain.com/circle/${circleId}`;

  return message;
}

/**
 * Format circle status for WhatsApp message (synchronous version without member names)
 * Use this when you need a synchronous response or can't await
 */
export function formatCircleStatusForWhatsApp(status: CircleStatusData, circleId: string): string {
  const shortenAddress = (addr: string) => `${addr.slice(0, 6)}...${addr.slice(-4)}`;
  
  // Format currency
  const formatCurrency = (amount: number, currency: string = 'USD') => {
    if (currency === 'USD') return `$${amount.toFixed(2)}`;
    if (currency === 'XAF') return `${amount.toLocaleString()} XAF`;
    if (currency === 'NGN') return `₦${amount.toLocaleString()}`;
    if (currency === 'KES') return `KSh ${amount.toLocaleString()}`;
    if (currency === 'GHS') return `GH₵${amount.toFixed(2)}`;
    if (currency === 'ZAR') return `R${amount.toFixed(2)}`;
    return `${amount.toFixed(2)} ${currency}`;
  };
  
  // Get cycle day suffix
  const getOrdinal = (n: number) => {
    const s = ['th', 'st', 'nd', 'rd'];
    const v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
  };
  
  // Get day of week name (contract uses Monday=0, Tuesday=1, etc.)
  const getDayOfWeek = (day: number) => {
    const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
    return days[day % 7] || 'Unknown';
  };
  
  // Format payout schedule based on type
  const formatPayoutSchedule = () => {
    // cycle_length: 0 = weekly, 1 = monthly, 2 = every 3 months, 3 = every 2 weeks
    if (status.cycleLength === 3) return `${isFullPeriodPace() ? 'Every 2 weeks on' : 'Every'} ${getDayOfWeek(status.cycleDay)}`;
    if (status.cycleLength === 2) return `${getOrdinal(status.cycleDay)} of every third month`;
    const isWeekly = status.cycleLength === 0;
    const isMonthly = status.cycleLength === 1;
    
    if (isWeekly || status.payoutDayType === 0) {
      return `Every ${getDayOfWeek(status.cycleDay)}`;
    } else if (isMonthly || status.payoutDayType === 1) {
      return `${getOrdinal(status.cycleDay)} of each month`;
    } else {
      return `Every ${status.cycleLength} days`;
    }
  };
  
  // Format cycle length display
  const formatCycleLength = () => {
    if (status.cycleLength === 0) return 'Weekly';
    if (status.cycleLength === 1) return 'Monthly';
    if (status.cycleLength === 2) return 'Every 3 months';
    if (status.cycleLength === 3) return 'Every 2 weeks';
    return `${status.cycleLength} days`;
  };
  
  // Build member list with positions (addresses only) - SHOW ALL MEMBERS
  const memberList = status.members
    .map((m, i) => {
      const positionNum = m.position !== undefined ? m.position + 1 : i + 1;
      const isBeneficiary = m.address === status.currentBeneficiary;
      const isAdmin = m.isAdmin;
      let label = `${positionNum}. ${shortenAddress(m.address)}`;
      if (isBeneficiary) label += ' 🎯';
      if (isAdmin) label += ' 👑';
      return label;
    })
    .join('\n');
  
  const moreMembers = '';
  
  // Status emoji
  const statusEmoji = status.isActive ? '🟢' : '🟡';
  const statusText = formatStatusText(status);
  
  // Build the message
  const message = `📊 *${status.name}* ${statusEmoji}

*Status:* ${statusText}
${formatRoundLine(status)}

━━━━━━━━━━━━━━━━━━
👥 *Members* (${status.currentMembers}/${status.maxMembers})
━━━━━━━━━━━━━━━━━━
${memberList}${moreMembers}

${status.currentBeneficiary ? `🎯 *Current Beneficiary:*\n   ${shortenAddress(status.currentBeneficiary)}` : ''}

━━━━━━━━━━━━━━━━━━
💰 *Financials*
━━━━━━━━━━━━━━━━━━
• Contribution: ${formatCurrency(status.contributionAmountUsd, status.currencyType)}
• Security Deposit: ${formatCurrency(status.securityDepositUsd, status.currencyType)}
${status.custodyBalance !== undefined ? `
📦 *Custody Wallet:*
• Security Deposits: ${status.securityDepositBalance !== undefined ? status.securityDepositBalance.toFixed(4) : '0'} SUI
• Contributions: ${status.contributionBalance !== undefined ? status.contributionBalance.toFixed(4) : '0'} SUI
• Total: ${status.custodyBalance.toFixed(4)} SUI` : status.custodyBalanceUnavailable ? `
📦 *Custody Wallet:* couldn't check the balance right now` : ''}
${status.totalCollected && status.totalCollected > 0 ? `• Est. Total Collected: ~${formatCurrency(status.totalCollected, status.currencyType)}` : ''}

━━━━━━━━━━━━━━━━━━
📅 *Schedule*
━━━━━━━━━━━━━━━━━━
• Cycle Length: ${formatCycleLength()}
• Payout Day: ${formatPayoutSchedule()}
${formatNextPayoutLine(status)}

🔗 *View Full Details:*
https://njangionchain.com/circle/${circleId}`;

  return message;
}
