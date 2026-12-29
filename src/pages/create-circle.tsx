import React, { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/router';
import { useAuth } from '../contexts/AuthContext';
import * as Slider from '@radix-ui/react-slider';
import * as Tooltip from '@radix-ui/react-tooltip';
import { priceService } from '../services/price-service';
import { toast } from 'react-hot-toast';
import { copyToClipboard, manualCopyMessage } from '@/lib/copy-to-clipboard';
import { ZkLoginClient, ZkLoginError } from '../services/zkLoginClient';
import {
  DEFAULT_AWAY_PERIOD_FLOOR_DAYS,
  MAX_AWAY_PERIOD_DAYS,
  autoReleaseDelayMsToDays,
  daysToAutoReleaseDelayMs,
  getDefaultAwayPeriodMs,
  getMinimumAutoReleaseDelayMs,
  type AutoReleaseCycleLength,
} from '../lib/auto-release';
import {
  AWAY_PROTECTION_COPY,
  awayPeriodAfterCadenceChange,
  awayPeriodPresets,
  awayPeriodValidationError,
  awayProtectionSteps,
  initialAwayPeriod,
} from '../lib/away-period-form';
import { getCurrentPackageId, getCurrentRpcUrl, getCurrentNetwork, getNetworkConfig } from '../services/network-config';

// Add batch optimization imports
import {
  getSuiClientFromPool,
  batchQueryEvents
} from '../services/circle-service';

// Smart-goal milestones (Premium): sketch editor + preflight gate.
// hasFeaturePreflight comes from the CLIENT-SAFE mirror — value-importing
// src/lib/entitlement-gate.ts from a page drags the Stripe SDK + pg pool
// into the client bundle and breaks the webpack build (see
// entitlement-preflight.ts and the matching note in BillingUpsellModal).
import { hasFeaturePreflight } from '../components/milestones/entitlement-preflight';
import { useTranslation } from '../hooks/useTranslation';
import {
  circleCreatedEventPackageIds,
  resolveNewCircleId,
} from '@/lib/circle-creation-discovery';
import BillingUpsellModal from '../components/BillingUpsellModal';
import LaunchLimitsNotice from '../components/LaunchLimitsNotice';
import {
  goalBehavior,
  goalDateInDays,
  goalDateMs,
  goalErrorMessage,
  goalTerms,
  MAX_GOAL_DAYS,
  openGoalRefusal,
} from '../lib/goal-limits';
import { tryReadLaunchLimits } from '../lib/launch-limits';
import { getAssetRegistryId } from '../lib/v11-circle-tx';
import { moveAbortUserMessage } from '../lib/user-error-messages';
import {
  preflightSanctionsCheck,
  SANCTIONS_BLOCKED_MESSAGE,
} from '../lib/sanctions-preflight';
import { requireComplianceConfigId, isComplianceGateEnabled } from '../lib/compliance-gate';
import GoalPotProgress from '../components/goals/GoalPotProgress';
import { goalDisplayFont } from '../lib/fonts';
import { useZkLoginSigner } from '../hooks/useZkLoginSigner';
import { isGoalPoolsEnabled } from '../config/feature-flags';
import { isFullPeriodPace } from '../config/feature-flags';
import {
  buildOpenGoalPoolTx,
} from '../services/goal-pool-service';
import { isValidSuiAddress } from '@mysten/sui/utils';
import type { NetworkType } from '../services/whatsapp-registry-service';
import {
  MAX_MEMBERS,
  MIN_MEMBERS,
  offeredFrequencies,
  QUICK_START_MEMBERS,
  buildWhatsAppShareUrl,
  clampMembers,
  dayOfMonthHint,
  defaultCycleDay,
  deriveSecurityDeposit,
  isOfferedFrequency,
  payoutCadenceHint,
  payoutSpacingDays,
  MIN_ROUND_WINDOW_DAYS,
  type QuickStartFrequency,
} from '../lib/circle-quick-start';
import { COLLECT_SENTENCE, circleScheduleSummary } from '../lib/circle-schedule-summary';
import { ChevronRight } from 'lucide-react';
import { Screen, StageHeader, Section, Notice, More, Button, buttonClass } from '../components/njangi';
import {
  BottomBar,
  ChoiceCard,
  CirclePreview,
  Question,
  ReviewRow,
  StepProgress,
  SettingBlock,
  Stepper,
  fieldClass,
  settingChipClass,
  settingFieldClass,
  settingHelpClass,
  settingLabelClass,
} from '../components/create/parts';
import { tIn, textLocaleFor } from '../lib/i18n';
import { rememberPostLoginDestination } from '../lib/post-login-redirect';
import { trackFunnel } from '../lib/funnel-events';
import { refreshSuiBalance } from '../lib/wallet';
import {
  canPickSui,
  createCircleCoinsForNetwork,
  DEFAULT_CREATE_CIRCLE_COIN,
  formatCreateCoinAmount,
  settlementAssetForCreate,
  type CreateCircleCoin,
} from '../lib/create-circle-coin';
import {
  formatSuiPriceAge,
  isUsableSuiPrice,
  suiPriceAgeMs,
  type SuiPriceReading,
} from '@/lib/sui-price-reading';
import { amountSymbolWidth, type AmountSymbolWidth } from '@/lib/amount-symbol-width';

// Curated emoji set for giving a Smart Goal pot a bit of personality. The
// chosen emoji is prepended to the on-chain circle name so it travels with the
// goal everywhere it is displayed.
const GOAL_EMOJIS = ['🎯', '🎉', '🏠', '✈️', '🎓', '💍', '🚗', '🍼', '🏥', '🎁', '🌴', '💰', '📱', '🎄', '⚽', '🐐'];

// Get package ID dynamically based on current network
const getPackageId = () => {
  return getCurrentPackageId();
};

// Add supported currencies directly here since they're not in price-service
export interface SupportedCurrency {
  code: string;
  name: string;
  symbol: string;
}

export const SUPPORTED_CURRENCIES: Record<string, SupportedCurrency> = {
  // Western currencies
  USD: { code: 'USD', name: 'US Dollar', symbol: '$' },
  EUR: { code: 'EUR', name: 'Euro', symbol: '€' },
  GBP: { code: 'GBP', name: 'British Pound', symbol: '£' },
  CAD: { code: 'CAD', name: 'Canadian Dollar', symbol: 'CA$' },
  // African currencies
  NGN: { code: 'NGN', name: 'Nigerian Naira', symbol: '₦' },
  ZAR: { code: 'ZAR', name: 'South African Rand', symbol: 'R' },
  GHS: { code: 'GHS', name: 'Ghanaian Cedi', symbol: '₵' },
  KES: { code: 'KES', name: 'Kenyan Shilling', symbol: 'KSh' },
  EGP: { code: 'EGP', name: 'Egyptian Pound', symbol: 'E£' },
  MAD: { code: 'MAD', name: 'Moroccan Dirham', symbol: 'د.م.' },
  XAF: { code: 'XAF', name: 'Central African CFA Franc', symbol: 'CFA' },
};

// Left padding of the amount field, by the width of the symbol drawn inside
// it (src/lib/amount-symbol-width.ts): "$" sits right next to the number.
const AMOUNT_INPUT_PADDING: Record<AmountSymbolWidth, string> = {
  short: 'pl-7',
  medium: 'pl-10',
  long: 'pl-14',
};

// Add currency helper functions
const getSupportedCurrencies = () => ({
  western: [
    SUPPORTED_CURRENCIES.USD,
    SUPPORTED_CURRENCIES.EUR,
    SUPPORTED_CURRENCIES.GBP,
    SUPPORTED_CURRENCIES.CAD,
  ],
  african: [
    SUPPORTED_CURRENCIES.XAF, // Central African CFA Franc
    SUPPORTED_CURRENCIES.EGP, // Egyptian Pound
    SUPPORTED_CURRENCIES.GHS, // Ghanaian Cedi
    SUPPORTED_CURRENCIES.KES, // Kenyan Shilling
    SUPPORTED_CURRENCIES.MAD, // Moroccan Dirham
    SUPPORTED_CURRENCIES.NGN, // Nigerian Naira
    SUPPORTED_CURRENCIES.ZAR, // South African Rand
  ]
});

const formatCurrency = (amount: number, currencyCode: string): string => {
  const currency = SUPPORTED_CURRENCIES[currencyCode];
  if (!currency) return `${amount.toFixed(2)} ${currencyCode}`;
  
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: currencyCode,
      // "$20" or "$0.50", never "$0.5".
      minimumFractionDigits: Number.isInteger(Math.round(amount * 100) / 100) ? 0 : 2,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    // Fallback for unsupported locales
    return `${currency.symbol}${amount.toFixed(2)}`;
  }
};

type CycleType = 'rotational' | 'smart-goal';
type CycleLength = AutoReleaseCycleLength;
type WeekDay = 'monday' | 'tuesday' | 'wednesday' | 'thursday' | 'friday' | 'saturday' | 'sunday';

interface CircleFormData {
  name: string;
  selectedCurrency: string; // NEW: Selected currency code (e.g., 'USD', 'NGN')
  contributionAmount: number; // SUI amount
  contributionAmountUSD: number; // NEW: USD amount (deprecated, will be replaced by selectedCurrency amount)
  contributionAmountLocal: number; // NEW: Amount in selected currency
  cycleLength: CycleLength;
  cycleDay: number | WeekDay;
  cycleType: CycleType;
  numberOfMembers: number;
  securityDeposit: number; // SUI amount
  securityDepositUSD: number; // NEW: USD amount (deprecated, will be replaced by selectedCurrency amount)
  securityDepositLocal: number; // NEW: Amount in selected currency
  /**
   * The coin members pay in, pinned at creation (create-circle-coin.ts).
   * Optional so a form saved before this choice existed restores as USDC.
   */
  settlementAsset?: CreateCircleCoin;
  autoReleaseDelayMs: number;
  smartGoal?: {
    goalType: 'amount' | 'date';
    targetAmount?: number;
    targetAmountUSD?: number; // NEW: USD amount (deprecated)
    targetAmountLocal?: number; // NEW: Amount in selected currency
    targetDate?: string;
    byDate?: string; // amount goals: "reach it by this date"
    byDateBehavior?: 'release' | 'refund'; // what happens at byDate if target unmet
    verificationRequired: boolean;
  };
  /**
   * Frontend-only. The group is already part-way through its rotation and
   * will record where it stands before activating. Nothing about the
   * created circle differs — the history is declared afterwards, once the
   * roster and payout order exist — so this only steers the wizard.
   */
  isMigrating?: boolean;
  goalEmoji?: string; // Frontend-only: prepended to name for smart-goal circles
  goalBeneficiary?: string; // Frontend-only: smart-goal pool beneficiary (blank = creator)
}

// Contract member limits come from src/lib/circle-quick-start.ts (MIN_MEMBERS /
// MAX_MEMBERS) so the one-screen defaults and this validation cannot drift.

// Type conversion maps for contract interaction
const CYCLE_LENGTH_MAP = {
  weekly: 0,
  'bi-weekly': 3,
  monthly: 1,
  quarterly: 2,
} as const;

// Shown whenever the goal-pool path is reached while
// NEXT_PUBLIC_GOAL_POOLS_ENABLED is off (src/config/feature-flags.ts).
const GOAL_POOLS_DISABLED_MESSAGE =
  'Shared goals are not available yet. Create a rotating circle instead.';

const CYCLE_TYPE_MAP = {
  rotational: 0,
  'smart-goal': 1,
} as const;

// Every circle is created with the fixed rotation style. The contract still
// takes the byte (create_circle_with_asset) and stores it, but nothing on
// chain reads it: the payout order comes from the rotation order alone, and
// bidding for a turn was retired in v11. The create form used to offer an
// "Auction-based" style that did nothing; a draft saved with it still
// restores, and the field is simply never read.
const FIXED_ROTATION_STYLE = 0;

const GOAL_TYPE_MAP = {
  amount: 0,
  date: 1,
} as const;

const WEEKDAY_MAP = {
  monday: 0,
  tuesday: 1,
  wednesday: 2,
  thursday: 3,
  friday: 4,
  saturday: 5,
  sunday: 6,
} as const;

