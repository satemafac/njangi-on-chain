// ReceiveFundsModal.tsx — the PRIMARY funding flow.
//
// Njangi On-Chain is non-custodial: users fund their in-app zkLogin Sui wallet
// by withdrawing USDC directly from a centralized exchange over the Sui
// network. There is no fiat ramp in this path. This modal shows the wallet
// address (QR + copy), pins the correct network, walks the user through their
// exchange, and watches for the incoming transfer so a first-timer never
// stares at a static screen wondering if it worked.
//
// VERIFIED FACTS encoded below (live-checked 2026-07; Bybit and Coinbase
// rechecked 2026-12-10):
//   - USDC withdrawal over the Sui network works on Binance, Coinbase, OKX,
//     KuCoin, Gate, Kraken. It does NOT work on Bitget (no USDC-Sui rail) —
//     those users withdraw SUI and swap in-app instead.
//   - Bybit suspended its USDC withdrawals on the Sui network as of
//     2026-12-10, so it is not offered.
//   - Coinbase offers no Sui network in New York, for buying or for sending
//     (checked 2026-12-10), and holds bank deposits before they can be sent,
//     so its steps start with a debit-card purchase.
//   - NO exchange supports USDT over the Sui network (Tether isn't issued on
//     Sui). Cameroon path: buy USDT on Binance P2P (XAF via MTN MoMo / Orange
//     Money) -> convert USDT->USDC on the exchange -> withdraw USDC on Sui.
//
// The guide opens on Coinbase for the US or an unknown country (a failed or
// malformed country read is unknown, never a guessed country) and on Binance
// everywhere else. On testnet it shows no exchange guide: exchanges can't
// send test USDC, so the member asks the circle's organizer for test funds.
//
// i18n TODO: strings are collected in STRINGS for a later extraction pass.

