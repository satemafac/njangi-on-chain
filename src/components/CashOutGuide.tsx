// CashOutGuide.tsx — guided "send to your exchange" (off-ramp) flow.
//
// The reverse of ReceiveFundsModal: a member sends USDC (or SUI) FROM their
// in-app wallet TO a centralized exchange deposit address, then sells to fiat
// (P2P XAF via MTN MoMo / Orange Money in Cameroon, or bank in the diaspora).
//
// This is a guided WRAPPER around a send — it validates and confirms, then
// calls the injected `onSend`. It never holds funds or keys itself. The safety
// affordances (checksum echo, forced confirmations, test-small default, "Sui
// needs no memo") exist because wrong-address / wrong-network sends are the #1
// way users lose money moving off-chain.
//
// i18n TODO: strings collected in STRINGS for a later extraction pass.

import React, { useMemo, useState } from 'react';
import { Sheet } from '@/components/njangi/Sheet';
import { Button, buttonClass } from '@/components/njangi/Button';
import { Notice } from '@/components/njangi/layout';

const STRINGS = {
  title: 'Cash out',
  subtitle: 'Send to your exchange, then sell to your local currency',
  asset: 'Asset to send',
  destination: 'Exchange deposit address',
  destinationHint: 'Paste the USDC deposit address from your exchange (Sui network).',
  amount: 'Amount',
  max: 'Max',
  testFirst: 'Send a small test first',
  checklistTitle: 'Before you send',
  confirmChecksum:
    'I checked the first 4 and last 4 characters match my exchange deposit address',
  confirmFromExchange: 'This address is from my exchange’s USDC deposit page',
  confirmNetwork: 'I selected the Sui network on the exchange',
  noMemo: 'Sui does not use a memo/tag — you don’t need one.',
  send: 'Send',
  sending: 'Sending…',
  cancel: 'Cancel',
  close: 'Close',
  p2pTitle: 'After it arrives on the exchange',
  p2p:
    'Sell your USDC (or convert to USDT) and cash out in XAF via P2P — MTN Mobile Money or Orange Money. Use high-rating merchants and confirm the mobile-money payment is actually in your account before releasing.',
  invalidAddress: 'Enter a valid Sui address (0x followed by 64 hex characters).',
  overBalance: 'Amount exceeds your available balance.',
  balanceUnavailable:
    "We couldn't load your balance, so this amount can't be checked. Refresh your balance on the dashboard and try again.",
  successPrefix: 'Sent! Digest: ',
} as const;

type Coin = 'USDC' | 'SUI';

const SUI_ADDR_RE = /^0x[0-9a-fA-F]{64}$/;

export interface CashOutGuideProps {
  isOpen: boolean;
  onClose: () => void;
  availableUsdc: number;
  availableSui: number;
  /** The balances above are not a reading (the read failed): show no figure and block sending. */
  balancesUnavailable?: boolean;
  onSend: (args: {
    toAddress: string;
    amount: number;
    /**
     * The amount exactly as typed, for converting to base units. Printing
     * `amount` back out gives "5e-7" below 0.000001, which no exact parser
     * reads as an amount.
     */
    amountText: string;
    coin: Coin;
  }) => Promise<{ digest?: string } | void>;
}

