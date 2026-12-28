// PayoutCelebration.tsx — the moment a member collects their turn.
//
// Spec: marketing/handoff/inbox/003-founder-moments-spec/SPEC.md §2–3.
//
// Copy rules, enforced by wording here and by `npm run check:copy`:
//  * A payout is the member's OWN turn — their circle's contributions coming
//    to them on schedule. Never "winnings", "profits", "returns", "growth",
//    "earned". Say "your turn", "your payout".
//  * The card opens after the payout has been collected, so its heading says
//    that: "You've been paid." ("It's your turn." read as a step still to do.)
//  * Dignified, not casino: one heading, the facts, two actions.
//  * No auto-posting anywhere. "Share" copies a plain-text card the member
//    pastes wherever they choose.
//  * "Share your story" is a quote with an explicit marketing-consent
//    checkbox; nothing is stored without it (see /api/testimonials).
//
// Visual language is the design system's sheet (docs/design-system.md): a
// bottom sheet on a phone, a centred panel on a larger screen. The moment
// itself is the ring closing in gold around the amount, once; with reduced
// motion the ring is simply closed.

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import * as Dialog from '@radix-ui/react-dialog';
import { CheckCircle2, Copy, MessageSquareQuote, PlusCircle, X } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { copyToClipboard, manualCopyMessage } from '@/lib/copy-to-clipboard';
import { buildShareText } from '@/lib/payout-share-text';
import { buttonClass, WovenBand } from '@/components/njangi';

export interface PayoutCelebrationProps {
  open: boolean;
  onClose: () => void;
  /** Formatted amount, e.g. "50 USDC". Circle currency only — no local estimate. */
  amount: string;
  /**
   * The circle-wide round number (round-number.ts), as the panel header
   * shows it; null when it could not be worked out, and then the card shows
   * no round rather than a dash.
   */
  roundNo: number | null;
  circleName?: string;
  circleId: string;
  /** Transaction digest of the claim; used so the moment shows once per payout. */
  txDigest?: string | null;
}

const QUOTE_MIN = 12;
const QUOTE_MAX = 600;