import React, { useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { toast } from 'react-hot-toast';
import { copyToClipboard, manualCopyMessage } from '@/lib/copy-to-clipboard';
import {
  detectFundsArrival,
  fundsWatchFor,
  fundsWatchStep,
  guideLinesAfter,
  NO_GUIDE_LINES,
  sameCoveredAmount,
  type AmountDuePurpose,
  type FundingBalances,
  type FundsArrival,
  type FundsWatch,
  type GuideAmountDue,
  type GuideLines,
} from '@/lib/funds-arrival';
import {
  COUNTRY_OVERRIDE_OTHER,
  fetchRampGeo,
  getStoredCountryOverride,
  normalizeCountryCode,
} from '@/lib/ramp-geo';
import { getCurrentNetwork } from '@/services/network-config';
import { applePayDeployed, applePayOffered } from '@/lib/apple-pay-checkout';
import { ApplePayCheckout } from '@/components/ApplePayCheckout';

/**
 * Whether this opening offers the Apple Pay checkout (applePayOffered). With
 * the Coinbase flag off or on testnet, nothing is fetched. A failed geo read
 * offers nothing.
 */
export async function readApplePayOffer(
  readGeo: typeof fetchRampGeo = fetchRampGeo,
): Promise<boolean> {
  if (!applePayDeployed()) return false;
  try {
    return applePayOffered(await readGeo());
  } catch {
    return false;
  }
}

/** The coin a circle settles in; with it the guide names only that coin. */
export type GuideCoin = 'USDC' | 'SUI';

/** How the steps name the network: some apps label it SUI. */
const SUI_NETWORK_NAME = 'Sui (some apps show SUI)';

const STRINGS = {
  title: 'Add funds',
  subtitle: 'Transfer USDC or SUI from your exchange to this wallet',
  networkWarning:
    'Send only USDC or SUI, over the Sui network. Sending a different asset or network can permanently lose your funds.',
  coinSubtitle: (coin: GuideCoin) => `Transfer ${coin} from your exchange to this wallet`,
  coinNetworkWarning: (coin: GuideCoin) =>
    `Send only ${coin}, on the Sui network. Sending a different asset or network can permanently lose your funds.`,
  /** Follows the "send only" sentence, with or without a coin. */
  lookalikeNetworks:
    'The Aptos, Starknet and NEAR networks also accept this address format, and money sent on them is lost.',
  yourAddress: 'Your Sui wallet address',
  copy: 'Copy address',
  copied: 'Address copied',
  /** Names the address in the "copy it by hand" message. */
  addressLabel: 'wallet address',
  chooseExchange: 'Where are your funds?',
  steps: 'Steps',
  testFirst:
    'Sending for the first time? Send a small test amount (e.g. 2 USDC) first, confirm it arrives below, then send the rest.',
  /** Every exchange but Coinbase gets this in place of the small-test tip. */
  minWithdrawal:
    'Minimum withdrawals run about 1 to 3 USDC plus a network fee. Fund monthly in one transfer to keep fees small.',
  /** Testnet shows no exchange guide: exchanges can't send test USDC. */
  testnet:
    'This is the test network. Exchanges can’t send test USDC, so ask your circle’s organizer for test funds.',
  watching: 'Watching for your transfer…',
  arrivedPrefix: 'Received ',
  arrivedSuffix: ' — you’re funded!',
  /** By the address when an amount is due: "Send at least 25 USDC". */
  sendAtLeast: (amount: string) => `Send at least ${amount}`,
  /** The amount due was not read, or does not check out: no amount, and never "enough". */
  amountUnknown:
    'This guide couldn’t check the amount due, so it can’t tell you when you have enough. Check the amount on the circle page before you send.',
  /** A rise while the amount due is unknown, nothing is due, or the amount is not covered yet: what landed, nothing more. */
  receivedOnly: (amount: string) => `Received ${amount}.`,
  done: 'Done',
  close: 'Close',
  /** The disclosure the QR sits in, closed by default: for sending from a phone or another device. */
  otherDevice: 'Sending from another device?',
} as const;

/** How long the Copy button says "Address copied" before it reads "Copy address" again. */
const COPIED_LABEL_MS = 2200;

/**
 * The guide's line when the wallet covers the amount due: the member has
 * enough to pay that payment, named for what it is (a security deposit is
 * never called the share), never that anything was paid. Pay checks the
 * balance again before it builds.
 */
export function fundsCoveredMessage(amount: string, purpose: AmountDuePurpose | null): string {
  const payment =
    purpose === 'deposit' ? 'your security deposit' : purpose === 'share' ? 'your share' : 'the amount due';
  return `You have enough to pay ${payment}: your wallet holds at least ${amount}. Nothing has been paid yet, and Pay checks your balance again before it sends anything.`;
}

/**
 * What the guide watches for, from what it is told is due. Left out (the
 * dashboard), it is the rise watch, read without calling into the watcher
 * module (src/lib/funds-arrival.ts), so the dashboard's guide paints with
 * no more of it than before amountDue. Any value given, an unknown or
 * malformed one too, is read by fundsWatchFor, which never takes it for one
 * left out.
 */
function guideWatchFor(amountDue: unknown): FundsWatch {
  return amountDue === undefined ? { kind: 'rise' } : fundsWatchFor(amountDue);
}

export type ExchangeId = 'binance' | 'coinbase' | 'okx' | 'kucoin' | 'other';

interface ExchangeGuide {
  id: ExchangeId;
  label: string;
  /** Whether this exchange can withdraw USDC over the Sui network. */
  usdcOverSui: boolean;
  steps: string[];
  note?: string;
}

const EXCHANGES: ExchangeGuide[] = [
  {
    id: 'binance',
    label: 'Binance',
    usdcOverSui: true,
    steps: [
      'Open Binance → Wallet → Withdraw → select USDC.',
      'Paste your address (below) as the recipient.',
      `For the network, choose ${SUI_NETWORK_NAME}.`,
      'Enter the amount and confirm.',
    ],
    note:
      'In Cameroon: buy USDT on Binance P2P (XAF via MTN MoMo / Orange Money), convert USDT → USDC in Spot, then withdraw USDC on the Sui network.',
  },
  {
    id: 'coinbase',
    label: 'Coinbase',
    usdcOverSui: true,
    steps: [
      'Buy USDC with a debit card first; bank deposits are held before you can send.',
      'Open Coinbase → your USDC balance → Send.',
      'Paste your address (below) as the recipient.',
      `For the network, choose ${SUI_NETWORK_NAME}. Do not send on Ethereum/Base.`,
      'Enter the amount and confirm.',
    ],
    note: 'Coinbase can’t buy or send USDC on the Sui network in New York.',
  },
  {
    id: 'okx',
    label: 'OKX',
    usdcOverSui: true,
    steps: [
      'Open OKX → Assets → Withdraw → USDC → On-chain.',
      'Paste your address (below).',
      `For the network, choose ${SUI_NETWORK_NAME}.`,
      'Enter the amount and confirm.',
    ],
  },
  {
    id: 'kucoin',
    label: 'KuCoin',
    usdcOverSui: true,
    steps: [
      'Open KuCoin → Assets → Withdraw → USDC.',
      'Paste your address (below).',
      `For the network, choose ${SUI_NETWORK_NAME}.`,
      'Enter the amount and confirm.',
    ],
  },
  {
    id: 'other',
    label: 'Other exchange',
    usdcOverSui: false,
    steps: [
      'First check your exchange supports withdrawing USDC on the Sui network.',
      `If it does: withdraw USDC, paste your address, and for the network choose ${SUI_NETWORK_NAME}.`,
      'If it does NOT (e.g. Bitget): withdraw SUI instead, then use the in-app swap to convert a little SUI to USDC.',
    ],
    note:
      'No exchange can send USDT over Sui. If you only have USDT, convert it to USDC (or withdraw SUI) first.',
  },
];

function groupAddress(addr: string): string {
  if (!addr || addr.length < 14) return addr;
  return `${addr.slice(0, 8)}…${addr.slice(-8)}`;
}

/**
 * The full address in groups of four characters from the first one ("0x01",
 * then the next four, …), the last group shorter when the length is not a
 * multiple of four. Only what is shown is grouped: the copied text stays the
 * exact address. An empty address gives no groups, not a placeholder.
 */
function addressGroupsOfFour(addr: string): string[] {
  const groups: string[] = [];
  for (let i = 0; i < addr.length; i += 4) groups.push(addr.slice(i, i + 4));
  return groups;
}

/**
 * The exchange the guide opens on for a country: Coinbase for the US or an
 * unknown country (unread, malformed, or ZZ, the "unknown" override),
 * Binance everywhere else.
 */
export function defaultExchangeForCountry(country: string | null | undefined): ExchangeId {
  const code = normalizeCountryCode(country);
  if (code === null || code === COUNTRY_OVERRIDE_OTHER || code === 'US') return 'coinbase';
  return 'binance';
}

/** The tip under the steps: a small test transfer on Coinbase, the usual minimum elsewhere. */
export function guidanceFor(id: ExchangeId): string {
  return id === 'coinbase' ? STRINGS.testFirst : STRINGS.minWithdrawal;
}

/**
 * The country the ramp picker reads (src/lib/ramp-geo.ts): the member's
 * stored override, else the one GET /api/onramp/geo detected. Null when
 * neither was read: a failed, refused or malformed geo answer is an unknown
 * country, never a guessed one, and no guess is taken from the browser
 * language.
 */
export async function readGuideCountry(): Promise<string | null> {
  const override = getStoredCountryOverride();
  if (override !== null) return override;
  const geo = await fetchRampGeo();
  return geo === null ? null : geo.country;
}

/** Which exchange the guide shows, across openings of the modal. */
export interface ExchangeGuideSelection {
  /**
   * Starts an opening: shows the unknown-country guide (Coinbase) at once,
   * then the read country's default unless the member picked an exchange
   * during this opening. A read that fails, rejects or throws is an unknown
   * country, so an earlier opening's exchange never survives it. Gives the
   * function that ends the opening: a read settling after it is dropped.
   */
  open: (readCountry?: () => Promise<string | null>) => () => void;
  /** The member's pick, kept for the rest of this opening. */
  pick: (id: ExchangeId) => void;
}

/**
 * The component's opening effect calls only open() and its picker only
 * pick(), so this is the whole of how the exchange is chosen.
 */
export function createExchangeGuideSelection(
  setExchange: (id: ExchangeId) => void,
  isMounted: () => boolean = () => true,
): ExchangeGuideSelection {
  let pickedThisOpening = false;
  return {
    open(readCountry = readGuideCountry) {
      let current = true;
      pickedThisOpening = false;
      setExchange(defaultExchangeForCountry(null));
      const settle = (country: string | null) => {
        if (!current || !isMounted() || pickedThisOpening) return;
        setExchange(defaultExchangeForCountry(country));
      };
      let read: Promise<string | null>;
      try {
        read = Promise.resolve(readCountry());
      } catch {
        // A read that throws is an unknown country, as one that fails is.
        read = Promise.resolve(null);
      }
      void read.then(settle, () => settle(null));
      return () => {
        current = false;
      };
    },
    pick(id) {
      pickedThisOpening = true;
      setExchange(id);
    },
  };
}

export interface ReceiveFundsModalProps {
  isOpen: boolean;
  onClose: () => void;
  walletAddress: string;
  /**
   * Optional live balance getter: SUI and USDC in base units. When provided,
   * the modal polls it while open. Without amountDue it celebrates when
   * either balance rises, in that coin's own decimals (src/lib/funds-arrival.ts);
   * with an amount due it says the wallet has enough only when that coin's
   * balance covers it (fundsCover). It used to poll one "USDC in whole units"
   * number, so a SUI transfer was never noticed.
   */
  pollBalance?: () => Promise<FundingBalances>;
  /** Called when a balance rises, and only without amountDue (the dashboard). */
  onArrived?: (arrival: FundsArrival) => void;
  /**
   * The circle's coin. With it the subtitle and the network warning name
   * that coin only; without it (the dashboard, which is not about one
   * circle) they keep naming both coins.
   */
  coin?: GuideCoin;
  /**
   * What the member is asked to pay (GuideAmountDue, src/lib/funds-arrival.ts):
   * - an amount in its coin's base units, and the payment it is for: the
   *   guide shows "Send at least X" by the address, and says the wallet has
   *   enough only when that coin's live balance is at least X. Every read is
   *   compared with the amount, the first one too, so funds that landed in
   *   the exchange app or before a reload count. A rise that does not cover
   *   it (a small test transfer) shows only what landed, and the "enough"
   *   line goes when a later read no longer covers the amount or fails.
   * - `{ status: 'unknown' }`: the amount was not read. No amount line, never
   *   "funded" or "enough": only what landed, and a line saying the amount
   *   due could not be checked.
   * - `{ status: 'none' }`: nothing is due now. Only what landed.
   * Left out (the dashboard), the guide keeps its rise detection. A value
   * that does not validate is unknown, never left out. The guide only reads
   * balances; it never starts a payment.
   */
  amountDue?: GuideAmountDue;
  /**
   * Called once per opening, the first time the balance covers amountDue:
   * enough to pay, never a payment.
   */
  onCovered?: () => void;
}

export function ReceiveFundsModal({
  isOpen,
  onClose,
  walletAddress,
  pollBalance,
  onArrived,
  coin,
  amountDue,
  onCovered,
}: ReceiveFundsModalProps) {
  // After a copy the full address stays on screen in groups of four until the
  // modal closes: 'copied' so it can be checked against the exchange, and
  // 'failed' so it can still be copied by hand after the toast is gone.
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  // The Copy button's label, kept apart from copyState: it says "Address
  // copied" for COPIED_LABEL_MS after a copy, while the grouped address stays.
  const [copyLabel, setCopyLabel] = useState<'copy' | 'copied'>('copy');
  const copyLabelTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The first paint is the unknown-country guide (Coinbase): the country is
  // read once the modal opens, and one that is not read stays unknown.
  const [exchange, setExchange] = useState<ExchangeId>(() => defaultExchangeForCountry(null));
  const [arrival, setArrival] = useState<FundsArrival | null>(null);
  // "Enough" and what landed, as the latest read supports them
  // (guideLinesAfter). "Enough" shows only while it was read for the amount
  // still due.
  const [lines, setLines] = useState<GuideLines>(NO_GUIDE_LINES);
  const baselineRef = useRef<FundingBalances | null>(null);
  // The arrival watcher reads these through refs, so its dependency list
  // stays as it is and a changed amount due reaches the next read.
  const amountDueRef = useRef(amountDue);
  amountDueRef.current = amountDue;
  const onCoveredRef = useRef(onCovered);
  onCoveredRef.current = onCovered;
  const coveredNotifiedRef = useRef(false);
  const mountedRef = useRef(true);
  const [guide] = useState(() => createExchangeGuideSelection(setExchange, () => mountedRef.current));
  // Testnet: exchanges can't send test USDC, so the sheet shows no exchange guide.
  const onTestnet = getCurrentNetwork() === 'testnet';
  // Apple Pay checkout, read fresh each opening (readApplePayOffer).
  const [applePay, setApplePay] = useState(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Arrival watcher. The first read of each opening is the baseline, and
  // what rose over it is what landed (detectFundsArrival). With an amount
  // due, every read is also compared with that amount (fundsCover), the
  // first one too: only a read that covers it says "enough", and one that
  // does not shows only what landed. The "enough" line follows the latest
  // read: a read that no longer covers the amount, or that fails, takes it
  // away. While the amount is unknown, or nothing is due, a rise is only
  // "received". Without amountDue (the dashboard) a rise is the arrival, as
  // before, and polling stops there.
  useEffect(() => {
    if (!isOpen || !pollBalance) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const tick = async () => {
      try {
        const balances = await pollBalance();
        if (cancelled || !mountedRef.current) return;
        const watch = guideWatchFor(amountDueRef.current);
        const baseline = baselineRef.current;
        const landed = baseline === null ? null : detectFundsArrival(baseline, balances);
        // Throws when the balance of the coin due does not read (fundsCover).
        const step = fundsWatchStep(watch, landed, balances);
        if (baseline === null) baselineRef.current = balances;
        if (step.kind === 'arrived') {
          setArrival(step.arrival);
          onArrived?.(step.arrival);
          return; // stop polling once funds land
        }
        // Enough to pay, nothing paid, only while this read covers the
        // amount; otherwise only what landed. Polling goes on, so the lines
        // keep following the live balance and the amount due.
        setLines((previous) => guideLinesAfter(previous, watch, step));
        if (step.kind === 'covered' && !coveredNotifiedRef.current) {
          coveredNotifiedRef.current = true;
          onCoveredRef.current?.();
        }
      } catch {
        // The balance was not read: it is not a zero one, and it no longer
        // supports "enough". Keep polling.
        if (!cancelled && mountedRef.current) {
          setLines((previous) => guideLinesAfter(previous, guideWatchFor(amountDueRef.current), null));
        }
      }
      if (!cancelled) timer = setTimeout(tick, 8000);
    };

    tick();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [isOpen, pollBalance, onArrived]);

  // Reset arrival and copy state each time the modal is reopened.
  useEffect(() => {
    if (isOpen) {
      setArrival(null);
      setLines(NO_GUIDE_LINES);
      baselineRef.current = null;
      coveredNotifiedRef.current = false;
      setCopyState('idle');
      setCopyLabel('copy');
      if (copyLabelTimerRef.current) clearTimeout(copyLabelTimerRef.current);
      copyLabelTimerRef.current = null;
    }
  }, [isOpen]);

  // Whether this opening offers Apple Pay checkout. Hidden until read; a
  // failed read never offers it.
  useEffect(() => {
    if (!isOpen || onTestnet) return;
    let current = true;
    setApplePay(false);
    void readApplePayOffer().then((offered) => {
      if (current && mountedRef.current) setApplePay(offered);
    });
    return () => {
      current = false;
    };
  }, [isOpen, onTestnet]);

  // Each opening starts on the unknown-country guide (Coinbase) and moves to
  // the read country's default unless the member picked an exchange during
  // this opening; a failed read stays unknown (createExchangeGuideSelection).
  // Kept apart from the arrival watcher, whose dependency list is unchanged.
  useEffect(() => {
    if (!isOpen || onTestnet) return;
    return guide.open();
  }, [isOpen, onTestnet, guide]);

  if (!isOpen) return null;

  const handleCopy = async () => {
    // The helper runs first, inside the click, while the browser still counts
    // it as a user gesture. It falls back to execCommand when the Clipboard
    // API refuses (unfocused document, in-app browsers) and never throws.
    const outcome = await copyToClipboard(walletAddress);
    if (!mountedRef.current) return;
    if (outcome === 'failed') {
      setCopyState('failed');
      toast.error(manualCopyMessage(STRINGS.addressLabel, walletAddress), { duration: 12000 });
      return;
    }
    setCopyState('copied');
    // Only the label goes back: the grouped address stays until the modal closes.
    setCopyLabel('copied');
    if (copyLabelTimerRef.current) clearTimeout(copyLabelTimerRef.current);
    copyLabelTimerRef.current = setTimeout(() => {
      copyLabelTimerRef.current = null;
      if (mountedRef.current) setCopyLabel('copy');
    }, COPIED_LABEL_MS);
  };

  const active = EXCHANGES.find((e) => e.id === exchange) ?? EXCHANGES[0];
  const subtitle = coin ? STRINGS.coinSubtitle(coin) : STRINGS.subtitle;
  const networkWarning = `${coin ? STRINGS.coinNetworkWarning(coin) : STRINGS.networkWarning} ${STRINGS.lookalikeNetworks}`;
  // What is due, as the props say now. A covered line shows only while it
  // was read for this amount; "funded" only without amountDue.
  const watch = guideWatchFor(amountDue);
  const coveredShown =
    watch.kind === 'amount' &&
    sameCoveredAmount(lines.covered, { symbol: watch.due.symbol, baseUnits: watch.due.baseUnits, purpose: watch.purpose });
  const arrivalShown = watch.kind === 'rise' ? arrival : null;
  // What landed, never "funded" or "enough": while the amount is unknown,
  // nothing is due, or the balance does not cover the amount yet.
  const receivedShown = watch.kind !== 'rise' && !coveredShown ? lines.received : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={STRINGS.title}
      onClick={onClose}
    >
      <div
        className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-5 shadow-xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-start justify-between">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">{STRINGS.title}</h2>
            <p className="text-sm text-slate-500">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            aria-label={STRINGS.close}
          >
            ✕
          </button>
        </div>

        {/* Arrival success state */}
        {arrivalShown !== null && (
          <div className="mb-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-center">
            <div className="text-2xl">🎉</div>
            <p className="mt-1 text-sm font-semibold text-emerald-800">
              {STRINGS.arrivedPrefix}
              {arrivalShown.label}
              {STRINGS.arrivedSuffix}
            </p>
            <button
              type="button"
              onClick={onClose}
              className="mt-3 rounded-full bg-emerald-600 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
            >
              {STRINGS.done}
            </button>
          </div>
        )}

        {/* Enough to pay what is due, never that anything was paid */}
        {coveredShown && watch.kind === 'amount' && (
          <div className="mb-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-center">
            <p className="text-sm font-semibold text-emerald-800">{fundsCoveredMessage(watch.label, watch.purpose)}</p>
            <button
              type="button"
              onClick={onClose}
              className="mt-3 rounded-full bg-emerald-600 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
            >
              {STRINGS.done}
            </button>
          </div>
        )}

        {/* What landed while the amount is unknown, nothing is due, or it is not covered yet: never "funded" */}
        {receivedShown !== null && (
          <div className="mb-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-center">
            <p className="text-sm font-semibold text-slate-800">{STRINGS.receivedOnly(receivedShown.label)}</p>
          </div>
        )}

        {/* QR + address */}
        <div className="flex flex-col items-center rounded-2xl border border-slate-200 bg-slate-50 p-4">
          {/* First in the box since the QR moved into the fold below: the box's padding is its only top spacing. */}
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
            {STRINGS.yourAddress}
          </p>
          <p className="mt-1 break-all text-center font-mono text-sm text-slate-800">
            {groupAddress(walletAddress)}
          </p>
          {watch.kind === 'amount' && (
            <p className="mt-2 text-center text-sm font-semibold text-slate-900">{STRINGS.sendAtLeast(watch.label)}</p>
          )}
          {watch.kind === 'unknown' && (
            <p className="mt-2 text-center text-xs text-amber-800">{STRINGS.amountUnknown}</p>
          )}
          <button
            type="button"
            onClick={handleCopy}
            className="mt-3 w-full rounded-full bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
          >
            {copyState === 'copied' && copyLabel === 'copied' ? STRINGS.copied : STRINGS.copy}
          </button>
          {copyState !== 'idle' && (
            <p
              className={`mt-2 break-all text-center font-mono text-[11px] text-slate-500 ${
                copyState === 'failed' ? 'select-all' : ''
              }`}
            >
              {/* Groups of four set apart by margin, with no space characters, so a
                  hand selection after a failed copy is still the exact address. */}
              {addressGroupsOfFour(walletAddress).map((group, i) => (
                <span key={i} className={i === 0 ? 'inline-block' : 'ml-1 inline-block'}>
                  {group}
                </span>
              ))}
            </p>
          )}
          {/* The QR, for sending from another device: folded, closed by default. */}
          <details className="mt-3 w-full text-center">
            <summary className="cursor-pointer text-sm font-medium text-slate-700 underline-offset-4 hover:underline">
              {STRINGS.otherDevice}
            </summary>
            <div className="mt-3 flex justify-center">
              <div className="rounded-xl bg-white p-3 shadow-sm">
                <QRCodeSVG value={walletAddress} size={160} level="M" />
              </div>
            </div>
          </details>
        </div>

        {/* Non-dismissable network warning */}
        <div className="mt-4 flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3">
          <span aria-hidden className="text-base">⚠️</span>
          <p className="text-xs font-medium text-amber-800">{networkWarning}</p>
        </div>

        {/* Testnet: exchanges can't send test USDC, so no exchange picker or steps. */}
        {onTestnet ? (
          <p className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
            {STRINGS.testnet}
          </p>
        ) : (
          <>
            {/* Apple Pay checkout (Coinbase), only where it is offered */}
            {applePay && (
              <div className="mt-4">
                <ApplePayCheckout walletAddress={walletAddress} />
              </div>
            )}

            {/* Exchange picker */}
            <div className="mt-4">
              <p className="mb-2 text-sm font-semibold text-slate-700">{STRINGS.chooseExchange}</p>
              <div className="flex flex-wrap gap-2">
                {EXCHANGES.map((e) => (
                  <button
                    key={e.id}
                    type="button"
                    onClick={() => guide.pick(e.id)}
                    className={`rounded-full border px-3 py-1.5 text-sm ${
                      exchange === e.id
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400'
                    }`}
                  >
                    {e.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Steps for the chosen exchange */}
            <div className="mt-3 rounded-2xl border border-slate-200 p-4">
              {!active.usdcOverSui && (
                <div className="mb-3 rounded-lg bg-slate-100 p-2 text-xs text-slate-600">
                  Not every exchange can send USDC over Sui. If yours can’t, withdraw SUI and swap a
                  little to USDC in the app.
                </div>
              )}
              <ol className="list-decimal space-y-1.5 pl-5 text-sm text-slate-700">
                {active.steps.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ol>
              {active.note && (
                <p className="mt-3 rounded-lg bg-blue-50 p-2 text-xs text-blue-800">{active.note}</p>
              )}
            </div>

            {/* Guidance: a small test transfer on Coinbase, the usual minimum elsewhere */}
            <p className="mt-3 text-xs text-slate-500">{guidanceFor(active.id)}</p>
          </>
        )}

        {/* Live watcher hint */}
        {pollBalance && arrivalShown === null && !coveredShown && (
          <div className="mt-4 flex items-center justify-center gap-2 text-sm text-slate-500">
            <span className="inline-block h-3 w-3 animate-pulse rounded-full bg-emerald-500" />
            {STRINGS.watching}
          </div>
        )}
      </div>
    </div>
  );
}

export default ReceiveFundsModal;