export function CashOutGuide({
  isOpen,
  onClose,
  availableUsdc,
  availableSui,
  balancesUnavailable = false,
  onSend,
}: CashOutGuideProps) {
  const [coin, setCoin] = useState<Coin>('USDC');
  const [toAddress, setToAddress] = useState('');
  const [amount, setAmount] = useState('');
  const [ackChecksum, setAckChecksum] = useState(false);
  const [ackFromExchange, setAckFromExchange] = useState(false);
  const [ackNetwork, setAckNetwork] = useState(false);
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const available = coin === 'USDC' ? availableUsdc : availableSui;
  const trimmed = toAddress.trim();
  const addressValid = SUI_ADDR_RE.test(trimmed);
  const amountNum = Number(amount);
  const amountValid =
    !balancesUnavailable && Number.isFinite(amountNum) && amountNum > 0 && amountNum <= available;

  const checksumEcho = useMemo(() => {
    if (!addressValid) return null;
    return `${trimmed.slice(0, 6)}…${trimmed.slice(-6)}`;
  }, [trimmed, addressValid]);

  const canSend =
    addressValid &&
    amountValid &&
    ackChecksum &&
    ackFromExchange &&
    ackNetwork &&
    !sending;

  if (!isOpen) return null;

  const reset = () => {
    setToAddress('');
    setAmount('');
    setAckChecksum(false);
    setAckFromExchange(false);
    setAckNetwork(false);
    setResult(null);
    setError(null);
  };

  const handleClose = () => {
    reset();
    onClose();
  };

  const handleSend = async () => {
    if (!canSend) return;
    setSending(true);
    setError(null);
    try {
      const res = await onSend({ toAddress: trimmed, amount: amountNum, amountText: amount.trim(), coin });
      const digest = res && 'digest' in res ? res.digest : undefined;
      setResult(digest || 'submitted');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Send failed');
    } finally {
      setSending(false);
    }
  };

  const field =
    'w-full rounded-xl border border-slate-300 bg-white px-3.5 py-3 text-[17px] text-soot placeholder:text-soot-3 focus:border-soot focus:outline-none focus-visible:ring-2 focus-visible:ring-gold';

  return (
    <Sheet
      open
      onClose={handleClose}
      title={STRINGS.title}
      description={STRINGS.subtitle}
      dismissible={!sending}
      footer={
        result ? (
          <Button tone="ink" full onClick={handleClose}>
            {STRINGS.close}
          </Button>
        ) : (
          <Button tone="gold" full onClick={handleSend} disabled={!canSend} busy={sending}>
            {sending ? STRINGS.sending : STRINGS.send}
          </Button>
        )
      }
    >
      {result ? (
        <div className="space-y-4">
          <Notice tone="done" role="status">
            <p className="break-all font-medium">
              {STRINGS.successPrefix}
              {result}
            </p>
          </Notice>
          <div>
            <h3 className="text-[17px] font-semibold">{STRINGS.p2pTitle}</h3>
            <p className="mt-1.5 text-base leading-relaxed text-soot-2">{STRINGS.p2p}</p>
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Asset toggle */}
          <div>
            <p id="cash-out-asset" className="mb-2 text-base font-semibold">{STRINGS.asset}</p>
            <div className="flex gap-2" role="group" aria-labelledby="cash-out-asset">
              {(['USDC', 'SUI'] as Coin[]).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCoin(c)}
                  aria-pressed={coin === c}
                  className={`min-h-[52px] flex-1 rounded-2xl border px-3 py-2 text-[17px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold focus-visible:ring-offset-2 focus-visible:ring-offset-paper ${
                    coin === c
                      ? 'border-soot bg-soot text-paper'
                      : 'border-slate-300 bg-white text-soot hover:border-slate-400'
                  }`}
                >
                  {c}
                  <span className="ms-1.5 text-[15px] font-normal opacity-80">
                    ({balancesUnavailable
                      ? '—'
                      : (c === 'USDC' ? availableUsdc : availableSui).toLocaleString(undefined, {
                          maximumFractionDigits: 4,
                        })})
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Destination address */}
          <div>
            <label htmlFor="cash-out-address" className="mb-2 block text-base font-semibold">
              {STRINGS.destination}
            </label>
            <textarea
              id="cash-out-address"
              value={toAddress}
              onChange={(e) => setToAddress(e.target.value)}
              rows={3}
              dir="ltr"
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              placeholder="0x…"
              aria-describedby="cash-out-address-hint"
              className={`${field} resize-none break-all font-mono text-base leading-relaxed`}
            />
            <p id="cash-out-address-hint" className="mt-1.5 text-[15px] leading-relaxed text-soot-2">{STRINGS.destinationHint}</p>
            {trimmed.length > 0 && !addressValid && (
              <p className="mt-1.5 text-[15px] font-medium text-camwood-700" role="alert">{STRINGS.invalidAddress}</p>
            )}
            {checksumEcho && (
              <p className="mt-2 rounded-xl bg-paper-sunk px-3.5 py-2.5 font-mono text-base text-soot" dir="ltr">
                → <span className="font-semibold">{checksumEcho}</span>
              </p>
            )}
          </div>

          {/* Amount */}
          <div>
            <label htmlFor="cash-out-amount" className="mb-2 block text-base font-semibold">
              {STRINGS.amount}
            </label>
            <div className="flex gap-2">
              <input
                id="cash-out-amount"
                type="number"
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                className={`${field} min-w-0 font-semibold`}
              />
              <button
                type="button"
                onClick={() => setAmount(String(available))}
                disabled={balancesUnavailable}
                className={buttonClass({ tone: 'quiet', size: 'sm' })}
              >{STRINGS.max}</button>
            </div>
            <button
              type="button"
              onClick={() => setAmount(coin === 'USDC' ? '2' : '1')}
              className="mt-1 inline-flex min-h-[44px] items-center text-base font-medium text-soot underline decoration-slate-300 underline-offset-4 hover:decoration-soot focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
            >
              {STRINGS.testFirst}
            </button>
            {balancesUnavailable ? (
              <p className="mt-1 text-[15px] leading-relaxed text-amber-800">{STRINGS.balanceUnavailable}</p>
            ) : (
              amount.length > 0 && !amountValid && (
                <p className="mt-1 text-[15px] font-medium text-camwood-700" role="alert">{STRINGS.overBalance}</p>
              )
            )}
          </div>

          {/* Confirmation checklist */}
          <div className="rounded-2xl bg-paper-sunk p-4" role="group" aria-labelledby="cash-out-checklist">
            <p id="cash-out-checklist" className="mb-1 text-base font-semibold">{STRINGS.checklistTitle}</p>
            {[
              { checked: ackChecksum, set: setAckChecksum, label: STRINGS.confirmChecksum },
              { checked: ackFromExchange, set: setAckFromExchange, label: STRINGS.confirmFromExchange },
              { checked: ackNetwork, set: setAckNetwork, label: STRINGS.confirmNetwork },
            ].map((row, i) => (
              <label key={i} className="flex min-h-[44px] cursor-pointer items-start gap-3 py-2 text-base leading-snug text-soot">
                <input
                  type="checkbox"
                  checked={row.checked}
                  onChange={(e) => row.set(e.target.checked)}
                  className="mt-0.5 h-5 w-5 shrink-0 rounded border-slate-400 accent-soot focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
                />
                <span>{row.label}</span>
              </label>
            ))}
            <p className="mt-2 text-[15px] leading-relaxed text-soot-2">{STRINGS.noMemo}</p>
          </div>

          {error && (
            <Notice tone="danger" role="alert">
              <p>{error}</p>
            </Notice>
          )}
        </div>
      )}
    </Sheet>
  );
}

export default CashOutGuide;
