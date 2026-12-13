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
import { detectFundsArrival, type FundingBalances, type FundsArrival } from '@/lib/funds-arrival';
import {
  COUNTRY_OVERRIDE_OTHER,
  fetchRampGeo,
  getStoredCountryOverride,
  normalizeCountryCode,
} from '@/lib/ramp-geo';
import { getCurrentNetwork } from '@/services/network-config';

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
  done: 'Done',
  close: 'Close',
} as const;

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
   * the modal polls it while open and celebrates when either balance rises,
   * in that coin's own decimals (src/lib/funds-arrival.ts). It used to poll
   * one "USDC in whole units" number, so a SUI transfer was never noticed.
   */
  pollBalance?: () => Promise<FundingBalances>;
  onArrived?: (arrival: FundsArrival) => void;
  /**
   * The circle's coin. With it the subtitle and the network warning name
   * that coin only; without it (the dashboard, which is not about one
   * circle) they keep naming both coins.
   */
  coin?: GuideCoin;
}

export function ReceiveFundsModal({
  isOpen,
  onClose,
  walletAddress,
  pollBalance,
  onArrived,
  coin,
}: ReceiveFundsModalProps) {
  // 'failed' keeps the full address on screen until the modal closes, so it
  // can still be copied by hand after the toast is gone.
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  // The first paint is the unknown-country guide (Coinbase): the country is
  // read once the modal opens, and one that is not read stays unknown.
  const [exchange, setExchange] = useState<ExchangeId>(() => defaultExchangeForCountry(null));
  const [arrival, setArrival] = useState<FundsArrival | null>(null);
  const baselineRef = useRef<FundingBalances | null>(null);
  const mountedRef = useRef(true);
  const [guide] = useState(() => createExchangeGuideSelection(setExchange, () => mountedRef.current));
  // Testnet: exchanges can't send test USDC, so the sheet shows no exchange guide.
  const onTestnet = getCurrentNetwork() === 'testnet';

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Arrival watcher: capture a baseline when opened, then poll for an increase.
  useEffect(() => {
    if (!isOpen || !pollBalance) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const tick = async () => {
      try {
        const balances = await pollBalance();
        if (cancelled || !mountedRef.current) return;
        if (baselineRef.current === null) {
          baselineRef.current = balances;
        } else {
          const landed = detectFundsArrival(baselineRef.current, balances);
          if (landed) {
            setArrival(landed);
            onArrived?.(landed);
            return; // stop polling once funds land
          }
        }
      } catch {
        // transient RPC error — keep polling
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
      baselineRef.current = null;
      setCopyState('idle');
    }
  }, [isOpen]);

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
    setTimeout(() => {
      if (mountedRef.current) setCopyState((s) => (s === 'copied' ? 'idle' : s));
    }, 2200);
  };

  const active = EXCHANGES.find((e) => e.id === exchange) ?? EXCHANGES[0];
  const subtitle = coin ? STRINGS.coinSubtitle(coin) : STRINGS.subtitle;
  const networkWarning = `${coin ? STRINGS.coinNetworkWarning(coin) : STRINGS.networkWarning} ${STRINGS.lookalikeNetworks}`;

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
        {arrival !== null && (
          <div className="mb-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-center">
            <div className="text-2xl">🎉</div>
            <p className="mt-1 text-sm font-semibold text-emerald-800">
              {STRINGS.arrivedPrefix}
              {arrival.label}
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

        {/* QR + address */}
        <div className="flex flex-col items-center rounded-2xl border border-slate-200 bg-slate-50 p-4">
          <div className="rounded-xl bg-white p-3 shadow-sm">
            <QRCodeSVG value={walletAddress} size={160} level="M" />
          </div>
          <p className="mt-3 text-xs font-medium uppercase tracking-wider text-slate-500">
            {STRINGS.yourAddress}
          </p>
          <p className="mt-1 break-all text-center font-mono text-sm text-slate-800">
            {groupAddress(walletAddress)}
          </p>
          <button
            type="button"
            onClick={handleCopy}
            className="mt-3 w-full rounded-full bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
          >
            {copyState === 'copied' ? STRINGS.copied : STRINGS.copy}
          </button>
          {copyState !== 'idle' && (
            <p
              className={`mt-2 break-all text-center font-mono text-[11px] text-slate-500 ${
                copyState === 'failed' ? 'select-all' : ''
              }`}
            >
              {walletAddress}
            </p>
          )}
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
        {pollBalance && arrival === null && (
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