// Validation function for form data
const validateFormData = (
  formData: CircleFormData,
): string[] => {
  const errors: string[] = [];
  const isSmartGoal = formData.cycleType === 'smart-goal';

  if (!formData.name) {
    errors.push(isSmartGoal ? 'Goal description is required' : 'Circle name is required');
  }

  if (isSmartGoal) {
    // Smart-goal pools accept flexible contributions toward a shared target —
    // no per-member contribution, no member count, no security deposit. They
    // only need a goal configured and (optionally) a valid beneficiary.
    const terms = goalTerms(formData.smartGoal);
    if ('errors' in terms) errors.push(...terms.errors);
    const ben = (formData.goalBeneficiary || '').trim();
    if (ben && !isValidSuiAddress(ben)) {
      errors.push('Beneficiary must be a valid Sui address (or leave it blank to receive the pot yourself)');
    }
    return errors;
  }

  if (formData.contributionAmount <= 0) {
    errors.push('Contribution amount must be greater than 0');
  } else if (Math.floor(formData.contributionAmountUSD * 100) <= 0) {
    // The contract asserts contribution_amount_usd > 0 (cents). A sub-cent
    // contribution passes the SUI check above but would abort on-chain.
    errors.push('Contribution amount is too small');
  }

  if (formData.numberOfMembers < MIN_MEMBERS || formData.numberOfMembers > MAX_MEMBERS) {
    errors.push(`Number of members must be between ${MIN_MEMBERS} and ${MAX_MEMBERS}`);
  }

  // --- Rotational-only validation (cadence + security deposit + recovery) ---
  if (formData.securityDeposit < formData.contributionAmount / 2) {
    errors.push('Security deposit must be at least 50% of contribution amount');
  }

  // Validate cycle day selection
  if (formData.cycleLength === 'weekly' || formData.cycleLength === 'bi-weekly') {
    // For weekly cycles, cycleDay should be a weekday string
    if (typeof formData.cycleDay !== 'string' || !['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].includes(formData.cycleDay)) {
      errors.push('Please select a day of the week');
    }
  } else {
    // For monthly/quarterly cycles, cycleDay should be a valid day number (1-28)
    if (typeof formData.cycleDay !== 'number' || formData.cycleDay < 1 || formData.cycleDay > 28) {
      errors.push('Please select a valid day of the month (1-28)');
    }
  }

  const awayPeriodError = awayPeriodValidationError(formData);
  if (awayPeriodError) {
    errors.push(awayPeriodError);
  }

  return errors;
};

// Function to prepare form data for contract
const prepareCircleCreationData = (formData: CircleFormData) => {
  const isSmartGoal = formData.cycleType === 'smart-goal';

  // Convert cycle length to contract format. Smart-goal pools have no
  // member-facing cadence, but the contract still requires a valid schedule, so
  // we anchor them to a silent monthly cadence (drives the "your turn" nudges).
  const cycle_length = isSmartGoal ? CYCLE_LENGTH_MAP['monthly'] : CYCLE_LENGTH_MAP[formData.cycleLength];

  // Convert cycle day to contract format
  const cycle_day = isSmartGoal
    ? 1
    : typeof formData.cycleDay === 'string'
      ? WEEKDAY_MAP[formData.cycleDay as WeekDay]
      : formData.cycleDay;

  // Convert circle type to contract format
  const circle_type = CYCLE_TYPE_MAP[formData.cycleType];
  
  // Convert goal type to Option<u8>
  const goal_type = formData.smartGoal 
    ? { some: GOAL_TYPE_MAP[formData.smartGoal.goalType] }
    : { none: null };
    
  // Convert target amount to Option<u64> (in MIST)
  const target_amount = formData.smartGoal?.goalType === 'amount' && formData.smartGoal.targetAmount
    ? { some: BigInt(Math.round(formData.smartGoal.targetAmount * 1e9)) }
    : { none: null };

  // Store the local currency values (converted to cents) - This is the primary value for the contract
  // IMPORTANT: The contract expects local currency values in cents (2 decimal places)
  // For example, $0.20 = 20 cents, ₦100.50 = 10050 kobo cents
  const contribution_amount_local = Math.floor(formData.contributionAmountLocal * 100);
  // Goal pools still rotate on-chain (the milestone layer is observational), so
  // the contract requires the standard 50% refundable commitment deposit. We
  // auto-derive it from the contribution instead of asking the organizer to set
  // it, rather than sending 0 (which the contract rejects).
  const security_deposit_local = isSmartGoal
    ? Math.ceil(contribution_amount_local / 2)
    : Math.floor(formData.securityDepositLocal * 100);
  const target_amount_local = formData.smartGoal?.goalType === 'amount' && formData.smartGoal?.targetAmountLocal
    ? Math.floor(formData.smartGoal.targetAmountLocal * 100)
    : 0;
    
  // IMPORTANT: Also include USD equivalent values for contract validation
  // The contract uses these USD values for internal calculations and validation
  const contribution_amount_usd = Math.floor(formData.contributionAmountUSD * 100);
  const security_deposit_usd = isSmartGoal
    ? Math.max(1, Math.ceil(contribution_amount_usd / 2))
    : Math.floor(formData.securityDepositUSD * 100);
  const target_amount_usd = formData.smartGoal?.goalType === 'amount' && formData.smartGoal?.targetAmountUSD
    ? Math.floor(formData.smartGoal.targetAmountUSD * 100)
    : 0;
    
  // Convert target date to Option<u64> (Unix timestamp in seconds)
  const target_date = formData.smartGoal?.goalType === 'date' && formData.smartGoal.targetDate
    ? { some: BigInt(Math.round(new Date(formData.smartGoal.targetDate).getTime() / 1000)) }
    : { none: null };

  // Calculate SUI amounts based on local currency values and current SUI price
  // IMPORTANT: These values are proper SUI amounts with 9 decimals (MIST)
  // Use the already-converted SUI amounts from formData which were calculated via proper currency conversion
  const contribution_amount = BigInt(Math.round(formData.contributionAmount * 1e9));

  // Calculate security deposit. Goal pools auto-derive the 50% commitment
  // deposit from the contribution (must be > 0 on-chain).
  const sgDepositMist = contribution_amount / BigInt(2);
  const security_deposit = isSmartGoal
    ? (sgDepositMist > BigInt(0) ? sgDepositMist : BigInt(1))
    : BigInt(Math.round(formData.securityDeposit * 1e9));

  // Penalties are never enforced: both builders send NO_PENALTY_RULES and never
  // read this value (zklogin-tx-builders.ts). CircleData still requires the field.
  const penalty_rules: boolean[] = [false, false]; // NJA-3334: same for every circle

  // Prepend the chosen emoji so it travels with the goal name everywhere. Falls
  // back to the same 🎯 default the picker shows, so the persisted name always
  // matches the preview the organizer saw.
  const display_name = isSmartGoal
    ? `${formData.goalEmoji || '🎯'} ${formData.name}`.trim()
    : formData.name;

  return {
    name: display_name,
    contribution_amount,
    currency_type: formData.selectedCurrency,
    contribution_amount_local,
    contribution_amount_usd,
    security_deposit,
    security_deposit_local,
    security_deposit_usd,
    cycle_length,
    cycle_day,
    circle_type,
    max_members: formData.numberOfMembers,
    rotation_style: FIXED_ROTATION_STYLE,
    penalty_rules,
    goal_type,
    target_amount,
    target_amount_local,
    target_amount_usd,
    target_date,
    verification_required: isSmartGoal ? false : (formData.smartGoal?.verificationRequired || false),
    auto_release_enabled: !isSmartGoal,
    auto_release_delay_ms: isSmartGoal ? 0 : formData.autoReleaseDelayMs,
    next_in_command: null,
    // Pinned by create_circle_with_asset: USDC at the peg, or the SUI
    // amounts above (priced at today's rate). The manage page cannot change
    // it afterwards.
    settlement_asset: isSmartGoal ? DEFAULT_CREATE_CIRCLE_COIN : settlementAssetForCreate(formData.settlementAsset),
  };
};

interface InviteMember {
  type: 'email' | 'phone';
  value: string;
  status: 'pending' | 'sent' | 'error';
}

export default function CreateCircle() {
  const router = useRouter();
  const { isAuthenticated, isLoading: authLoading, account, userAddress } = useAuth();
  const { isReady: signerReady, signAndExecute: signGoalPool } = useZkLoginSigner();
  const { t, locale } = useTranslation();
  // A saved form with a cadence that is not offered was moved to the nearest
  // one ("Every 2 weeks" to weekly; "Every 3 months" to monthly once a round
  // lasts a full period); say so until the organizer picks a cadence.
  const [biweeklyDraftMoved, setBiweeklyDraftMoved] = useState(false);
  const fullPeriodPace = isFullPeriodPace();
  const draftMovedKey = fullPeriodPace ? 'create.frequencyQuarterlyRetired' : 'create.frequencyBiweeklyRetired';
  // Goal pools have their own switch (feature-flags.ts). While off: the "saving toward one goal" door
  // and its upsell modal are not rendered, state is pinned to 'rotational'
  // (restored drafts included), and submit refuses the goal-pool path even
  // if state somehow holds 'smart-goal'. Existing pools stay readable on
  // /pool/<id> and the dashboard; only creation is gated.
  const goalPoolsEnabled = isGoalPoolsEnabled();
  // Two screens: 0 = set up (one form), 1 = invite (the circle exists).
  const [currentStep, setCurrentStep] = useState(0);
  // Set-up is asked one question at a time. This is only which question is on
  // screen: every answer lives in formData, and nothing is sent until the
  // review's "Create circle" runs handleSubmit.
  const [wizardIndex, setWizardIndex] = useState(0);
  const [stepHint, setStepHint] = useState<string | null>(null);
  // A review line was tapped: the next Continue goes back to the review.
  const [returnToReview, setReturnToReview] = useState(false);
  // Why the number of people was changed for the organizer, when it was.
  const [membersNote, setMembersNote] = useState<string | null>(null);
  // What was last typed in the amount field: a typed 0 leaves the field
  // empty again, so the field itself cannot tell 0 from nothing.
  const amountTypedRef = useRef('');
  // When the people field last corrected itself on losing focus.
  const membersCorrectedAtRef = useRef(0);
  const questionRef = useRef<HTMLHeadingElement>(null);
  const problemsRef = useRef<HTMLDivElement>(null);
  const [useCustomDeposit, setUseCustomDeposit] = useState(false);
  // "More settings" reveals the controls the quick path derives for you.
  const [showMoreSettings, setShowMoreSettings] = useState(false);
  // Once the organizer edits the deposit by hand, stop deriving it from the
  // contribution — their number wins.
  const [depositOverridden, setDepositOverridden] = useState(false);
  // Submit is disabled while the creation transaction is in flight; before
  // this there was no pending state and a double-click could mean two circles.
  const [isCreating, setIsCreating] = useState(false);
  // Testnet only: a fresh account has nothing to pay its first transaction
  // with. Surfaced above the submit button rather than as a raw RPC error.
  const [needsTestnetFunds, setNeedsTestnetFunds] = useState(false);
  // Invite screen: the link resolves on entry; this flags a failed attempt.
  const [linkResolveFailed, setLinkResolveFailed] = useState(false);
  const [formData, setFormData] = useState<CircleFormData>({
    name: '',
    selectedCurrency: 'USD',
    contributionAmount: 0,
    contributionAmountUSD: 0,
    contributionAmountLocal: 0,
    cycleLength: 'monthly',
    cycleDay: 1, // Default to 1st of month/Monday
    cycleType: 'rotational', // Default to rotational
    numberOfMembers: QUICK_START_MEMBERS,
    securityDeposit: 0,
    securityDepositUSD: 0,
    securityDepositLocal: 0,
    settlementAsset: DEFAULT_CREATE_CIRCLE_COIN,
    // Every circle has the away protection (src/lib/away-period-form.ts).
    ...initialAwayPeriod('monthly'),
  });
  const [suiPrice, setSuiPrice] = useState<number | null>(null); // Changed to allow null
  // Where suiPrice came from (sui-price-reading.ts). isPriceAvailable is
  // the pinning question: a quote, live or at most six hours old — never
  // the hardcoded fallback the price service hands out when every source
  // is down. A SUI circle pins its SUI amount for life, so it needs a quote;
  // a USDC circle pins its dollar amount and only shows SUI as a sidecar.
  const [suiPriceReading, setSuiPriceReading] = useState<SuiPriceReading | null>(null);
  const [isPriceAvailable, setIsPriceAvailable] = useState(false);
  const [inviteMembers, setInviteMembers] = useState<InviteMember[]>([]);
  const [inviteInput, setInviteInput] = useState('');
  const [inviteType, setInviteType] = useState<'email' | 'phone'>('email');
  const [inviteLink, setInviteLink] = useState('');
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [createdCircleId, setCreatedCircleId] = useState<string | null>(null);
  // The creation transaction names the circle exactly; the event scan below
  // only guesses at it. Keep the digest so we can ask the cheap question first.
  const [createdCircleDigest, setCreatedCircleDigest] = useState<string | null>(null);
  // The on-chain name and submit time of that creation: without a digest they
  // are the only way to tell its event from the admin's earlier circles.
  const [createdCircleRequest, setCreatedCircleRequest] = useState<{ name: string; submittedAtMs: number } | null>(null);
  const [showSmartGoalUpsell, setShowSmartGoalUpsell] = useState(false);
  const [checkingSmartGoalAccess, setCheckingSmartGoalAccess] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);

  useEffect(() => {
    const fetchPrice = async () => {
      const price = await priceService.getSUIPrice();
      const reading = priceService.getPriceReading();
      setSuiPrice(price);
      setSuiPriceReading(reading);
      setIsPriceAvailable(isUsableSuiPrice(reading));
    };

    fetchPrice();
    // Refresh price every minute
    const interval = setInterval(fetchPrice, 60000);

    return () => clearInterval(interval);
  }, []);

  // Update conversion helpers to use selected currency with dynamic increments
  const getCurrencyIncrement = (currency: string): number => {
    // Set appropriate increments based on currency value
    const incrementMap: Record<string, number> = {
      // Western currencies - smaller increments
      USD: 20,
      EUR: 20,
      GBP: 15,
      CAD: 25,
      // African currencies - larger increments to be meaningful
      NGN: 10000,   // ₦10,000 (~$6.25)
      ZAR: 300,     // R300 (~$16)
      GHS: 250,     // ₵250 (~$21)
      KES: 2500,    // KSh2,500 (~$19)
      EGP: 500,     // ج.م500 (~$16)
      MAD: 200,     // DH200 (~$20)
      XAF: 12000,   // 12,000 FCFA (~$20)
    };
    return incrementMap[currency] || 20;
  };

  // Upper end of the security-deposit slider, derived from the circle's own
  // contribution rather than a per-currency table: DEPOSIT_SLIDER_CONTRIBUTIONS
  // contributions, so the half-contribution default (deriveSecurityDeposit)
  // always sits inside the range and can be raised, widened to the current
  // deposit so an amount set through "Custom Amount" stays on the track.
  // Without a positive, finite contribution (or with a deposit that is not a
  // finite number) there is no range to derive: returns null and the slider
  // renders disabled instead of falling back to a fixed figure.
  const depositSliderMax = (contributionLocal: number, depositLocal: number): number | null => {
    const DEPOSIT_SLIDER_CONTRIBUTIONS = 2;
    if (!Number.isFinite(contributionLocal) || contributionLocal <= 0) return null;
    if (!Number.isFinite(depositLocal)) return null;
    return Math.max(DEPOSIT_SLIDER_CONTRIBUTIONS * contributionLocal, depositLocal);
  };

  const snapToCurrencyIncrement = (localAmount: number, currency: string, forceSnap: boolean = false) => {
    const increment = getCurrencyIncrement(currency);
    if (forceSnap) {
      return Math.round(localAmount / increment) * increment;
    }
    return localAmount; // Allow any value for testnet testing
  };

  // Converts with whatever price the service has, the fallback included: a
  // USDC circle needs the SUI sidecar only to pass validation and never pins
  // it, and a SUI circle cannot be submitted (nor SUI picked) until the
  // price is a usable quote — by which time the effect below has
  // re-converted every amount at that quote.
  const convertLocalToSUI = async (localAmount: number) => {
    return await priceService.convertCurrencyToSUI(localAmount, formData.selectedCurrency);
  };

  // The coin the organizer picked, pinned when the circle is created.
  // The coins on offer are a launch decision per network (USDC only on
  // mainnet); a draft that names a coin this network lacks settles in USDC.
  const coinChoices = createCircleCoinsForNetwork(getCurrentNetwork());
  const circleCoin = settlementAssetForCreate(formData.settlementAsset, getCurrentNetwork());

  // How old a usable-but-not-live quote is, so a SUI circle's organizer sees
  // that "today's price" is the last one seen; null while the quote is live.
  const suiPriceStaleAge =
    suiPriceReading && suiPriceReading.stale && isUsableSuiPrice(suiPriceReading)
      ? suiPriceAgeMs(suiPriceReading)
      : null;

  // An amount in the selected currency and in the coin members pay: the
  // whole USDC cents the contract stores, or the SUI amount priced here at
  // today's rate (create-circle-coin.ts).
  const CoinAmountDisplay = ({ usd, sui, local, className = "" }: { usd: number; sui: number; local: number; className?: string }) => {
    const currencyInfo = SUPPORTED_CURRENCIES[formData.selectedCurrency];
    const symbol = currencyInfo?.symbol || formData.selectedCurrency;

    return (
      <Tooltip.Provider>
        <Tooltip.Root>
          <Tooltip.Trigger asChild>
            <span className={`cursor-help ${className}`}>
              {symbol} {local.toFixed(2)}{' '}
              <span className="text-[#667085]">(≈ {formatCreateCoinAmount({ coin: circleCoin, usd, sui })})</span>
            </span>
          </Tooltip.Trigger>
          <Tooltip.Portal>
            <Tooltip.Content
              className="rounded-xl border border-[#d9d0c4] bg-[#1d2533] px-3 py-2 text-sm text-white shadow-[0_18px_48px_-24px_rgba(15,23,42,0.55)]"
              sideOffset={5}
            >
              <div className="space-y-1">
                <p>
                  {circleCoin === 'SUI'
                    ? `Members pay in SUI: ${formatCreateCoinAmount({ coin: 'SUI', usd, sui })}, set at today's price.`
                    : 'Members pay in USDC, a US-dollar coin (1 USDC ≈ US$1).'}
                </p>
                <p className="text-xs text-white/70">{t('create.coinFixed')}</p>
                <p className="text-xs text-[#b9c8dd]">Currency: {formData.selectedCurrency}</p>
              </div>
              <Tooltip.Arrow className="fill-[#1d2533]" />
            </Tooltip.Content>
          </Tooltip.Portal>
        </Tooltip.Root>
      </Tooltip.Provider>
    );
  };

  React.useEffect(() => {
    // Wait for the session to hydrate before deciding anybody is signed out.
    // Without this, a hard load of /create-circle bounces every signed-in
    // organiser: isAuthenticated is false on the first render, this pushed
    // them to '/', and '/' pushes an authenticated user straight to
    // /dashboard — so a bookmark or a pasted link silently never opened the
    // page. `replace` rather than `push` so a genuinely signed-out visitor
    // does not land back here with the Back button.
    if (authLoading) {
      return;
    }

    if (!isAuthenticated) {
      router.replace('/');
    }
  }, [authLoading, isAuthenticated, router]);

  // Add effect to update SUI price when currency changes
  useEffect(() => {
    const fetchPriceForCurrency = async () => {
      const price = await priceService.getSUIPrice();
      const reading = priceService.getPriceReading();
      setSuiPrice(price);
      setSuiPriceReading(reading);
      setIsPriceAvailable(isUsableSuiPrice(reading));
    };

    fetchPriceForCurrency();
    // Refresh price every minute for the selected currency
    const interval = setInterval(fetchPriceForCurrency, 60000);

    return () => clearInterval(interval);
  }, [formData.selectedCurrency]);

  // The amount can now be typed BEFORE the currency is picked (they sit on
  // the same screen), so a currency switch re-converts what is already there.
  // A new SUI price re-converts too: the SUI amounts are what a SUI circle
  // pins, so they must follow the quote in hand at submit time, not the
  // number (possibly the fallback) that was current when the amount was
  // typed. An overridden deposit is re-converted on its own.
  useEffect(() => {
    if (formData.contributionAmountLocal > 0) {
      void handleLocalInputChange('contributionAmountLocal', formData.contributionAmountLocal);
    }
    if (depositOverridden && formData.securityDepositLocal > 0) {
      void handleLocalInputChange('securityDepositLocal', formData.securityDepositLocal);
    }
    // Re-run on currency or price change only; the converter reads the current amounts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formData.selectedCurrency, suiPrice]);

  const handleInputChange = (name: keyof Omit<CircleFormData, 'penaltyRules'>, value: string | number) => {
    setFormData(prev => ({
      ...prev,
      [name]: value,
    }));
  };

  // New function to handle local currency amount changes and calculate SUI
  const handleLocalInputChange = async (field: 'contributionAmountLocal' | 'securityDepositLocal', value: number) => {
    const snappedValue = snapToCurrencyIncrement(value, formData.selectedCurrency);
    const suiValue = await convertLocalToSUI(snappedValue);
    
    // Convert to USD for contract storage
    let usdValue = snappedValue;
    if (formData.selectedCurrency !== 'USD') {
      try {
        usdValue = await priceService.convertToUSD(snappedValue, formData.selectedCurrency);
      } catch (error) {
        console.error('Error converting to USD:', error);
        // Fallback: use local value if conversion fails
        usdValue = snappedValue;
      }
    }
    
    if (field === 'contributionAmountLocal') {
      // The security deposit follows the contribution at exactly half (the
      // contract minimum, njangi_core::min_security_deposit) until the
      // organizer overrides it under "More settings". Local and USD halves
      // round UP to the cent; the SUI half is exact so the client-side
      // `deposit >= contribution / 2` check can never lose to rounding.
      const derived = depositOverridden
        ? {}
        : {
            securityDepositLocal: deriveSecurityDeposit(snappedValue),
            securityDepositUSD: deriveSecurityDeposit(usdValue),
            securityDeposit: suiValue / 2,
          };
      setFormData(prev => ({
        ...prev,
        contributionAmountLocal: snappedValue,
        contributionAmountUSD: usdValue, // Proper USD conversion
        contributionAmount: suiValue,
        ...derived,
      }));
    } else {
      setFormData(prev => ({
        ...prev,
        securityDepositLocal: snappedValue,
        securityDepositUSD: usdValue, // Proper USD conversion
        securityDeposit: suiValue
      }));
    }
  };

  // Cadence change resets the day-of-cycle to the matching kind (weekday vs
  // day-of-month) and keeps any liveness delay legal for the new cadence.
  const handleCycleLengthChange = (value: QuickStartFrequency) => {
    setBiweeklyDraftMoved(false);
    setFormData((prev) => ({
      ...prev,
      cycleLength: value,
      cycleDay: defaultCycleDay(value),
      autoReleaseDelayMs: awayPeriodAfterCadenceChange(prev, value),
    }));
  };

  // Monthly and quarterly: when rounds fall due and how long a full turn
  // takes, from the member count and the day (circle-quick-start.ts).
  const cycleDayOfMonth = typeof formData.cycleDay === 'number' ? formData.cycleDay : 1;
  const cadenceHint = payoutCadenceHint(
    formData.cycleLength,
    formData.numberOfMembers,
    cycleDayOfMonth,
    textLocaleFor('create.frequencyHint.monthly', locale),
  );
  const cadenceHintText = cadenceHint ? t(cadenceHint.key, cadenceHint.vars) : null;
  // The members field is clamped to the contract range when it loses focus;
  // the tooltip uses that count meanwhile.
  const dayHint = dayOfMonthHint(
    formData.cycleLength,
    clampMembers(formData.numberOfMembers),
    textLocaleFor('create.dayOfMonthHint', locale),
  );
  const dayOfMonthHintText = dayHint ? t(dayHint.key, dayHint.vars) : null;

  // The two other kinds of circle are doors off the setup screen, not a step
  // in front of it.
  const toggleMigrating = () => {
    setFormData((prev) => ({
      ...prev,
      cycleType: 'rotational',
      smartGoal: undefined,
      isMigrating: !prev.isMigrating,
    }));
  };

  const chooseRotational = () => {
    // Drop any smart-goal config so a rotational circle never ships a
    // goal_type on chain.
    setFormData((prev) => ({ ...prev, cycleType: 'rotational', smartGoal: undefined }));
  };

  const chooseSmartGoal = () => {
    if (!goalPoolsEnabled) {
      toast.error(GOAL_POOLS_DISABLED_MESSAGE);
      return;
    }
    if (checkingSmartGoalAccess) return;
    setCheckingSmartGoalAccess(true);
    hasFeaturePreflight('smartGoals')
      .then((entitled) => {
        if (!entitled) {
          setShowSmartGoalUpsell(true);
          return;
        }
        setFormData((prev) => ({
          ...prev,
          cycleType: 'smart-goal',
          isMigrating: false,
          // Initialize the goal config to match the visual default of the
          // Smart Goal Settings select ('amount'). Without this, accepting
          // the default and submitting would send goal_type: none on chain
          // and permanently lock out milestones (create_circle_milestones
          // aborts with E_GOAL_NOT_CONFIGURED).
          smartGoal: prev.smartGoal ?? {
            goalType: 'amount',
            verificationRequired: false,
          },
        }));
      })
      .finally(() => setCheckingSmartGoalAccess(false));
  };

  const defaultAwayPeriodDays = autoReleaseDelayMsToDays(getDefaultAwayPeriodMs(formData.cycleLength));
  const selectedAutoReleaseDelayDays = autoReleaseDelayMsToDays(formData.autoReleaseDelayMs);
  const autoReleasePresetOptions = awayPeriodPresets(formData.cycleLength);

  // --- Smart-goal pot preview (derived from current form values) ---
  const sgCurrencySymbol = SUPPORTED_CURRENCIES[formData.selectedCurrency]?.symbol || formData.selectedCurrency;
  const sgGoalType = formData.smartGoal?.goalType || 'amount';
  const sgTargetLocal = formData.smartGoal?.targetAmountLocal || 0;
  const sgTargetDateMs = goalDateMs(formData.smartGoal?.targetDate);
  const sgTargetDateObj = Number.isNaN(sgTargetDateMs) ? null : new Date(sgTargetDateMs);
  const sgDaysToDate = sgTargetDateObj ? Math.max(0, Math.ceil((sgTargetDateObj.getTime() - Date.now()) / (24 * 3600 * 1000))) : null;
  const formatLocalAmount = (n: number) => `${sgCurrencySymbol}${Math.round(n).toLocaleString()}`;

  const handleAutoReleaseDelayDaysChange = (rawValue: string) => {
    const parsedValue = Number(rawValue);
    setFormData((prev) => ({
      ...prev,
      autoReleaseDelayMs:
        Number.isFinite(parsedValue) && parsedValue > 0
          ? daysToAutoReleaseDelayMs(parsedValue)
          : 0,
    }));
  };

  // Smart-goal creation now mints a non-rotating GoalPool (no deposit, no
  // rotation, flexible contributions). Settled in USDC, so a dollar target
  // needs no price and stays what it says.
  const handleCreateGoalPool = async () => {
    if (!goalPoolsEnabled) {
      toast.error(GOAL_POOLS_DISABLED_MESSAGE);
      return;
    }
    if (!signerReady || !userAddress) {
      setError('Please sign in again to create your shared goal.');
      return;
    }
    const terms = goalTerms(formData.smartGoal);
    if ('errors' in terms) {
      setValidationErrors(terms.errors);
      return;
    }

    const beneficiary = (formData.goalBeneficiary || '').trim() || userAddress;
    const name = formData.goalEmoji ? `${formData.goalEmoji} ${formData.name}`.trim() : formData.name;
    const network = getCurrentNetwork() as NetworkType;

    const coinType = getNetworkConfig(network).coinTypes.USDC;

    // Launch limits, in plain words before anyone signs (the contract enforces them).
    const registryId = getAssetRegistryId(network);
    if (registryId) {
      const read = (account: string) => tryReadLaunchLimits({ registryId, account, coinType, network });
      const [organizer, receiver] = await Promise.all([read(userAddress), read(beneficiary)]);
      const refusal = openGoalRefusal({ organizer, beneficiary: receiver, targetAmount: terms.targetAmount });
      if (refusal) {
        setError(refusal);
        return;
      }
    }

    // Goal pools sign client-side (straight to RPC), so the server choke
    // points never see this flow — courtesy OFAC preflight; the server
    // screens stay authoritative (docs/sanctions-program.md).
    if (userAddress && (await preflightSanctionsCheck(userAddress))) {
      setError(SANCTIONS_BLOCKED_MESSAGE);
      return;
    }

    // Compliance gating is an ops lever, not a user control: it is OFF
    // unless NEXT_PUBLIC_COMPLIANCE_GATE_ENABLED is set (a corridor that
    // demands KYC). Gated pools take the shared ComplianceConfig as an
    // on-chain argument — resolve it up front, same flow as the rotational
    // escrow. No user-facing toggle: for the CEX/DEX-funded, no-KYC launch,
    // users never see a verification requirement
    // (docs/compliance-roadmap-cex-dex-non-kyc.md §0).
    const gated = isComplianceGateEnabled();
    let complianceConfigId: string | undefined;
    if (gated) {
      const config = await requireComplianceConfigId(network);
      if ('error' in config) {
        setError(config.error);
        return;
      }
      complianceConfigId = config.id;
    }

    try {
      const build = buildOpenGoalPoolTx({
        network,
        coinType,
        name,
        beneficiary,
        ...terms,
        withComplianceGate: gated || undefined,
        complianceConfigId,
      });
      const result = await signGoalPool({ build, gasBudget: 100_000_000 });
      const events = (result?.events ?? []) as Array<{ type?: string; parsedJson?: { pool_id?: string } }>;
      let poolId: string | null = null;
      for (const ev of events) {
        if (ev.type && ev.type.includes('::njangi_goal_pool::GoalPoolOpened')) {
          if (typeof ev.parsedJson?.pool_id === 'string') {
            poolId = ev.parsedJson.pool_id;
            break;
          }
        }
      }
      router.push(poolId ? `/pool/${poolId}` : '/dashboard');
    } catch (err) {
      console.error('Error creating goal pool:', err);
      setError(goalErrorMessage(err, 'We could not create your shared goal. Please try again.'));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isCreating) return;

    // Clear previous errors
    setValidationErrors([]);
    setError(null);

    // Validate form data
    const errors = validateFormData(formData);
    if (errors.length > 0) {
      setValidationErrors(errors);
      return;
    }

    // Smart-goal circles are now non-rotating GoalPools (no deposit, no
    // rotation). They take a completely different creation path.
    if (formData.cycleType === 'smart-goal') {
      if (!goalPoolsEnabled) {
        // State can hold 'smart-goal' here only through a restored draft or
        // a stale tab. Refuse rather than mint a pool the cohort is not
        // cleared for, and put the form back on the rotational path.
        toast.error(GOAL_POOLS_DISABLED_MESSAGE);
        chooseRotational();
        return;
      }
      setIsCreating(true);
      try {
        await handleCreateGoalPool();
      } finally {
        setIsCreating(false);
      }
      return;
    }

    // A SUI circle pins the SUI amounts priced here, so it needs a usable
    // quote (never the fallback). A USDC circle pins its dollar amounts and
    // does not depend on the SUI price at all.
    if (circleCoin === 'SUI' && !isPriceAvailable) {
      setValidationErrors(["SUI price is currently unavailable. Please try again later."]);
      return;
    }

    if (!account) {
      setError('Authentication is required before creating a circle.');
      return;
    }

    setIsCreating(true);
    try {
      // Prepare data for contract with current SUI price
      const contractData = prepareCircleCreationData(formData);
      
      // Debug logging
      console.log("Circle Creation Data:", {
        coin: circleCoin,
        contributionAmountUSD: formData.contributionAmountUSD.toFixed(2),
        securityDepositUSD: formData.securityDepositUSD.toFixed(2),
        suiPrice: suiPrice === null ? 'unavailable' : suiPrice.toFixed(4),
        suiPriceSource: suiPriceReading?.source ?? 'unavailable',
        contributionAmountMIST: contractData.contribution_amount.toString(),
        securityDepositMIST: contractData.security_deposit.toString(),
        expectedSUIAmount:
          suiPrice === null ? 'unavailable' : (formData.contributionAmountUSD / suiPrice).toFixed(6),
        expectedMIST:
          suiPrice === null ? 'unavailable' : Math.round((formData.contributionAmountUSD / suiPrice) * 1e9),
        // Add cycle debugging
        cycleLength: contractData.cycle_length,
        cycleDay: contractData.cycle_day,
        currency: contractData.currency_type
      });
      
      // Convert BigInt values to strings for JSON serialization
      const serializedData = {
        ...contractData,
        contribution_amount: contractData.contribution_amount.toString(),
        contribution_amount_local: contractData.contribution_amount_local,
        contribution_amount_usd: contractData.contribution_amount_usd,
        security_deposit: contractData.security_deposit.toString(),
        security_deposit_local: contractData.security_deposit_local,
        security_deposit_usd: contractData.security_deposit_usd,
        // Ensure cycle_day is explicitly included
        cycle_length: contractData.cycle_length,
        cycle_day: contractData.cycle_day,
        circle_type: contractData.circle_type,
        max_members: contractData.max_members,
        rotation_style: contractData.rotation_style,
        penalty_rules: contractData.penalty_rules,
        verification_required: contractData.verification_required,
        currency_type: contractData.currency_type,
        auto_release_enabled: contractData.auto_release_enabled,
        auto_release_delay_ms: contractData.auto_release_delay_ms,
        next_in_command: contractData.next_in_command,
        target_amount: contractData.target_amount?.some 
          ? { some: contractData.target_amount.some.toString() }
          : { none: null },
        target_amount_local: contractData.target_amount_local > 0
          ? { some: contractData.target_amount_local.toString() }
          : { none: null },
        target_amount_usd: contractData.target_amount_usd,
        target_date: contractData.target_date?.some
          ? { some: contractData.target_date.some.toString() }
          : { none: null }
      };
      
      const zkLoginClient = ZkLoginClient.getInstance();
      const submittedAtMs = Date.now();
      const result = await zkLoginClient.createCircle(
        account,
        serializedData,
        getCurrentNetwork(),
      );
      
      // Keep the digest: it resolves the new circle deterministically, without
      // event history (which not every RPC serves) and without guessing.
      if (result.digest) {
        console.log('Circle creation transaction successful:', result.digest);
        setCreatedCircleDigest(result.digest);
      }
      setCreatedCircleRequest({ name: serializedData.name, submittedAtMs });

      trackFunnel('circle_created');
      // Move to the invite screen on success
      setCurrentStep(1);
    } catch (err) {
      console.error('Error creating circle:', err);
      if (err instanceof ZkLoginError && err.requireRelogin) {
        if (typeof window !== 'undefined' && userAddress) {
          const currentNetwork = getCurrentNetwork();
          const cacheKey = `cache_${userAddress}_${currentNetwork}_circles`;
          localStorage.removeItem(cacheKey);
        }
        // Keep what they typed and bring them straight back here after the
        // fresh sign-in: the restore effect below reads this key, and the
        // OAuth callback honours the destination. Until now the key was
        // read but never written, so a session expiry mid-form lost
        // everything and landed on the dashboard.
        try {
          sessionStorage.setItem('createCircleFormData', JSON.stringify(formData));
        } catch {
          // Storage unavailable: they start over, which is what happened before.
        }
        rememberPostLoginDestination('/create-circle');
        router.push('/dashboard');
        return;
      }
      setError(
        moveAbortUserMessage(err)
          ?? (err instanceof Error ? err.message : 'Failed to create circle. Please try again.'),
      );
    } finally {
      setIsCreating(false);
    }
  };

  // Add effect to restore form data after re-authentication
  React.useEffect(() => {
    const savedFormData = sessionStorage.getItem('createCircleFormData');
    if (savedFormData) {
      try {
        const parsed = JSON.parse(savedFormData) as CircleFormData;
        // A draft saved while "Every 2 weeks" was offered comes back as
        // "Every week" (also keyed by weekday), with a note: the picker
        // no longer has a bi-weekly option to show selected.
        // A draft saved while the away protection could be switched off holds
        // no away period; it comes back with the default.
        const restored: CircleFormData = isOfferedFrequency(parsed.cycleLength)
          ? { ...parsed, autoReleaseDelayMs: awayPeriodAfterCadenceChange(parsed, parsed.cycleLength) }
          : isFullPeriodPace()
          ? {
              ...parsed,
              cycleLength: 'monthly',
              cycleDay: typeof parsed.cycleDay === 'number' ? parsed.cycleDay : defaultCycleDay('monthly'),
              autoReleaseDelayMs: awayPeriodAfterCadenceChange(parsed, 'monthly'),
            }
          : {
              ...parsed,
              cycleLength: 'weekly',
              cycleDay: typeof parsed.cycleDay === 'string' ? parsed.cycleDay : defaultCycleDay('weekly'),
              autoReleaseDelayMs: awayPeriodAfterCadenceChange(parsed, 'weekly'),
            };
        if (restored.cycleLength !== parsed.cycleLength) setBiweeklyDraftMoved(true);
        // A draft saved while goal pools were on (or on another network)
        // must not reopen the goal-pool path once they are off.
        setFormData(
          isGoalPoolsEnabled() || restored.cycleType !== 'smart-goal'
            ? restored
            : { ...restored, cycleType: 'rotational', smartGoal: undefined },
        );
        sessionStorage.removeItem('createCircleFormData');
      } catch (e) {
        console.error('Error restoring form data:', e);
      }
    }
  }, []);

  // Pin the form to the rotational path while goal pools are off, whatever
  // put 'smart-goal' into state (a restored draft, a future preselect).
  useEffect(() => {
    if (!isGoalPoolsEnabled() && formData.cycleType === 'smart-goal') {
      setFormData((prev) => ({ ...prev, cycleType: 'rotational', smartGoal: undefined }));
    }
  }, [formData.cycleType]);

  // /create-circle?start=goal (START_GOAL_HREF) is "Start a shared goal" on the
  // dashboard: answer the first question for them, through the same door as the
  // card, so the flag and the plan check still apply. Once, so Back stays Back.
  const startGoalHandledRef = useRef(false);
  useEffect(() => {
    if (!router.isReady || authLoading || !isAuthenticated) return;
    if (startGoalHandledRef.current || router.query.start !== 'goal') return;
    startGoalHandledRef.current = true;
    chooseSmartGoal();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router.isReady, router.query.start, authLoading, isAuthenticated]);

  // Function to fetch the actual circle ID from blockchain events
  const fetchCircleId = async (): Promise<string | null> => {
    if (!account?.userAddr) {
      throw new Error('No user address available');
    }

    try {
      // Use connection pool and batch query for better performance
      const client = getSuiClientFromPool(getCurrentRpcUrl());

      // Read the circle straight out of the transaction that created it,
      // retried for about 30 s: right after execution a node may not serve it
      // yet. Then the CircleCreated event THIS creation emitted, matched by
      // its digest (or, without one, by name and submit time). Never "the
      // newest circle by this admin": until the new one is indexed that is
      // the admin's previous circle, and the invite link pointed at it
      // (production, 2026-12-05). When neither names it, say so.
      const foundCircleId = await resolveNewCircleId({
        client,
        hints: {
          digest: createdCircleDigest,
          admin: account.userAddr,
          name: createdCircleRequest?.name ?? null,
          submittedAtMs: createdCircleRequest?.submittedAtMs ?? null,
        },
        // The event's type keeps the id of the package version that defined
        // it (the lineage's original id), so the latest published id alone
        // finds none. A package that cannot be read fails the scan.
        listCircleCreatedEvents: () =>
          batchQueryEvents(
            circleCreatedEventPackageIds(getCurrentNetwork(), getPackageId()),
            'CircleCreated',
            client,
            {
              maxConcurrent: 5,
              limit: 100,
              order: 'descending',
              throwOnFailure: true,
            },
          ),
      });

      if (foundCircleId) {
        console.log('Found circle ID:', foundCircleId);
        return foundCircleId;
      }

      throw new Error('No circle found for this user');
    } catch (error) {
      console.error('Error fetching circle ID:', error);
      throw error;
    }
  };

  const addInviteMember = async () => {
    if (inviteInput.trim()) {
      setInviteMembers([
        ...inviteMembers,
        { type: inviteType, value: inviteInput.trim(), status: 'pending' },
      ]);
      setInviteInput('');
      
      // Auto-fetch circle ID when first email is added
      if (inviteType === 'email' && !createdCircleId) {
        try {
          toast.loading('Fetching circle ID...', { id: 'fetch-circle-id' });
          const fetchedCircleId = await fetchCircleId();
          if (fetchedCircleId) {
            setCreatedCircleId(fetchedCircleId);
            const shareLink = `${window.location.origin}/circle/${fetchedCircleId}/join`;
            setInviteLink(shareLink);
            toast.success('Circle ID fetched automatically!', { id: 'fetch-circle-id' });
          } else {
            toast.error('Circle not found yet. Please try again in a moment.', { id: 'fetch-circle-id' });
          }
        } catch (error) {
          console.error('Error auto-fetching circle ID:', error);
          toast.error('Failed to fetch circle ID automatically. You can try the manual button.', { id: 'fetch-circle-id' });
        }
      }
    }
  };

  const removeInviteMember = (index: number) => {
    setInviteMembers(inviteMembers.filter((_, i) => i !== index));
  };

  // The invite email is in English: its schedule line is the English hint
  // (monthly, quarterly), or the plain cadence for a weekly circle.
  const emailScheduleLine = (): string => {
    const hint = payoutCadenceHint(formData.cycleLength, formData.numberOfMembers, cycleDayOfMonth, 'en');
    return hint ? tIn('en', hint.key, hint.vars) : `${formData.cycleLength} contributions`;
  };

  const sendEmailInvite = (email: string) => {
    if (!inviteLink || !createdCircleId || !formData.name) {
      toast.error('Please fetch the circle ID first before sending invites');
      return;
    }

    const subject = `Join ${formData.name} - Njangi Savings Circle`;
    const body = `Hi there!

You've been invited to join "${formData.name}", a secure savings circle powered by blockchain technology.

Circle Details:
• Contribution: ${SUPPORTED_CURRENCIES[formData.selectedCurrency]?.symbol || formData.selectedCurrency} ${formData.contributionAmountLocal.toFixed(2)} each round
• Security Deposit: ${SUPPORTED_CURRENCIES[formData.selectedCurrency]?.symbol || formData.selectedCurrency} ${formData.securityDepositLocal.toFixed(2)} (one-time; you get it back when the organizer closes the circle after everyone has had their turn, or if the organizer removes you before the circle starts, or if the circle is stopped or recovered)
• Members: ${formData.numberOfMembers} people
• Schedule: ${emailScheduleLine()}

To join this circle, simply click the link below:
${inviteLink}

What is Njangi On-Chain?
Njangi is a traditional savings system where members contribute regularly and take turns receiving the full pot. Our platform uses blockchain technology to make it transparent and secure.

Benefits:
✓ Transparent and secure transactions
✓ On your turn, you collect the pot straight to your own wallet
✓ No middleman fees
✓ Community-based savings

Questions? Feel free to reach out!

Best regards,
The Njangi On-Chain Team`;

    const mailtoLink = `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    
    try {
      window.open(mailtoLink, '_self');
      
      // Update the invite status to 'sent'
      setInviteMembers(prev => 
        prev.map(member => 
          member.value === email && member.type === 'email' 
            ? { ...member, status: 'sent' as const }
            : member
        )
      );
      
      toast.success(`Email invite opened for ${email}`);
    } catch (error) {
      console.error('Error opening email client:', error);
      toast.error('Failed to open email client');
      
      // Update status to error
      setInviteMembers(prev => 
        prev.map(member => 
          member.value === email && member.type === 'email' 
            ? { ...member, status: 'error' as const }
            : member
        )
      );
    }
  };

  const sendAllEmailInvites = () => {
    const emailInvites = inviteMembers.filter(member => member.type === 'email' && member.status === 'pending');
    
    if (emailInvites.length === 0) {
      toast.error('No email invites to send');
      return;
    }

    if (!inviteLink || !createdCircleId) {
      toast.error('Please fetch the circle ID first before sending invites');
      return;
    }

    // Send emails one by one with a small delay
    emailInvites.forEach((member, index) => {
      setTimeout(() => {
        sendEmailInvite(member.value);
      }, index * 500); // 500ms delay between each email
    });
  };

  // --- Invite screen: resolve the link on entry, no click required ---------
  const resolveInviteLink = async () => {
    setLinkResolveFailed(false);
    try {
      const id = await fetchCircleId();
      if (id) {
        setCreatedCircleId(id);
        setInviteLink(`${window.location.origin}/circle/${id}/join`);
      } else {
        setLinkResolveFailed(true);
      }
    } catch (resolveError) {
      console.warn('Could not resolve the invite link yet:', resolveError);
      setLinkResolveFailed(true);
    }
  };

  useEffect(() => {
    if (currentStep === 1 && !createdCircleId) {
      void resolveInviteLink();
    }
    // The resolver closes over the freshly stored digest; re-running it on
    // every render would spam the RPC, so key on the screen change only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentStep]);

  const copyInviteLink = () => {
    if (!inviteLink) return;
    // Synchronous call from the click handler: the user activation the
    // Clipboard API needs must still be current (src/lib/copy-to-clipboard.ts).
    void copyToClipboard(inviteLink).then((outcome) => {
      if (outcome === 'failed') {
        toast.error(manualCopyMessage('invite link', inviteLink), { duration: 12000 });
        return;
      }
      trackFunnel('invite_link_copied');
      toast.success(t('create.copied'));
    });
  };

  const clearDashboardCaches = () => {
    if (typeof window === 'undefined' || !userAddress) return;
    const currentNetwork = getCurrentNetwork();
    localStorage.removeItem(`cache_${userAddress}_${currentNetwork}_circles`);
    const eventsCachePattern = `cache_${userAddress}_${currentNetwork}_events`;
    for (let i = localStorage.length - 1; i >= 0; i -= 1) {
      const key = localStorage.key(i);
      if (key && key.startsWith(eventsCachePattern)) {
        localStorage.removeItem(key);
      }
    }
  };

  const finalizeInvites = () => {
    const pendingEmails = inviteMembers.filter(
      (member) => member.type === 'email' && member.status === 'pending',
    );
    if (pendingEmails.length > 0 && createdCircleId) {
      sendAllEmailInvites();
    }
    clearDashboardCaches();
  };

  const openCreatedCircle = () => {
    if (!createdCircleId) return;
    finalizeInvites();
    router.push(`/circle/${createdCircleId}`);
  };

  const finishToDashboard = () => {
    finalizeInvites();
    router.push('/dashboard?refreshCircles=true');
  };

  // --- Testnet gas: say it before the button, not after the failure --------
  useEffect(() => {
    if (!userAddress || getCurrentNetwork() !== 'testnet') {
      setNeedsTestnetFunds(false);
      return;
    }
    let cancelled = false;
    const check = async () => {
      try {
        const { totalBalance } = await refreshSuiBalance(userAddress, {
          network: 'testnet',
          forceRefresh: true,
        });
        if (!cancelled) setNeedsTestnetFunds(BigInt(totalBalance) === BigInt(0));
      } catch (balanceError) {
        // A read failure is not a fact: leave the notice as it was, but say so.
        console.warn('Could not read the account balance for the funds notice:', balanceError);
      }
    };
    void check();
    // They open the faucet in a new tab and come back — re-check on return.
    const onReturn = () => {
      if (document.visibilityState === 'visible') void check();
    };
    window.addEventListener('focus', onReturn);
    document.addEventListener('visibilitychange', onReturn);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', onReturn);
      document.removeEventListener('visibilitychange', onReturn);
    };
  }, [userAddress]);

  // A new question starts at the top of the screen, and a screen reader hears
  // it. The name and amount fields take the focus themselves (autoFocus).
  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.scrollTo(0, 0);
    const active = document.activeElement;
    if (!(active instanceof HTMLInputElement)) questionRef.current?.focus({ preventScroll: true });
  }, [wizardIndex, currentStep, formData.cycleType]);

  // "Create circle" sits in the bar at the bottom; what stopped it shows above.
  useEffect(() => {
    if (error || validationErrors.length > 0) {
      problemsRef.current?.scrollIntoView({ block: 'center' });
    }
  }, [error, validationErrors]);

  if (authLoading || !isAuthenticated) {
    return null;
  }

  // --- Presentation only below: the guided set-up -------------------------
  // English gets the guided wording; the other languages keep the strings
  // they already have until the new ones are translated (src/lib/i18n.ts).
  // A language that only falls back to the English string gets the new one.
  const say = (en: string, key?: string, vars?: Record<string, string | number>) => {
    if (locale === 'en' || !key) return en;
    const translated = t(key, vars);
    return translated === tIn('en', key, vars) ? en : translated;
  };

  type WizardStep = 'kind' | 'name' | 'amount' | 'people' | 'pace' | 'deposit' | 'review';
  const wizardSteps: WizardStep[] = [
    // "What are you starting?" is only a question when there are two answers.
    ...(goalPoolsEnabled ? (['kind'] as const) : []),
    'name',
    'amount',
    'people',
    'pace',
    'deposit',
    'review',
  ];
  const wizardStep = wizardSteps[Math.min(wizardIndex, wizardSteps.length - 1)];
  const isGoal = formData.cycleType === 'smart-goal';
  const goToStep = (step: WizardStep) => {
    setStepHint(null);
    setWizardIndex(Math.max(0, wizardSteps.indexOf(step)));
  };
  // From a line of the review: change that one answer, then come back.
  const editFromReview = (step: WizardStep) => {
    setReturnToReview(true);
    goToStep(step);
  };
  const goBack = () => {
    setStepHint(null);
    setReturnToReview(false);
    setWizardIndex((index) => Math.max(0, index - 1));
  };
  // The contract takes 3 to 20 people; a number outside that is moved to the
  // nearest end, and this says so.
  const membersClampNote = (raw: number): string | null => {
    if (raw === clampMembers(raw)) return null;
    return raw > MAX_MEMBERS
      ? `A circle can have at most ${MAX_MEMBERS} people.`
      : `A circle needs at least ${MIN_MEMBERS} people.`;
  };
  // Continue only checks that the question on screen has an answer, in the
  // words validateFormData uses; the full validation still runs on submit.
  const goNext = () => {
    if (wizardStep === 'name' && !formData.name.trim()) {
      setStepHint('Give your circle a name to continue.');
      return;
    }
    if (wizardStep === 'amount' && !(formData.contributionAmountLocal > 0)) {
      // A typed 0 (or less) is not a missing answer: say what is wrong with it.
      const typed = amountTypedRef.current.trim();
      setStepHint(
        typed !== '' || formData.contributionAmountLocal < 0
          ? 'Enter an amount above 0.'
          : 'Enter how much each person puts in to continue.',
      );
      return;
    }
    if (wizardStep === 'people') {
      const note = membersClampNote(formData.numberOfMembers);
      handleInputChange('numberOfMembers', clampMembers(formData.numberOfMembers));
      if (note) {
        // Show the corrected number and the reason before moving on.
        setMembersNote(note);
        return;
      }
      // Tapping Continue takes the focus off the field, which corrects the
      // number an instant before this runs: stay so the reason can be read.
      if (membersNote && Date.now() - membersCorrectedAtRef.current < 600) {
        membersCorrectedAtRef.current = 0;
        return;
      }
    }
    setStepHint(null);
    if (returnToReview) {
      setReturnToReview(false);
      setWizardIndex(wizardSteps.indexOf('review'));
      return;
    }
    setWizardIndex((index) => Math.min(wizardSteps.length - 1, index + 1));
  };
  // Enter (or "Next" on a phone keyboard) moves to the next question; only the
  // review and the shared-goal form reach handleSubmit.
  const onFormSubmit = (event: React.FormEvent) => {
    if (!isGoal && wizardStep !== 'review') {
      event.preventDefault();
      goNext();
      return;
    }
    void handleSubmit(event);
  };

  // What the answers so far add up to, for the picture and the review.
  const seatCount = clampMembers(formData.numberOfMembers);
  // The member whose turn it is pays nothing in their own round (the contract
  // refuses it), so a round's pot is everyone else's share.
  const payersPerRound = Math.max(seatCount - 1, 1);
  const hasShare = formData.contributionAmountLocal > 0;
  const shareText = hasShare ? formatCurrency(formData.contributionAmountLocal, formData.selectedCurrency) : null;
  const shareInCoin = hasShare
    ? formatCreateCoinAmount({ coin: circleCoin, usd: formData.contributionAmountUSD, sui: formData.contributionAmount })
    : null;
  const potText = hasShare
    ? formatCurrency(formData.contributionAmountLocal * payersPerRound, formData.selectedCurrency)
    : null;
  const potInCoin = hasShare
    ? `≈ ${formatCreateCoinAmount({
        coin: circleCoin,
        usd: formData.contributionAmountUSD * payersPerRound,
        sui: formData.contributionAmount * payersPerRound,
      })}`
    : null;
  const depositText =
    formData.securityDepositLocal > 0 ? formatCurrency(formData.securityDepositLocal, formData.selectedCurrency) : null;
  // When rounds fall due and how long a lap takes, from the same helper the
  // circle page uses (circle-schedule-summary.ts): the contract's own spacing.
  const schedule = circleScheduleSummary({
    cycleLength: CYCLE_LENGTH_MAP[formData.cycleLength],
    cycleDay: typeof formData.cycleDay === 'string' ? WEEKDAY_MAP[formData.cycleDay as WeekDay] : formData.cycleDay,
    members: seatCount,
    started: 'never-started',
  });
  const paceWords = schedule.roundsDue.charAt(0).toLowerCase() + schedule.roundsDue.slice(1);
  const payLine = fullPeriodPace
    ? `${schedule.roundsDue}, one person collects ${potText ?? 'the pot'} and the other ${payersPerRound} pay ${
        shareText ? `${shareText} each` : 'their share'
      }`
    : `Each person pays ${shareText ?? 'their share'} ${paceWords}`;
  const lapLine = schedule.fullTurn
    ? schedule.fullTurn.replace('Everyone gets one turn in', 'Everyone has collected once after')
    : null;
  // A lap shorter than a week per person cannot happen: each round gives
  // members a week to pay, so the week sets the pace instead.
  const lapSpacing = payoutSpacingDays(formData.cycleLength, seatCount);
  const weekSetsThePace = lapSpacing !== null && lapSpacing < MIN_ROUND_WINDOW_DAYS;
  const previewSentence = hasShare
    ? `${seatCount} people take turns. Each round, ${payersPerRound} put in ${shareText} and the other one collects ${potText}.`
    : `${seatCount} people take turns to collect the pot.`;
  const potNote = 'pot each round';
  // What each choice really sets (circle-quick-start.ts).
  const PACE_LABELS: Record<string, string> = fullPeriodPace
    ? { weekly: 'Every week', 'bi-weekly': 'Every 2 weeks', monthly: 'Every month' }
    : {
        weekly: 'A round every week',
        monthly: 'Everyone in a month',
        quarterly: 'Everyone in 3 months',
      };
  const stepNumber = Math.min(wizardIndex, wizardSteps.length - 1) + 1;
  // Why the recommended away period is the number it is (auto-release.ts:
  // at least 60 days, and at least twice the pace plus a late-round allowance).
  const awayPaceDays = autoReleaseDelayMsToDays(getMinimumAutoReleaseDelayMs(formData.cycleLength));
  const awayLateAllowanceDays = defaultAwayPeriodDays - 2 * awayPaceDays;
  const awayPaceName = PACE_LABELS[formData.cycleLength];
  const awayPeriodReason =
    defaultAwayPeriodDays > DEFAULT_AWAY_PERIOD_FLOOR_DAYS && awayLateAllowanceDays > 0
      ? `We recommend ${defaultAwayPeriodDays} days, which is also the shortest you can set here: twice this circle’s pace (${
          awayPaceName ? `“${awayPaceName}”, ` : ''
        }${awayPaceDays} days) plus ${awayLateAllowanceDays} days in case a round runs late. That way a late payment never looks like you’re away.`
      : `We recommend ${defaultAwayPeriodDays} days, which is also the shortest you can set here, so a late payment never looks like you’re away.`;
  const awayReviewNote = `If ${selectedAutoReleaseDelayDays} days pass without you starting the circle, opening a round or starting a new lap, your members can stop it and everyone gets their security deposit back.${
    selectedAutoReleaseDelayDays === defaultAwayPeriodDays ? ' This is the shortest period this pace allows.' : ''
  }`;
  // Opens More settings at the away period, where it is explained and set.
  const openAwaySettings = () => {
    setShowMoreSettings(true);
    if (typeof window === 'undefined') return;
    window.setTimeout(() => {
      document.getElementById('create-away-period')?.scrollIntoView({ block: 'start' });
    }, 60);
  };
  const optionClass = (selected: boolean) =>
    `flex min-h-[64px] items-center justify-center rounded-2xl border px-2 py-2.5 text-center text-[15px] font-semibold leading-tight transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-gold disabled:cursor-not-allowed disabled:opacity-50 ${
      selected ? 'border-soot bg-soot text-paper' : 'border-slate-300 bg-white text-soot hover:border-soot'
    }`;

  const problems = (error || validationErrors.length > 0) && (
    <div ref={problemsRef} className="space-y-3">
      {error && (
        <Notice tone="danger" role="alert" title="This did not go through">
          {error}
        </Notice>
      )}
      {validationErrors.length > 0 && (
        <Notice tone="attention" role="alert" title="Please fix the following issues:">
          <ul className="mt-1 list-disc ps-5">
            {validationErrors.map((error, index) => (
              <li key={index}>{error}</li>
            ))}
          </ul>
        </Notice>
      )}
    </div>
  );

  if (currentStep !== 0) {
    // The circle exists. One thing to do here: send the link to the group.
    return (
      <Screen
        width="narrow"
        stage={
          <>
            <StageHeader
              title={formData.name.trim() ? t('create.doneTitle', { name: formData.name.trim() }) : t('create.doneTitleNoName')}
            >
              {say('Now invite people. Anyone who opens this link can ask to join, and you decide who gets in.', 'create.doneBody')}
            </StageHeader>
            <div className="mt-6">
              <CirclePreview
                band
                seats={seatCount}
                name=""
                pot={potText}
                potNote={potNote}
                potInCoin={potInCoin}
                sentence={`${seatCount - 1} open chairs to fill.`}
                bandNote={`${seatCount - 1} open chairs to fill.`}
              />
            </div>
          </>
        }
      >
        <Section title={say('Send the invite link', 'create.step.invites.label')}>
          {/* The finish line. The circle exists; the one thing an organizer
              needs from this screen is the link to forward to their group,
              so it is resolved on entry (from the creation digest) and
              shown first: no "fetch manually" scavenger hunt. */}
          {inviteLink ? (
            <div className="space-y-3">
              <a
                href={buildWhatsAppShareUrl(
                  t('create.whatsappText', { name: formData.name, link: inviteLink }),
                )}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => trackFunnel('invite_link_shared')}
                className={buttonClass({ tone: 'gold', full: true })}
              >
                {t('create.shareWhatsApp')}
              </a>
              <Button tone="quiet" full onClick={copyInviteLink}>
                {t('create.copyInvite')}
              </Button>
              <input
                type="text"
                readOnly
                value={inviteLink}
                onFocus={(e) => e.currentTarget.select()}
                aria-label="Invite link"
                dir="ltr"
                className="block min-h-[48px] w-full rounded-2xl border border-paper-line bg-paper-sunk px-4 text-[15px] text-soot-2 focus:border-soot focus:outline-none focus:ring-2 focus:ring-gold"
              />
            </div>
          ) : linkResolveFailed ? (
            <Notice
              tone="attention"
              role="alert"
              action={
                <Button size="sm" onClick={() => void resolveInviteLink()}>
                  {t('create.linkRetry')}
                </Button>
              }
            >
              {t('create.linkFailed')}
            </Notice>
          ) : (
            <p className="flex min-h-[52px] items-center text-base text-soot-2" role="status">
              {t('create.linkPending')}
            </p>
          )}

          {/* An already-running group has one more step than a new one:
              the history can only be recorded once every member is in and
              the payout order is set, so it lives on the manage page
              rather than here. Point at it, or it gets missed and the
              circle starts over from position one. */}
          {formData.isMigrating && (
            <div className="mt-6">
              <Notice
                tone="info"
                title="Next, for a circle already running"
                action={
                  createdCircleId ? (
                    <Button size="sm" onClick={() => router.push(`/circle/${createdCircleId}/manage`)}>
                      Go to circle management
                    </Button>
                  ) : undefined
                }
              >
                <p>
                  Once everyone has joined and you have set the payout order,
                  open <span className="font-semibold">Circle history</span> on
                  the manage page to record who has already collected and whose
                  turn is next. Each member confirms it, and then the circle
                  picks up where your group left off.
                </p>
              </Notice>
            </div>
          )}
        </Section>

        <Section title="What happens next">
          <ol className="space-y-3 text-base leading-relaxed">
            <li className="flex gap-3"><span className="font-semibold">1.</span><span>People open the link and ask to join.</span></li>
            <li className="flex gap-3"><span className="font-semibold">2.</span><span>You say yes to the people you know, on the circle&apos;s page.</span></li>
            <li className="flex gap-3"><span className="font-semibold">3.</span><span>Each member puts down the security deposit, then you start the circle.</span></li>
          </ol>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            <Button tone="ink" onClick={openCreatedCircle} disabled={!createdCircleId}>
              {t('create.openCircle')}
            </Button>
            <Button tone="quiet" onClick={finishToDashboard}>
              {t('create.backToDashboard')}
            </Button>
          </div>
        </Section>

        {/* Email / phone invites are the long way round; the link above
            is how a njangi actually gets shared. Keep them, folded. */}
        <More summary={t('create.moreInviteOptions')}>
              {/* Direct Invites Section */}
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between space-y-3 sm:space-y-0">
                  <h3 className="text-lg font-medium text-[#171923]">Direct Invites</h3>
                  <div className="flex items-center space-x-2 rounded-full border border-[#e3dbcf] bg-white p-1">
                    <button
                      type="button"
                      onClick={() => setInviteType('email')}
                      className={`rounded-full px-3 py-1.5 text-base font-medium transition-colors ${
                        inviteType === 'email'
                          ? 'bg-[#1d2533] text-white'
                          : 'text-[#667085] hover:text-[#171923]'
                      }`}
                    >
                      Email
                    </button>
                    <button
                      type="button"
                      onClick={() => setInviteType('phone')}
                      className={`rounded-full px-3 py-1.5 text-base font-medium transition-colors ${
                        inviteType === 'phone'
                          ? 'bg-[#1d2533] text-white'
                          : 'text-[#667085] hover:text-[#171923]'
                      }`}
                    >
                      Phone
                    </button>
                  </div>
                </div>

                {/* Email functionality note */}
                {inviteType === 'email' && (
                  <div className="rounded-[20px] border border-[#dbe2ec] bg-[#f3f6fb] p-4">
                    <div className="flex items-start">
                      <svg className="mr-2 mt-0.5 h-5 w-5 flex-shrink-0 text-[#70819a]" fill="none" viewBox="0 0 20 20" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                      </svg>
                      <div className="min-w-0 text-base text-[#5f6674]">
                        <p className="font-medium text-[#171923]">Email Invites</p>
                        <p className="mt-1">Email invites open in your default email client with a pre-written message containing the circle details and the join link.</p>
                      </div>
                    </div>
                  </div>
                )}

                {/* Invite Input */}
                <div className="flex flex-col sm:flex-row space-y-2 sm:space-y-0 sm:space-x-2">
                  <div className="flex-grow">
                    <label htmlFor="invite-input" className="sr-only">
                      {inviteType === 'email' ? 'Email address' : 'Phone number'}
                    </label>
                    <input
                      type={inviteType === 'email' ? 'email' : 'tel'}
                      id="invite-input"
                      value={inviteInput}
                      onChange={(e) => setInviteInput(e.target.value)}
                      onKeyPress={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addInviteMember();
                        }
                      }}
                      placeholder={inviteType === 'email' ? 'Enter email address' : 'Enter phone number'}
                      className="block w-full min-h-[52px] rounded-2xl border-slate-300 px-4 focus:border-blue-500 focus:ring-blue-500 text-base"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={addInviteMember}
                    disabled={!inviteInput.trim()}
                    className={`w-full sm:w-auto inline-flex items-center justify-center px-4 py-2 border border-transparent rounded-md text-base font-medium text-white transition-colors ${
                      inviteInput.trim()
                        ? 'bg-blue-600 hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500'
                        : 'bg-gray-400 cursor-not-allowed'
                    }`}
                  >
                    Add
                  </button>
                </div>

                {/* Invite List */}
                {inviteMembers.length > 0 && (
                  <div className="mt-4 space-y-2">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between space-y-2 sm:space-y-0 mb-3">
                      <span className="text-base font-medium text-gray-700">
                        Added Members ({inviteMembers.length})
                      </span>
                      {inviteMembers.some(member => member.type === 'email' && member.status === 'pending') && createdCircleId && (
                        <button
                          type="button"
                          onClick={sendAllEmailInvites}
                          className="inline-flex items-center px-3 py-1.5 border border-transparent text-sm font-medium rounded text-blue-700 bg-blue-100 hover:bg-blue-200 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 transition-colors"
                        >
                          <svg className="w-3 h-3 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                          </svg>
                          Send All Email Invites
                        </button>
                      )}
                    </div>
                    {inviteMembers.map((member, index) => (
                      <div
                        key={index}
                        className="flex items-center justify-between py-3 px-3 bg-gray-50 rounded-md"
                      >
                        <div className="flex items-center space-x-3 min-w-0 flex-1">
                          <span className="text-gray-500 flex-shrink-0">
                            {member.type === 'email' ? (
                              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                              </svg>
                            ) : (
                              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" />
                              </svg>
                            )}
                          </span>
                          <span className="text-base font-medium text-gray-900 truncate">{member.value}</span>
                        </div>
                        <div className="flex items-center space-x-2 flex-shrink-0">
                          {member.type === 'email' && member.status === 'pending' && createdCircleId && (
                            <button
                              type="button"
                              onClick={() => sendEmailInvite(member.value)}
                              className="text-sm text-blue-600 hover:text-blue-700 font-medium whitespace-nowrap"
                            >
                              Send Email
                            </button>
                          )}
                          <span className={`text-sm whitespace-nowrap ${
                            member.status === 'sent' ? 'text-green-600' :
                            member.status === 'error' ? 'text-red-600' :
                            'text-gray-500'
                          }`}>
                            {member.status === 'sent' ? 'Sent' :
                             member.status === 'error' ? 'Failed' :
                             'Pending'}
                          </span>
                          <button
                            type="button"
                            onClick={() => removeInviteMember(index)}
                            className="text-gray-400 hover:text-red-500 p-1"
                          >
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
                            </svg>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
        </More>
      </Screen>
    );
  }

  return (
    <Screen
      width="wide"
      stage={
        <>
          <StageHeader
            back={{ href: '/dashboard', label: t('create.backToDashboard') }}
            title={isGoal ? 'Start a shared goal' : say('Start a circle', 'create.eyebrow')}
          />
          {!isGoal && (
            <>
              <div className="mt-5 max-w-xl">
                <StepProgress
                  current={stepNumber}
                  total={wizardSteps.length}
                  label={t('create.stepCounter', { current: stepNumber, total: wizardSteps.length })}
                />
              </div>
              {wizardStep !== 'kind' && (
                <div className="mt-6 lg:hidden">
                  <CirclePreview
                    band
                    seats={seatCount}
                    name={formData.name.trim()}
                    pot={potText}
                    potNote={potNote}
                    potInCoin={potInCoin}
                    sentence={previewSentence}
                    bandNote={`${seatCount} people, ${shareText} each, ${paceWords}`}
                  />
                </div>
              )}
            </>
          )}
        </>
      }
    >
      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start lg:gap-16">
        <form onSubmit={onFormSubmit} noValidate className={`max-w-xl lg:pb-0 ${!isGoal && wizardStep === 'review' ? '' : 'pb-24'}`}>
          <div className="space-y-4 empty:hidden [&:not(:empty)]:mb-8">
            <LaunchLimitsNotice account={userAddress} goal={formData.cycleType === 'smart-goal'} />
          </div>

          {formData.cycleType === 'smart-goal' ? (
            <>
              <div className="space-y-8">
                {/* Intro banner */}
                <div className="rounded-[24px] border border-emerald-200/70 bg-gradient-to-br from-emerald-50 to-[#fbfaf7] p-5">
                  <div className="flex items-start gap-3">
                    <span className="text-3xl leading-none">🫙</span>
                    <div>
                      <h3 className={`${goalDisplayFont.className} text-xl font-semibold text-[#0f5132]`}>
                        Pool money with friends &mdash; and watch the pot grow
                      </h3>
                      <p className="mt-1 text-base leading-6 text-[#3f6b54]">
                        Everyone chips in toward one shared goal. Track every contribution as your pot
                        fills up, and celebrate together the moment you hit it.
                      </p>
                    </div>
                  </div>
                </div>

                {/* Goal description + emoji */}
                <div className="space-y-2">
                  <div className="flex items-center flex-wrap">
                    <label htmlFor="goal-name" className="block text-base font-medium text-gray-700">
                      Goal Description
                    </label>
                    <InfoTooltip>
                      <p>What are you all saving for?</p>
                      <p className="text-gray-300 text-sm mt-1">Example: Family Reunion 2026</p>
                    </InfoTooltip>
                  </div>
                  <div className="flex items-stretch gap-2">
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => setShowEmojiPicker((v) => !v)}
                        className="flex h-full min-w-[3rem] items-center justify-center rounded-md border border-gray-300 bg-white px-3 text-2xl transition duration-100 hover:bg-gray-50 hover:scale-105 active:scale-95"
                        aria-label="Pick a goal emoji"
                      >
                        {formData.goalEmoji || '🎯'}
                      </button>
                      {showEmojiPicker && (
                        <div className="absolute z-20 mt-2 grid w-56 grid-cols-6 gap-1 rounded-xl border border-gray-200 bg-white p-2 shadow-lg">
                          {GOAL_EMOJIS.map((emoji) => (
                            <button
                              key={emoji}
                              type="button"
                              onClick={() => {
                                setFormData((prev) => ({ ...prev, goalEmoji: emoji }));
                                setShowEmojiPicker(false);
                              }}
                              className={`flex h-8 w-8 items-center justify-center rounded-md text-xl transition duration-100 hover:bg-emerald-50 hover:scale-110 active:scale-95 ${formData.goalEmoji === emoji ? 'bg-emerald-100' : ''}`}
                            >
                              {emoji}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <input
                      type="text"
                      name="name"
                      id="goal-name"
                      required
                      value={formData.name}
                      onChange={(e) => handleInputChange('name', e.target.value)}
                      className="block w-full flex-1 min-h-[52px] rounded-2xl border-slate-300 px-4 bg-white focus:border-emerald-500 focus:ring-emerald-500"
                      placeholder="e.g. Family Reunion 2026"
                    />
                  </div>
                </div>

                {/* The shared goal — amount or date — with a live growing-pot preview */}
                <div className="rounded-[24px] border border-[#e6dccd] bg-[#fcfaf6] p-5">
                  <div className="flex items-center flex-wrap">
                    <h4 className="text-base font-semibold text-gray-800">Set your shared goal</h4>
                    <InfoTooltip>
                      <p>Choose how the goal is defined</p>
                      <p className="text-gray-300 text-sm mt-1">Reach an amount: pool toward a target total</p>
                      <p className="text-gray-300 text-sm mt-1">Reach a date: keep chipping in until a deadline</p>
                    </InfoTooltip>
                  </div>

                  {/* Segmented amount / date toggle */}
                  <div className="mt-3 inline-flex w-full max-w-sm rounded-full border border-[#dfe5ef] bg-white p-1">
                    <button
                      type="button"
                      onClick={() =>
                        setFormData((prev) => ({
                          ...prev,
                          smartGoal: { ...(prev.smartGoal ?? { verificationRequired: false }), goalType: 'amount', verificationRequired: prev.smartGoal?.verificationRequired ?? false },
                        }))
                      }
                      className={`flex-1 rounded-full px-4 py-2 text-base font-medium transition duration-100 active:scale-[0.97] ${sgGoalType === 'amount' ? 'bg-slate-900 text-white shadow' : 'text-slate-600 hover:text-slate-900'}`}
                    >
                      💰 Reach an amount
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setFormData((prev) => ({
                          ...prev,
                          smartGoal: { ...(prev.smartGoal ?? { verificationRequired: false }), goalType: 'date', verificationRequired: prev.smartGoal?.verificationRequired ?? false },
                        }))
                      }
                      className={`flex-1 rounded-full px-4 py-2 text-base font-medium transition duration-100 active:scale-[0.97] ${sgGoalType === 'date' ? 'bg-slate-900 text-white shadow' : 'text-slate-600 hover:text-slate-900'}`}
                    >
                      📅 Reach a date
                    </button>
                  </div>

                  <div className="mt-4 grid items-center gap-6 lg:grid-cols-[minmax(0,1fr)_200px]">
                    <div className="space-y-3">
                      {sgGoalType === 'amount' ? (
                        <div className="space-y-2">
                          <label className="block text-base font-medium text-gray-700">Target amount</label>
                          <div className="flex items-center space-x-2">
                            <span className="text-gray-500">{sgCurrencySymbol}</span>
                            <input
                              type="number"
                              value={formData.smartGoal?.targetAmountLocal || ''}
                              onChange={async (e) => {
                                const localAmount = parseFloat(e.target.value);
                                if (!isNaN(localAmount)) {
                                  let usdAmount: number | undefined = localAmount;
                                  if (formData.selectedCurrency !== 'USD') {
                                    try {
                                      usdAmount = await priceService.convertToUSD(localAmount, formData.selectedCurrency);
                                    } catch (error) {
                                      // No rate: leave the target unset. Reading 50,000 XAF
                                      // as $50,000 would pin a goal nobody meant.
                                      console.error('Error converting to USD:', error);
                                      usdAmount = undefined;
                                    }
                                  }
                                  setFormData((prev) => ({
                                    ...prev,
                                    smartGoal: { ...prev.smartGoal!, targetAmountLocal: localAmount, targetAmountUSD: usdAmount },
                                  }));
                                }
                              }}
                              placeholder={`How much do you want to pool in ${formData.selectedCurrency}?`}
                              className="block w-full min-h-[52px] rounded-2xl border-slate-300 px-4 focus:border-emerald-500 focus:ring-emerald-500"
                              min="0"
                              step="1"
                            />
                            <span className="text-gray-500">{formData.selectedCurrency}</span>
                          </div>
                          <p className="text-sm text-gray-500">{formData.smartGoal?.targetAmountUSD ? `= ${formData.smartGoal.targetAmountUSD.toFixed(2)} USDC. ` : ''}The goal is held and paid out in USDC.</p>

                          {/* When the goal ends: every amount goal has a date */}
                          <div className="space-y-3 rounded-[14px] border border-[#e6dccd] bg-white/60 p-3">
                                <label htmlFor="goal-by-date" className="block text-base font-medium text-gray-700">
                                  Reach it by
                                </label>
                                <input
                                  type="date"
                                  id="goal-by-date"
                                  value={formData.smartGoal?.byDate || ''}
                                  onChange={(e) =>
                                    setFormData((prev) => ({ ...prev, smartGoal: { ...prev.smartGoal!, byDate: e.target.value } }))
                                  }
                                  min={goalDateInDays(1)}
                                  max={goalDateInDays(MAX_GOAL_DAYS)}
                                  className="block w-full min-h-[52px] rounded-2xl border-slate-300 px-4 focus:border-emerald-500 focus:ring-emerald-500"
                                />
                                <div className="space-y-2">
                                  <p className="text-sm font-medium text-gray-600">If the date arrives before the goal:</p>
                                  <label className="flex items-start gap-2 text-base text-gray-700">
                                    <input
                                      type="radio"
                                      name="byDateBehavior"
                                      checked={!!formData.smartGoal && goalBehavior(formData.smartGoal) === 'release'}
                                      onChange={() =>
                                        setFormData((prev) => ({ ...prev, smartGoal: { ...prev.smartGoal!, byDateBehavior: 'release' } }))
                                      }
                                      className="mt-1 border-gray-300 text-emerald-600 focus:ring-emerald-500"
                                    />
                                    <span><strong>Pay out what&apos;s there</strong> to the person receiving the pot</span>
                                  </label>
                                  <label className="flex items-start gap-2 text-base text-gray-700">
                                    <input
                                      type="radio"
                                      name="byDateBehavior"
                                      checked={!formData.smartGoal || goalBehavior(formData.smartGoal) === 'refund'}
                                      onChange={() =>
                                        setFormData((prev) => ({ ...prev, smartGoal: { ...prev.smartGoal!, byDateBehavior: 'refund' } }))
                                      }
                                      className="mt-1 border-gray-300 text-emerald-600 focus:ring-emerald-500"
                                    />
                                    <span><strong>Refund everyone</strong> what they put in</span>
                                  </label>
                                </div>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-2">
                          <label className="block text-base font-medium text-gray-700">Target date</label>
                          <input
                            type="date"
                            value={formData.smartGoal?.targetDate || ''}
                            onChange={(e) => {
                              setFormData((prev) => ({ ...prev, smartGoal: { ...prev.smartGoal!, targetDate: e.target.value } }));
                            }}
                            min={goalDateInDays(7)}
                            max={goalDateInDays(MAX_GOAL_DAYS)}
                            className="block w-full min-h-[52px] rounded-2xl border-slate-300 px-4 focus:border-emerald-500 focus:ring-emerald-500"
                          />
                          {sgDaysToDate != null && (
                            <p className="text-sm text-gray-500">{sgDaysToDate} days to go</p>
                          )}
                        </div>
                      )}

                      {/* How it works */}
                      <div className="rounded-[16px] border border-[#dbe2ec] bg-[#f3f6fb] p-3 text-base leading-6 text-[#51627b]">
                        {sgGoalType === 'amount' ? (
                          sgTargetLocal > 0 ? (
                            <span>
                              Friends chip in <strong>any amount</strong> toward <strong>{formatLocalAmount(sgTargetLocal)}</strong>. Once it reaches the goal, anyone can send the whole pot to the person receiving it.
                            </span>
                          ) : (
                            <span>Set a target amount above. Friends can then chip in any amount toward it.</span>
                          )
                        ) : sgTargetDateObj ? (
                          <span>
                            Friends chip in <strong>any amount</strong> until <strong>{sgTargetDateObj.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}</strong>. After that, anyone can send the whole pot to the person receiving it.
                          </span>
                        ) : (
                          <span>Pick a target date above. Friends can then chip in any amount until then.</span>
                        )}
                      </div>
                    </div>

                    {/* Live growing-pot preview */}
                    <GoalPotProgress
                      percent={8}
                      size={150}
                      goalKind={sgGoalType}
                      title={(formData.goalEmoji ? formData.goalEmoji + ' ' : '') + (formData.name || 'Your goal')}
                      primaryLabel={
                        sgGoalType === 'amount'
                          ? (sgTargetLocal > 0 ? `Goal: ${formatLocalAmount(sgTargetLocal)}` : 'Set a target')
                          : (sgTargetDateObj ? sgTargetDateObj.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : 'Pick a date')
                      }
                      secondaryLabel="Friends chip in any amount"
                    />
                  </div>
                </div>

                {/* Who receives the pot */}
                <div className="space-y-2">
                  <div className="flex items-center flex-wrap">
                    <label htmlFor="goal-beneficiary" className="block text-base font-medium text-gray-700">Who receives the pot?</label>
                    <InfoTooltip>
                      <p>The wallet that receives the whole pot once the goal is reached.</p>
                      <p className="text-gray-300 text-sm mt-1">Defaults to you. Paste a friend&apos;s Njangi address to send it to them. It can&apos;t be changed later.</p>
                    </InfoTooltip>
                  </div>
                  <input
                    type="text"
                    id="goal-beneficiary"
                    value={formData.goalBeneficiary || ''}
                    onChange={(e) => handleInputChange('goalBeneficiary', e.target.value)}
                    placeholder={userAddress ? `You (${userAddress.slice(0, 6)}…${userAddress.slice(-4)})` : 'Your wallet (default)'}
                    className="block w-full min-h-[52px] rounded-2xl border-slate-300 px-4 bg-white font-mono text-base focus:border-emerald-500 focus:ring-emerald-500"
                  />
                  <p className="text-sm text-gray-500">Leave blank to receive the pot yourself.</p>
                </div>

                {/* Open-pool explainer */}
                <div className="flex items-start gap-2 rounded-[16px] border border-emerald-200/70 bg-emerald-50/60 px-3 py-2.5 text-sm leading-5 text-[#3f6b54]">
                  <span className="text-base leading-none">✨</span>
                  <span>
                    <strong>No security deposit, no fixed rounds.</strong> People you share the link with chip in what they want.
                    {sgGoalType === 'amount' && (!formData.smartGoal || goalBehavior(formData.smartGoal) === 'refund')
                      ? ' If the goal is missed, each person can take back what they put in.'
                      : ' The pot is paid out on the date you pick, however much is in it.'}
                    {' '}Until then only you can cancel, which lets everyone take their money back.
                  </span>
                </div>
              </div>
              <div className="mt-8">{problems}</div>
              <BottomBar>
                <Button tone="quiet" onClick={chooseRotational} disabled={isCreating}>
                  {say('Back', 'create.altBackToCircle')}
                </Button>
                <Button tone="gold" type="submit" busy={isCreating} className="flex-1">
                  {isCreating ? 'Creating your shared goal…' : 'Create shared goal'}
                </Button>
              </BottomBar>
            </>
          ) : (
            <>
              {wizardStep === 'kind' && (
                <Question headingRef={questionRef} title="What are you starting?">
                  <div className="space-y-3">
                    <ChoiceCard
                      title="A circle that rotates"
                      body="Everyone puts in the same share each round, and each round one member collects the whole pot."
                      onClick={() => {
                        chooseRotational();
                        goNext();
                      }}
                    />
                    {goalPoolsEnabled && (
                      <button
                        type="button"
                        onClick={chooseSmartGoal}
                        disabled={checkingSmartGoalAccess}
                        aria-busy={checkingSmartGoalAccess || undefined}
                        className="flex min-h-[76px] w-full items-center gap-4 rounded-2xl border border-slate-300 bg-white px-5 py-4 text-start transition-colors hover:border-soot focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-gold disabled:opacity-60"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block text-[18px] font-semibold leading-snug">A shared goal</span>
                          <span className="mt-1 block text-base leading-snug text-soot-2">
                            Friends chip in any amount toward one target or date. No turns and no security deposit.
                          </span>
                        </span>
                        <ChevronRight aria-hidden className="h-5 w-5 shrink-0 text-soot-3 rtl:rotate-180" />
                      </button>
                    )}
                  </div>
                </Question>
              )}

              {wizardStep === 'name' && (
                <Question
                  headingRef={questionRef}
                  title={say('What is your circle called?', 'create.circleNameLabel')}
                  help={say('Your group sees this name on the invite.')}
                >
                  <label htmlFor="name" className="sr-only">
                    {say('Circle name', 'create.circleNameLabel')}
                  </label>
                  <input
                    type="text"
                    name="name"
                    id="name"
                    required
                    autoFocus
                    autoComplete="off"
                    enterKeyHint="next"
                    value={formData.name}
                    onChange={(e) => {
                      setStepHint(null);
                      handleInputChange('name', e.target.value);
                    }}
                    aria-invalid={stepHint ? true : undefined}
                    aria-describedby={stepHint ? 'create-step-hint' : undefined}
                    className={fieldClass}
                    placeholder={t('create.circleNamePlaceholder')}
                  />
                  {/* The page only says "already running" when the organizer
                      took that door. (The shared goal has its own form.) */}
                  {formData.isMigrating && (
                    <div className="mt-5">
                      <Notice tone="info" title="Already running">
                        {t('create.altMigratingOn')}
                      </Notice>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={toggleMigrating}
                    className={`mt-4 ${buttonClass({ tone: 'text', size: 'sm' })} !justify-start text-start`}
                  >
                    {formData.isMigrating ? t('create.altMigratingOff') : t('create.altMigrating')}
                  </button>
                </Question>
              )}

              {wizardStep === 'amount' && (
                <Question
                  headingRef={questionRef}
                  title={say('How much does each person put in each round?', 'create.amountLabel')}
                  help={t('create.amountHint')}
                >
                  <label htmlFor="contribution-amount" className="sr-only">
                    {t('create.amountLabel')}
                  </label>
                  <div className="flex gap-2">
                    <div className="relative flex-1" dir="ltr">
                      <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-base text-soot-2">
                        {SUPPORTED_CURRENCIES[formData.selectedCurrency]?.symbol || formData.selectedCurrency}
                      </span>
                      <input
                        id="contribution-amount"
                        aria-invalid={stepHint ? true : undefined}
                        aria-describedby={stepHint ? 'create-step-hint' : undefined}
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="0.01"
                        required
                        autoFocus
                        enterKeyHint="next"
                        value={formData.contributionAmountLocal || ''}
                        onChange={(e) => {
                          setStepHint(null);
                          amountTypedRef.current = e.target.value;
                          const value = e.target.value === '' ? 0 : parseFloat(e.target.value);
                          if (!isNaN(value)) {
                            void handleLocalInputChange('contributionAmountLocal', value);
                          }
                        }}
                        className={`block min-h-[56px] w-full rounded-2xl border border-slate-300 bg-white ${
                          AMOUNT_INPUT_PADDING[
                            amountSymbolWidth(
                              SUPPORTED_CURRENCIES[formData.selectedCurrency]?.symbol || formData.selectedCurrency,
                            )
                          ]
                        } pr-3 text-[22px] font-semibold text-soot focus:border-soot focus:outline-none focus:ring-2 focus:ring-gold`}
                        placeholder="0"
                      />
                    </div>
                    <select
                      aria-label={t('create.currencyLabel')}
                      value={formData.selectedCurrency}
                      onChange={(e) => handleInputChange('selectedCurrency', e.target.value)}
                      className="min-h-[56px] rounded-2xl border border-slate-300 bg-white py-3 ps-4 pe-9 text-[17px] font-semibold text-soot focus:border-soot focus:outline-none focus:ring-2 focus:ring-gold"
                    >
                      <optgroup label="Western">
                        {getSupportedCurrencies().western.map((currency: SupportedCurrency) => (
                          <option key={currency.code} value={currency.code}>
                            {currency.code}
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="African">
                        {getSupportedCurrencies().african.map((currency: SupportedCurrency) => (
                          <option key={currency.code} value={currency.code}>
                            {currency.code}
                          </option>
                        ))}
                      </optgroup>
                    </select>
                  </div>

                  {/* The coin is pinned on chain at creation and the manage page
                      cannot switch it later, so it is chosen here, once. USDC
                      stays the default: the quick path needs no extra click. */}
                  <div className="mt-8">
                    <span className="block text-[17px] font-semibold">{t('create.coinLabel')}</span>
                    <div className="mt-3">
                      {coinChoices.length === 1 ? (
                        // One coin on this network: nothing to choose, so no radio
                        // group; the coin is stated and the hints below still apply.
                        <div className={`${optionClass(true)} inline-flex !min-h-[52px] px-6`} data-testid="create-coin-only">
                          {coinChoices[0]}
                        </div>
                      ) : (
                        <div role="radiogroup" aria-label={t('create.coinLabel')} className="grid grid-cols-2 gap-2">
                          {coinChoices.map((coin) => {
                            const selected = circleCoin === coin;
                            const unavailable = coin === 'SUI' && !canPickSui(isPriceAvailable);
                            return (
                              <button
                                key={coin}
                                type="button"
                                role="radio"
                                aria-checked={selected}
                                disabled={unavailable}
                                title={unavailable ? t('create.coinSuiUnavailable') : undefined}
                                onClick={() => handleInputChange('settlementAsset', coin)}
                                className={`${optionClass(selected)} !min-h-[52px] !text-[17px]`}
                              >
                                {coin}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                    <p className="mt-3 text-[15px] leading-relaxed text-soot-2">
                      {circleCoin === 'SUI'
                        ? // Without a usable quote there is no "today's price" to
                          // describe; the amber line below says so instead.
                          !canPickSui(isPriceAvailable)
                          ? null
                          : formData.contributionAmount > 0
                            ? t('create.coinHintSui', {
                                amount: formatCreateCoinAmount({
                                  coin: 'SUI',
                                  usd: formData.contributionAmountUSD,
                                  sui: formData.contributionAmount,
                                }),
                                currency: formData.selectedCurrency,
                              })
                            : t('create.coinHintSuiEmpty')
                        : t('create.coinHintUsdc')}{' '}
                      {t('create.coinFixed')}
                    </p>
                    {circleCoin === 'SUI' && !canPickSui(isPriceAvailable) ? (
                      <p className="mt-2 text-[15px] leading-relaxed text-amber-800">{t('create.coinSuiUnavailable')}</p>
                    ) : null}
                    {circleCoin === 'SUI' && canPickSui(isPriceAvailable) && suiPriceStaleAge !== null ? (
                      <p className="mt-2 text-[15px] leading-relaxed text-amber-800">
                        {t('create.coinHintSuiStale', { age: formatSuiPriceAge(suiPriceStaleAge) })}
                      </p>
                    ) : null}
                  </div>
                </Question>
              )}

              {wizardStep === 'people' && (
                <Question
                  headingRef={questionRef}
                  title={say('How many people?', 'create.membersLabel')}
                  help={t('create.membersHint', { min: MIN_MEMBERS, max: MAX_MEMBERS })}
                >
                  <label htmlFor="number-of-members" className="sr-only">
                    {t('create.membersLabel')}
                  </label>
                  <Stepper
                    value={seatCount}
                    min={MIN_MEMBERS}
                    max={MAX_MEMBERS}
                    decreaseLabel="One person fewer"
                    increaseLabel="One person more"
                    onStep={(next) => {
                      setMembersNote(null);
                      handleInputChange('numberOfMembers', clampMembers(next));
                    }}
                  >
                    <input
                      id="number-of-members"
                      type="number"
                      inputMode="numeric"
                      enterKeyHint="next"
                      min={MIN_MEMBERS}
                      max={MAX_MEMBERS}
                      value={formData.numberOfMembers || ''}
                      onChange={(event) => {
                        const parsed = Number(event.target.value);
                        setMembersNote(null);
                        handleInputChange('numberOfMembers', Number.isFinite(parsed) ? Math.trunc(parsed) : 0);
                      }}
                      onBlur={() => {
                        const note = membersClampNote(formData.numberOfMembers);
                        if (note) membersCorrectedAtRef.current = Date.now();
                        setMembersNote(note);
                        handleInputChange('numberOfMembers', clampMembers(formData.numberOfMembers));
                      }}
                      aria-describedby={membersNote ? 'members-note' : undefined}
                      className={`${fieldClass} text-center !text-[26px] font-semibold`}
                    />
                  </Stepper>
                  {membersNote && (
                    <p id="members-note" role="status" className="mt-3 text-base font-semibold text-camwood-700">
                      {membersNote} We set it to {seatCount}.
                    </p>
                  )}
                  {potText && (
                    <p className="mt-5 text-base leading-relaxed text-soot-2">
                      Each round, {payersPerRound} people pay and the one whose turn it is collects{' '}
                      <span className="font-semibold text-soot">{potText}</span>. Nobody pays in their own round.
                    </p>
                  )}
                </Question>
              )}

              {wizardStep === 'pace' && (
                <Question
                  headingRef={questionRef}
                  title={say(
                    fullPeriodPace ? 'How often does everyone pay?' : 'How fast should the circle go round?',
                    'create.frequencyLabel',
                  )}
                  help={say(
                    fullPeriodPace
                      ? 'Each time, one person collects the pot. Pick what suits your group’s paydays.'
                      : 'A round is one person collecting the pot. No round is shorter than a week.',
                  )}
                >
                  <div role="radiogroup" aria-label={t('create.frequencyLabel')} className="grid grid-cols-3 gap-2">
                    {offeredFrequencies().map((option) => {
                      const selected = formData.cycleLength === option.value;
                      return (
                        <button
                          key={option.value}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          onClick={() => handleCycleLengthChange(option.value)}
                          className={optionClass(selected)}
                        >
                          {say(PACE_LABELS[option.value] ?? t(option.labelKey), option.labelKey)}
                        </button>
                      );
                    })}
                  </div>

                  {/* The answer, not the setting: what this choice means for
                      this many people, in the two facts a member plans by. */}
                  <div className="mt-5 rounded-2xl bg-paper-sunk p-5" aria-live="polite">
                    <p className="text-[15px] text-soot-2">With {seatCount} people, that means:</p>
                    <ul className="mt-2 space-y-2 text-[18px] font-semibold leading-snug">
                      <li>{payLine}.</li>
                      {lapLine && <li>{lapLine}.</li>}
                    </ul>
                  </div>
                  {weekSetsThePace && (
                    <div className="mt-4">
                      <Notice tone="attention">
                        {formData.cycleLength === 'quarterly' ? '3 months' : 'A month'} is too short for {seatCount} people:
                        every round gives members at least a week to pay. So this circle moves at a round a week and
                        takes about {seatCount} weeks.
                      </Notice>
                    </div>
                  )}
                  {biweeklyDraftMoved ? (
                    <div className="mt-4">
                      <Notice tone="attention">{t(draftMovedKey)}</Notice>
                    </div>
                  ) : null}
                  <div className="mt-6">
                    <More summary="When exactly is a round due?">
                      {cadenceHintText ? <p className="text-base leading-relaxed text-soot-2">{cadenceHintText}</p> : null}
                      {!cadenceHintText && (
                        <p className="text-base leading-relaxed text-soot-2">
                          Each round is due on the day of the week set under More settings (Monday unless you change
                          it). {COLLECT_SENTENCE}
                        </p>
                      )}
                    </More>
                  </div>
                </Question>
              )}

              {wizardStep === 'deposit' && (
                <Question
                  headingRef={questionRef}
                  title="Everyone puts down a security deposit"
                  help="Once, before the circle starts. It is not a share and it is not part of the pot."
                >
                  <div className="rounded-2xl bg-paper-sunk p-5">
                    <p className="font-display text-[34px] font-bold leading-none tracking-tight">{depositText ?? '—'}</p>
                    <p className="mt-1.5 text-[15px] text-soot-2">per person, once</p>
                  </div>
                  <p className="mt-5 text-base leading-relaxed text-soot">
                    {formData.securityDepositLocal > 0
                      ? t('create.depositAuto', {
                          amount: formatCurrency(formData.securityDepositLocal, formData.selectedCurrency),
                        })
                      : t('create.depositAutoEmpty')}
                  </p>
                </Question>
              )}

              {wizardStep === 'review' && (
                <Question
                  headingRef={questionRef}
                  title="Check it, then create"
                  help="This is what you and every member agree to. Tap a line to change it."
                >
                  {/* The page only says "already running" when the organizer
                      took that door. */}
                  {formData.isMigrating && (
                    <div className="mb-5">
                      <Notice tone="info" title="Already running">
                        {t('create.altMigratingOn')}
                      </Notice>
                    </div>
                  )}
                  <div className="divide-y divide-paper-line border-y border-paper-line">
                    <ReviewRow
                      label="Name"
                      value={formData.name.trim() || '—'}
                      onChange={() => editFromReview('name')}
                      changeLabel="Change the name"
                    />
                    <ReviewRow
                      label="Share each round"
                      value={shareText ?? '—'}
                      note={shareInCoin ? `Each person pays ${shareInCoin}` : undefined}
                      onChange={() => editFromReview('amount')}
                      changeLabel="Change the share or the coin"
                    />
                    <ReviewRow
                      label="People"
                      value={seatCount}
                      note="counting you"
                      onChange={() => editFromReview('people')}
                      changeLabel="Change how many people"
                    />
                    <ReviewRow label="Pot each round" value={potText ?? '—'} note={potInCoin ?? undefined} />
                    <ReviewRow
                      label="A round is due"
                      value={schedule.roundsDue}
                      note={lapLine ?? undefined}
                      onChange={() => editFromReview('pace')}
                      changeLabel={fullPeriodPace ? 'Change how often everyone pays' : 'Change how fast the circle goes round'}
                    />
                    <ReviewRow
                      label="Security deposit"
                      value={depositText ? `${depositText} per person` : '—'}
                      note="Once. It comes back when you close the circle after everyone has had their turn, if you remove the member before the circle starts, or if the circle is stopped or recovered."
                      onChange={() => editFromReview('deposit')}
                      changeLabel="Read about the security deposit"
                    />
                    <ReviewRow
                      label={AWAY_PROTECTION_COPY.title}
                      value={`${selectedAutoReleaseDelayDays} ${AWAY_PROTECTION_COPY.periodUnit}`}
                      note={awayReviewNote}
                      onChange={openAwaySettings}
                      changeLabel="Open More settings to change the away period"
                    />
                  </div>
                  {biweeklyDraftMoved ? (
                    <div className="mt-4">
                      <Notice tone="attention">{t(draftMovedKey)}</Notice>
                    </div>
                  ) : null}

                  <button
                    type="button"
                    onClick={() => setShowMoreSettings((open) => !open)}
                    aria-expanded={showMoreSettings}
                    aria-controls="create-more-settings"
                    className="mt-4 inline-flex min-h-[48px] items-center gap-2 text-[17px] font-semibold text-soot underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
                  >
                    <span className={`transition-transform ${showMoreSettings ? 'rotate-180' : ''}`}>
                      <ChevronDownIcon />
                    </span>
                    {showMoreSettings ? t('create.lessSettings') : t('create.moreSettings')}
                  </button>

              {showMoreSettings && (
              <div id="create-more-settings" className="mt-2 border-t border-paper-line">
              {/* Cycle Day Select */}
              <SettingBlock>
                <label htmlFor="cycle-day" className={settingLabelClass}>
                  {/* Treat bi-weekly like weekly for label */}
                  {(formData.cycleLength === 'weekly' || formData.cycleLength === 'bi-weekly')
                    ? 'Day of the week a round is due'
                    : 'Day of the month a round is due'}
                </label>
                <select
                  id="cycle-day"
                  aria-describedby="cycle-day-help"
                  value={formData.cycleDay.toString()}
                  onChange={(event) => {
                    const value = event.target.value;
                    // Treat bi-weekly like weekly for value update
                    if (formData.cycleLength === 'weekly' || formData.cycleLength === 'bi-weekly') {
                      handleInputChange('cycleDay', value as WeekDay);
                    } else {
                      handleInputChange('cycleDay', parseInt(value));
                    }
                  }}
                  className={`${settingFieldClass} mt-3 pe-10`}
                >
                  {/* Treat bi-weekly like weekly for options rendering */}
                  {(formData.cycleLength === 'weekly' || formData.cycleLength === 'bi-weekly')
                    ? WEEKDAYS.map(({ value, label }) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))
                    : MONTH_DAYS.map((day) => (
                        <option key={day} value={day.toString()}>
                          {day}{getDayOrdinal(day)}
                        </option>
                      ))}
                </select>
                <div id="cycle-day-help" className={settingHelpClass}>
                  {(formData.cycleLength === 'weekly' || formData.cycleLength === 'bi-weekly') ? (
                    <p>
                      Every round is due on this day of the week. Choose the day that suits your group, for example
                      the day after most members are paid.
                    </p>
                  ) : (
                    <>
                      <p>{dayOfMonthHintText ?? 'Select which day of the month contributions are due (or meetings occur)'}</p>
                      <p>Days 29 to 31 are left out so the day exists in every month.</p>
                    </>
                  )}
                </div>
              </SettingBlock>

              {/* Security Deposit */}
              <SettingBlock>
                {useCustomDeposit ? (
                  <label htmlFor="security-deposit-custom" className={settingLabelClass}>
                    Security deposit per person
                  </label>
                ) : (
                  <p id="security-deposit-label" className={settingLabelClass}>
                    Security deposit per person
                  </p>
                )}
                <p className="mt-1.5 text-[17px] text-soot">
                  <CoinAmountDisplay
                    usd={formData.securityDepositUSD}
                    sui={formData.securityDeposit}
                    local={formData.securityDepositLocal}
                    className="font-semibold"
                  />
                </p>

                {useCustomDeposit ? (
                  <div className="mt-3 flex items-center gap-2">
                    <span className="text-[17px] text-soot-2">{SUPPORTED_CURRENCIES[formData.selectedCurrency]?.symbol || '$'}</span>
                    <input
                      id="security-deposit-custom"
                      type="number"
                      inputMode="decimal"
                      aria-describedby="security-deposit-help"
                      value={formData.securityDepositLocal || ''}
                      onChange={async (e) => {
                        const value = e.target.value === '' ? 0 : parseFloat(e.target.value);
                        if (!isNaN(value)) {
                          setDepositOverridden(true);
                          await handleLocalInputChange('securityDepositLocal', value);
                        }
                      }}
                      placeholder={`Enter amount in ${formData.selectedCurrency}`}
                      className={settingFieldClass}
                      min="0"
                      step="0.01"
                    />
                    <span className="text-[17px] text-soot-2">{formData.selectedCurrency}</span>
                  </div>
                ) : (
                  <div className="mt-1 px-3.5">
                    {(() => {
                      // The range follows the contribution; without a
                      // usable one there is none to offer, so the track
                      // renders disabled rather than with invented bounds.
                      const depositRangeMax = depositSliderMax(
                        formData.contributionAmountLocal,
                        formData.securityDepositLocal,
                      );
                      if (depositRangeMax === null) {
                        return (
                          <div
                            className="relative flex h-11 w-full cursor-not-allowed select-none items-center opacity-50"
                            aria-disabled="true"
                          >
                            <div className="relative h-2 grow rounded-full bg-slate-200" />
                          </div>
                        );
                      }
                      return (
                        <Slider.Root
                          className="relative flex h-11 w-full touch-none select-none items-center"
                          value={[formData.securityDepositLocal]}
                          max={depositRangeMax}
                          step={getCurrencyIncrement(formData.selectedCurrency)}
                          onValueChange={async ([value]) => {
                            setDepositOverridden(true);
                            await handleLocalInputChange('securityDepositLocal', value);
                          }}
                        >
                          <Slider.Track className="relative h-2 grow rounded-full bg-slate-200">
                            <Slider.Range className="absolute h-full rounded-full bg-soot" />
                          </Slider.Track>
                          <Slider.Thumb
                            className="block h-7 w-7 rounded-full border-2 border-soot bg-white focus:outline-none focus-visible:ring-[3px] focus-visible:ring-gold"
                            aria-labelledby="security-deposit-label"
                            aria-describedby="security-deposit-help"
                          />
                        </Slider.Root>
                      );
                    })()}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => setUseCustomDeposit((custom) => !custom)}
                  className={`mt-2 ${buttonClass({ tone: 'quiet', size: 'sm' })}`}
                >
                  {useCustomDeposit ? 'Use the slider instead' : 'Type an amount instead'}
                </button>

                <div id="security-deposit-help" className={settingHelpClass}>
                  <p>
                    Each member pays this once, before the circle starts. We suggest half of one share; raise it if
                    your group wants each member to commit more.
                  </p>
                  <p>
                    It comes back to the member who paid it when the organizer closes the circle after everyone
                    has had their turn. It also comes back if the organizer removes them before the circle starts,
                    or if the circle is stopped or recovered.
                  </p>
                  <p>
                    {circleCoin === 'SUI'
                      ? 'Paid in SUI, at the amount set when the circle is created.'
                      : `Fixed in ${formData.selectedCurrency} value, paid in USDC (1 USDC ≈ US$1).`}
                  </p>
                </div>
              </SettingBlock>

              <SettingBlock id="create-away-period">
                <h3 className="text-[19px] font-semibold leading-snug text-soot">{AWAY_PROTECTION_COPY.title}</h3>
                <p className="mt-2 text-base leading-relaxed text-soot">
                  {AWAY_PROTECTION_COPY.intro} The away period is how long the circle may wait for you. If that many
                  days pass without you starting the circle, opening a round or starting a new lap, your members can
                  stop the circle, and stopping it gives every member their security deposit back.
                </p>

                <label htmlFor="auto-release-delay-days" className={`${settingLabelClass} mt-6`}>
                  {AWAY_PROTECTION_COPY.periodLabel}, in {AWAY_PROTECTION_COPY.periodUnit}
                </label>
                <div className="mt-3 flex items-center gap-3">
                  <input
                    id="auto-release-delay-days"
                    type="number"
                    inputMode="numeric"
                    aria-describedby="away-period-help"
                    min={defaultAwayPeriodDays}
                    max={MAX_AWAY_PERIOD_DAYS}
                    step={1}
                    value={selectedAutoReleaseDelayDays > 0 ? selectedAutoReleaseDelayDays : ''}
                    onChange={(e) => handleAutoReleaseDelayDaysChange(e.target.value)}
                    className={`${settingFieldClass} max-w-[160px]`}
                    placeholder={`${defaultAwayPeriodDays}`}
                  />
                  <span className="text-[17px] text-soot-2">{AWAY_PROTECTION_COPY.periodUnit}</span>
                </div>
                <div id="away-period-help" className={settingHelpClass}>
                  <p>{awayPeriodReason}</p>
                  <p>
                    Make it longer, up to {MAX_AWAY_PERIOD_DAYS} days, if your group plans long breaks between laps.{' '}
                    {AWAY_PROTECTION_COPY.onBody}
                  </p>
                </div>
                <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Quick picks for the away period">
                  {autoReleasePresetOptions.map((preset) => {
                    const presetDays = autoReleaseDelayMsToDays(preset.delayMs);
                    const isSelected = formData.autoReleaseDelayMs === preset.delayMs;
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => {
                          setFormData((prev) => ({
                            ...prev,
                            autoReleaseDelayMs: preset.delayMs,
                          }));
                        }}
                        className={settingChipClass(isSelected)}
                      >
                        {preset.label}: {presetDays} days
                      </button>
                    );
                  })}
                </div>

                <h4 className="mt-7 text-[17px] font-semibold text-soot">{AWAY_PROTECTION_COPY.howTitle}</h4>
                <ol className="mt-2 list-decimal space-y-2 ps-5 text-base leading-relaxed text-soot">
                  {awayProtectionSteps(formData.autoReleaseDelayMs || getDefaultAwayPeriodMs(formData.cycleLength)).map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ol>
                <p className="mt-3 text-base leading-relaxed text-soot">
                  Your delegate is the member who gets to act first if you are away.{' '}
                  {AWAY_PROTECTION_COPY.delegateNote}
                </p>
              </SettingBlock>
              </div>
              )}

                  {needsTestnetFunds && formData.cycleType === 'rotational' && (
                    /* Creating a circle is the organizer's first transaction, and on
                       testnet a fresh account has nothing to pay it with. Say so
                       here, before the button, with the same wording and faucet
                       link as the dashboard banner, instead of letting the
                       transaction fail afterwards with a raw RPC error. */
                    <div className="mt-6">
                      <Notice
                        tone="attention"
                        title={t('create.needsFundsTitle')}
                        action={
                          <a
                            href={`https://faucet.sui.io/?address=${userAddress || ''}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={buttonClass({ tone: 'ink', size: 'sm' })}
                          >
                            {t('create.openFaucet')}
                          </a>
                        }
                      >
                        {t('create.needsFundsBody')}
                      </Notice>
                    </div>
                  )}

                  <div className="mt-6">{problems}</div>
                </Question>
              )}

              {stepHint && wizardStep !== 'review' && (
                <p id="create-step-hint" role="alert" className="mt-4 text-base font-semibold text-camwood-700">
                  {stepHint}
                </p>
              )}

              {wizardStep !== 'kind' && (
                <BottomBar inline={wizardStep === 'review'}>
                  {returnToReview && wizardStep !== 'review' ? null : wizardIndex > 0 ? (
                    <Button tone="quiet" onClick={goBack} disabled={isCreating}>
                      Back
                    </Button>
                  ) : (
                    <Button tone="quiet" onClick={() => router.push('/dashboard')} disabled={isCreating}>
                      {t('create.cancel')}
                    </Button>
                  )}
                  {wizardStep === 'review' ? (
                    <Button tone="gold" type="submit" busy={isCreating} className="flex-1">
                      {isCreating ? t('create.submitting') : t('create.submit')}
                    </Button>
                  ) : (
                    <Button tone="gold" type="submit" className="flex-1">
                      {returnToReview ? 'Back to review' : 'Continue'}
                    </Button>
                  )}
                </BottomBar>
              )}
            </>
          )}
        </form>

        {!isGoal && (
          <aside className="hidden lg:block" aria-label="Your circle so far">
            <div className="sticky top-24">
              <CirclePreview
                seats={seatCount}
                name={formData.name.trim() || 'Your circle'}
                pot={potText}
                potNote={potNote}
                potInCoin={potInCoin}
                sentence={previewSentence}
              />
            </div>
          </aside>
        )}
      </div>

      {/* Premium upsell when smart goals are not on the caller's plan.
          Not mounted at all while goal pools are off: there is nothing to
          upsell when the door itself is closed. */}
      {goalPoolsEnabled && (
        <BillingUpsellModal
          open={showSmartGoalUpsell}
          onClose={() => setShowSmartGoalUpsell(false)}
          feature="smartGoals"
          title={t('billing.sharedGoals.title')}
          message={t('billing.sharedGoals.body')}
        />
      )}
    </Screen>
  );
}

// Icons
const ChevronDownIcon = () => (
  <svg width="12" height="12" viewBox="0 0 12 12" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path d="M2.5 4L6 7.5L9.5 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
  </svg>
);

// Add this helper function at the bottom with other utility functions
const getDayOrdinal = (day: number): string => {
  if (day > 3 && day < 21) return 'th';
  switch (day % 10) {
    case 1: return 'st';
    case 2: return 'nd';
    case 3: return 'rd';
    default: return 'th';
  }
};


// Add InfoIcon component
const InfoIcon = () => (
  <svg 
    width="14" 
    height="14" 
    viewBox="0 0 16 16" 
    fill="none" 
    xmlns="http://www.w3.org/2000/svg"
    className="text-gray-400 hover:text-gray-500 w-3.5 h-3.5 sm:w-4 sm:h-4"
  >
    <path 
      d="M8 16A8 8 0 1 1 8 0a8 8 0 0 1 0 16zm0-1.5a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13z" 
      fill="currentColor"
    />
    <path 
      d="M8 4a1 1 0 1 1 0-2 1 1 0 0 1 0 2zm0 9a1 1 0 0 1-1-1V7a1 1 0 1 0 2 0v5a1 1 0 0 1-1 1z" 
      fill="currentColor"
    />
  </svg>
);

const InfoTooltip = ({ children }: { children: React.ReactNode }) => (
  <Tooltip.Provider>
    <Tooltip.Root>
      <Tooltip.Trigger asChild>
        <span className="ml-1 sm:ml-1.5 inline-flex items-center cursor-help">
          <InfoIcon />
        </span>
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content
          className="z-50 max-w-xs rounded-xl border border-[#d9d0c4] bg-[#1d2533] px-2 sm:px-3 py-1.5 sm:py-2 text-xs text-white shadow-[0_18px_48px_-24px_rgba(15,23,42,0.55)] sm:text-sm"
          sideOffset={5}
        >
          <div className="space-y-1">
            {children}
          </div>
          <Tooltip.Arrow className="fill-[#1d2533]" />
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  </Tooltip.Provider>
);

// Add helper constants
const WEEKDAYS: { value: WeekDay; label: string }[] = [
  { value: 'monday', label: 'Monday' },
  { value: 'tuesday', label: 'Tuesday' },
  { value: 'wednesday', label: 'Wednesday' },
  { value: 'thursday', label: 'Thursday' },
  { value: 'friday', label: 'Friday' },
  { value: 'saturday', label: 'Saturday' },
  { value: 'sunday', label: 'Sunday' },
];

const MONTH_DAYS = Array.from({ length: 28 }, (_, i) => i + 1); 