export function PayoutCelebration({
  open,
  onClose,
  amount,
  roundNo,
  circleName,
  circleId,
}: PayoutCelebrationProps) {
  const [mode, setMode] = useState<'moment' | 'story' | 'thanks'>('moment');
  const [quote, setQuote] = useState('');
  const [consent, setConsent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduceMotion(mq.matches);
  }, []);

  useEffect(() => {
    if (open) {
      setMode('moment');
      setQuote('');
      setConsent(false);
    }
  }, [open]);

  const onCopyCard = useCallback(async () => {
    const text = buildShareText({ amount, roundNo: roundNo ?? '', circleName });
    const outcome = await copyToClipboard(text);
    if (outcome === 'failed') {
      toast(manualCopyMessage('Share text', text), { duration: 8000 });
    } else {
      toast.success('Copied. Paste it wherever you like.');
    }
  }, [amount, roundNo, circleName]);

  const onSubmitStory = useCallback(async () => {
    const trimmed = quote.trim();
    if (trimmed.length < QUOTE_MIN) {
      toast.error(`A few more words — at least ${QUOTE_MIN} characters.`);
      return;
    }
    if (!consent) {
      toast.error('Tick the consent box so we know we may share your story.');
      return;
    }
    setSubmitting(true);
    try {
      const resp = await fetch('/api/testimonials', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ circleId, quote: trimmed, consentMarketing: true }),
      });
      if (!resp.ok) {
        const body = (await resp.json().catch(() => ({}))) as { message?: string };
        toast.error(body.message ?? 'Could not save your story right now.');
        return;
      }
      setMode('thanks');
    } catch {
      toast.error('Could not save your story right now.');
    } finally {
      setSubmitting(false);
    }
  }, [quote, consent, circleId]);

  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="sheet-scrim fixed inset-0 z-[80] bg-night/60" />
        <Dialog.Content
          className="sheet-up fixed inset-x-0 bottom-0 z-[81] flex max-h-[92dvh] flex-col overflow-hidden rounded-t-[28px] bg-paper text-soot shadow-2xl focus:outline-none sm:inset-0 sm:m-auto sm:h-fit sm:max-h-[86dvh] sm:max-w-md sm:rounded-[28px]"
          aria-describedby="payout-celebration-desc"
        >
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {mode === 'moment' ? (
            <>
              {/* The pot, come round to its member: the ring closes in gold
                  once, and stays closed. With reduced motion it is simply
                  closed. */}
              <div className="bg-night px-6 pb-5 pt-6 text-center text-mist">
                <div className="relative mx-auto h-36 w-36">
                  <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90" aria-hidden>
                    <circle cx="60" cy="60" r="52" fill="none" stroke="#2B251D" strokeWidth="9" />
                    <circle
                      cx="60"
                      cy="60"
                      r="52"
                      fill="none"
                      stroke="#E8B04B"
                      strokeWidth="9"
                      strokeLinecap="round"
                      strokeDasharray="327"
                      strokeDashoffset="0"
                      style={reduceMotion ? undefined : { animation: 'njangi-ring-close 0.9s cubic-bezier(0.3, 0, 0.2, 1) both' }}
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center px-6">
                    <CheckCircle2 aria-hidden className="h-6 w-6 text-gold" />
                    <span className="mt-1.5 font-display text-2xl font-bold leading-none tracking-tight [overflow-wrap:anywhere]">
                      {amount}
                    </span>
                  </div>
                  {!reduceMotion ? (
                    <style>{`@keyframes njangi-ring-close { from { stroke-dashoffset: 327; } to { stroke-dashoffset: 0; } }`}</style>
                  ) : null}
                </div>
              </div>
              <WovenBand />
              <div className="px-6 pb-6 pt-6">
              <Dialog.Title className="pe-8 font-display text-[1.75rem] font-bold leading-tight text-soot">
                You&apos;ve been paid.
              </Dialog.Title>
              <Dialog.Description
                id="payout-celebration-desc"
                className="mt-2 text-base leading-relaxed text-soot-2"
              >
                Your circle paid in, and the pot came to you on schedule. Nobody held it
                along the way.
              </Dialog.Description>

              <dl className="mt-5 divide-y divide-paper-line border-y border-paper-line text-base">
                <div className="flex items-baseline justify-between gap-5 py-3">
                  <dt className="text-soot-2">Your payout</dt>
                  <dd className="text-end font-semibold text-soot">{amount}</dd>
                </div>
                {roundNo !== null ? (
                  <div className="flex items-baseline justify-between gap-5 py-3">
                    <dt className="text-soot-2">Round</dt>
                    <dd className="text-end font-semibold text-soot">{roundNo}</dd>
                  </div>
                ) : null}
                {circleName ? (
                  <div className="flex items-baseline justify-between gap-5 py-3">
                    <dt className="text-soot-2">Circle</dt>
                    <dd className="min-w-0 text-end font-semibold text-soot [overflow-wrap:anywhere]">{circleName}</dd>
                  </div>
                ) : null}
              </dl>

              <p className="mt-4 text-base leading-relaxed text-soot-2">
                It is in your wallet now.
              </p>

              <div className="mt-6 flex flex-col gap-3">
                <button
                  type="button"
                  onClick={onClose}
                  className={buttonClass({ tone: 'gold', full: true })}
                >
                  Done
                </button>
                <button
                  type="button"
                  onClick={() => setMode('story')}
                  className={buttonClass({ tone: 'quiet', full: true })}
                >
                  <MessageSquareQuote aria-hidden className="h-4 w-4" />
                  Share your story
                </button>
                <div className="flex flex-col gap-3 sm:flex-row">
                  <Link
                    href="/create-circle"
                    onClick={onClose}
                    className={`${buttonClass({ tone: 'quiet', size: 'sm' })} flex-1`}
                  >
                    <PlusCircle aria-hidden className="h-4 w-4" />
                    Start your own circle
                  </Link>
                  <button
                    type="button"
                    onClick={onCopyCard}
                    className={`${buttonClass({ tone: 'quiet', size: 'sm' })} flex-1`}
                  >
                    <Copy aria-hidden className="h-4 w-4" />
                    Copy share text
                  </button>
                </div>
                <p className="text-center text-sm leading-relaxed text-soot-3">
                  We never post on your behalf. Sharing is always your choice.
                </p>
              </div>
              </div>
            </>
          ) : null}

          {mode === 'story' ? (
            <div className="px-6 pb-6 pt-7">
              <Dialog.Title className="pe-8 font-display text-[1.75rem] font-bold leading-tight text-soot">
                What has your circle meant to you?
              </Dialog.Title>
              <Dialog.Description
                id="payout-celebration-desc"
                className="mt-2 text-base leading-relaxed text-soot-2"
              >
                A sentence or two, in your own words. Real stories from real circles
                are how other families find out this exists.
              </Dialog.Description>
              <textarea
                value={quote}
                onChange={(e) => setQuote(e.target.value.slice(0, QUOTE_MAX))}
                rows={4}
                maxLength={QUOTE_MAX}
                placeholder="For example: I run our family circle from Maryland now, and nobody has to hold the cash anymore."
                aria-label="Your story"
                className="mt-4 w-full rounded-2xl border border-slate-300 bg-white p-3 text-base leading-relaxed text-soot outline-none focus-visible:border-soot focus-visible:ring-2 focus-visible:ring-gold"
              />
              <div className="mt-1 text-end text-sm text-soot-3">
                {quote.trim().length}/{QUOTE_MAX}
              </div>
              <label className="mt-3 flex items-start gap-3 rounded-2xl bg-paper-sunk p-4 text-[15px] leading-relaxed text-soot-2">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => setConsent(e.target.checked)}
                  className="mt-0.5 h-5 w-5 shrink-0 accent-[#1A150F]"
                />
                <span>
                  I agree that Njangi On-Chain may quote this story, with my first name
                  or anonymously, in its own materials. I can withdraw this at any time
                  from my record page, and it will not be used after that.
                </span>
              </label>
              <div className="mt-5 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={() => setMode('moment')}
                  className={buttonClass({ tone: 'quiet' })}
                >
                  Back
                </button>
                <button
                  type="button"
                  onClick={onSubmitStory}
                  disabled={submitting || !consent || quote.trim().length < QUOTE_MIN}
                  className={buttonClass({ tone: 'ink' })}
                >
                  {submitting ? 'Saving…' : 'Share my story'}
                </button>
              </div>
            </div>
          ) : null}

          {mode === 'thanks' ? (
            <div className="px-6 pb-6 pt-7">
              <Dialog.Title className="pe-8 font-display text-[1.75rem] font-bold leading-tight text-soot">
                Thank you.
              </Dialog.Title>
              <Dialog.Description
                id="payout-celebration-desc"
                className="mt-2 text-base leading-relaxed text-soot-2"
              >
                Your story is saved. A person reads every one before anything is shared,
                and you can withdraw it from your record page whenever you like.
              </Dialog.Description>
              <div className="mt-6 flex justify-end">
                <button
                  type="button"
                  onClick={onClose}
                  className={buttonClass({ tone: 'ink' })}
                >
                  Done
                </button>
              </div>
            </div>
          ) : null}

          </div>
          <Dialog.Close asChild>
            <button
              type="button"
              onClick={onClose}
              className={`absolute end-3 top-3 flex h-11 w-11 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold ${mode === 'moment' ? 'text-mist hover:bg-white/10' : 'text-soot-2 hover:bg-paper-sunk'}`}
            >
              <X aria-hidden className="h-5 w-5" />
              <span className="sr-only">Close</span>
            </button>
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export default PayoutCelebration;
