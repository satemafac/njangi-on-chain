// ApplePayCheckout: "Buy USDC with Apple Pay" inside Add funds.
//
// The member types an amount and sees Coinbase's price (a quote from our
// order route). Continue creates ONE order and frames its single-use link:
// Coinbase's own checkout, from https://pay.coinbase.com, asks for the
// buyer's contact details and takes the Apple Pay payment. This component
// never sees any of them. It only reads the checkout's postMessage events
// (src/lib/apple-pay-checkout.ts), and removes the frame as soon as the
// payment went through, so a second tap cannot buy twice.
//
// Each of those events also counts as activity for the idle sign-out: taps
// and typing inside Coinbase's frame never reach our window, so without
// them a member in the middle of a purchase would look idle.
//
// The USDC goes to the signed-in member's own wallet: the server takes the
// address from the session. walletAddress here only says which account the
// page shows, and the server refuses it if that is not the signed-in one.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { buttonClass } from './njangi/Button';
import { getPrivacyEmail } from '@/lib/constants';
import { reportActivity } from '@/lib/idle-activity';
import {
  CHECKOUT_COPY,
  COINBASE_AGREEMENTS,
  COINBASE_PAY_ORIGIN,
  ORDER_ROUTE,
  PRIVACY_POLICY_PATH,
  checkoutEventFrom,
  checkoutStateAfter,
  parseDollarAmount,
  quoteLines,
  type CheckoutQuote,
  type CheckoutState,
} from '@/lib/apple-pay-checkout';

interface ApplePayCheckoutProps {
  walletAddress: string;
}

type RouteAnswer =
  | { ok: true; body: { quote?: CheckoutQuote; paymentLinkUrl?: string } }
  | { ok: false; message: string; canRetry: boolean };

/** One call to the order route. A failure to reach it is never a refusal. */
async function callOrderRoute(body: Record<string, unknown>): Promise<RouteAnswer> {
  try {
    const response = await fetch(ORDER_ROUTE, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
    });
    const payload = (await response.json().catch(() => null)) as
      | { message?: unknown; error?: unknown; requiresReauth?: unknown; quote?: CheckoutQuote; paymentLinkUrl?: string }
      | null;
    if (response.ok && payload) return { ok: true, body: payload };
    if (payload?.requiresReauth === true) {
      return { ok: false, message: CHECKOUT_COPY.signInAgain, canRetry: false };
    }
    const notHere = payload?.error === 'NOT_AVAILABLE_HERE' || payload?.error === 'UNSUPPORTED_REGION';
    return {
      ok: false,
      message: typeof payload?.message === 'string' && payload.message ? payload.message : CHECKOUT_COPY.notNow,
      canRetry: !notHere,
    };
  } catch {
    return { ok: false, message: CHECKOUT_COPY.notNow, canRetry: true };
  }
}

export function ApplePayCheckout({ walletAddress }: ApplePayCheckoutProps) {
  const [state, setState] = useState<CheckoutState>({ kind: 'amount' });
  const privacyEmail = getPrivacyEmail();
  const [amountInput, setAmountInput] = useState('');
  const [quote, setQuote] = useState<CheckoutQuote | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [pricing, setPricing] = useState(false);
  const [opening, setOpening] = useState(false);
  // The double-tap guard: a ref, so a second tap in the same render cannot
  // create a second order before `opening` re-renders the button disabled.
  const openingRef = useRef(false);
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;

  const amount = parseDollarAmount(amountInput);

  // Price the typed amount, after a short pause in typing. A newer amount
  // makes an older answer stale, and it is dropped.
  useEffect(() => {
    setQuote(null);
    setQuoteError(null);
    if (state.kind !== 'amount' || amount === null) return;
    let current = true;
    const timer = setTimeout(async () => {
      setPricing(true);
      const answer = await callOrderRoute({ walletAddress, paymentAmount: amount.toFixed(2), quote: true });
      if (!current) return;
      setPricing(false);
      if (answer.ok && answer.body.quote) setQuote(answer.body.quote);
      else setQuoteError(answer.ok ? CHECKOUT_COPY.notNow : answer.message);
    }, 400);
    return () => {
      current = false;
      clearTimeout(timer);
      setPricing(false);
    };
  }, [amount, walletAddress, state.kind]);

  // Coinbase's checkout events, from its frame only.
  useEffect(() => {
    if (state.kind !== 'paying') return;
    const onMessage = (message: MessageEvent) => {
      const event = checkoutEventFrom(message, frameRef.current?.contentWindow);
      if (!event) return;
      // A step inside Coinbase's frame, where the idle sign-out sees nothing.
      reportActivity();
      const next = checkoutStateAfter(stateRef.current, event);
      if (next) setState(next);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [state.kind]);

  // One order per tap: the link is single-use, so a retry is a new order.
  const startCheckout = useCallback(async () => {
    if (amount === null || openingRef.current) return;
    openingRef.current = true;
    setOpening(true);
    const answer = await callOrderRoute({ walletAddress, paymentAmount: amount.toFixed(2) });
    openingRef.current = false;
    setOpening(false);
    const url = answer.ok ? answer.body.paymentLinkUrl : undefined;
    if (answer.ok && typeof url === 'string' && url.startsWith(`${COINBASE_PAY_ORIGIN}/`)) {
      setState({ kind: 'paying', url });
      return;
    }
    setState({
      kind: 'stopped',
      message: answer.ok ? CHECKOUT_COPY.notNow : answer.message,
      canRetry: answer.ok ? true : answer.canRetry,
    });
  }, [amount, walletAddress]);

  return (
    <div className="rounded-2xl border border-paper-line bg-white p-4">
      <p className="text-[17px] font-semibold text-soot">
        {CHECKOUT_COPY.heading} <span className="font-normal text-soot-2">· {CHECKOUT_COPY.usOnly}</span>
      </p>
      <p className="mt-1 text-[15px] leading-relaxed text-soot-2">{CHECKOUT_COPY.seller}</p>

      {state.kind === 'amount' && (
        <div className="mt-3">
          <p className="mb-3 text-[15px] leading-relaxed text-soot-2" data-testid="apple-pay-data-notice">
            {CHECKOUT_COPY.dataNotice}{' '}
            <a
              href={PRIVACY_POLICY_PATH}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-slate-900 underline"
            >
              {CHECKOUT_COPY.dataNoticeLink}
            </a>
            {privacyEmail ? (
              <>
                {' '}
                <span data-testid="apple-pay-privacy-contact">
                  {CHECKOUT_COPY.privacyContact}{' '}
                  <a href={`mailto:${privacyEmail}`} className="font-medium text-slate-900 underline">
                    {privacyEmail}
                  </a>
                </span>
              </>
            ) : null}
          </p>
          <label className="block text-base font-semibold text-soot" htmlFor="apple-pay-amount">
            {CHECKOUT_COPY.amountLabel}
          </label>
          <input
            id="apple-pay-amount"
            inputMode="decimal"
            autoComplete="off"
            className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-3 text-[17px] font-semibold text-soot placeholder:font-normal placeholder:text-soot-3 focus:border-soot focus:outline-none focus-visible:ring-2 focus-visible:ring-gold"
            placeholder="25"
            value={amountInput}
            onChange={(e) => setAmountInput(e.target.value)}
          />
          <p className="mt-1.5 text-[15px] text-soot-2">{CHECKOUT_COPY.amountHint}</p>
          {pricing && <p className="mt-2 text-[15px] text-soot-2" role="status">{CHECKOUT_COPY.pricing}</p>}
          {quote && (
            <ul className="mt-3 space-y-1 text-base text-soot">
              {Object.values(quoteLines(quote)).map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          )}
          {quoteError && <p className="mt-2 text-[15px] leading-relaxed text-amber-800" role="alert">{quoteError}</p>}
          <p className="mt-3 text-[15px] leading-relaxed text-soot-2" data-testid="apple-pay-agreements">
            {CHECKOUT_COPY.agreementLead}{' '}
            {COINBASE_AGREEMENTS.map((doc, index) => (
              <React.Fragment key={doc.href}>
                {index > 0 && (index === COINBASE_AGREEMENTS.length - 1 ? ' and ' : ', ')}
                <a
                  href={doc.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium text-slate-900 underline"
                >
                  {doc.label}
                </a>
              </React.Fragment>
            ))}
            .
          </p>
          <button
            type="button"
            onClick={startCheckout}
            disabled={amount === null || quote === null || opening}
            className={`${buttonClass({ tone: 'ink', full: true })} mt-3`}
          >
            {opening ? CHECKOUT_COPY.opening : CHECKOUT_COPY.continue}
          </button>
        </div>
      )}

      {state.kind === 'paying' && (
        <div className="mt-3">
          <iframe
            ref={frameRef}
            src={state.url}
            title="Coinbase checkout"
            allow="payment"
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"
            referrerPolicy="no-referrer"
            className="h-[560px] w-full rounded-2xl border border-paper-line"
          />
          <button
            type="button"
            onClick={() => setState({ kind: 'amount' })}
            className={`${buttonClass({ tone: 'quiet', size: 'sm', full: true })} mt-3`}
          >
            {CHECKOUT_COPY.cancel}
          </button>
        </div>
      )}

      {state.kind === 'sent' && (
        <div className="mt-3 rounded-2xl bg-leaf-50 px-4 py-3.5 text-base leading-relaxed text-leaf-800" role="status">
          <p className="font-semibold">{CHECKOUT_COPY.sent}</p>
          <p className="mt-1">{CHECKOUT_COPY.sentNext}</p>
        </div>
      )}

      {state.kind === 'stopped' && (
        <div className="mt-3 rounded-2xl bg-amber-50 px-4 py-3.5 text-base leading-relaxed text-amber-900" role="alert">
          <p>{state.message}</p>
          {state.canRetry && (
            <button
              type="button"
              onClick={() => setState({ kind: 'amount' })}
              className={`${buttonClass({ tone: 'ink', size: 'sm' })} mt-3`}
            >
              {CHECKOUT_COPY.tryAgain}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export default ApplePayCheckout;
