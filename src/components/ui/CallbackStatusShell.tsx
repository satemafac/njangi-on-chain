import React from 'react';
import Link from 'next/link';
import { LegalFooter } from '../LegalFooter';
import { RotationRing, WovenBand, type RingSeat } from '@/components/njangi';

/** Seats around a pot, three of them gold: the ring at the size of a letter. */
export function NjangiMark({ className = '' }: { className?: string }) {
  const seats = Array.from({ length: 8 }, (_, i) => {
    const a = (i / 8) * 2 * Math.PI;
    return { x: Math.round((16 + 11 * Math.sin(a)) * 100) / 100, y: Math.round((16 - 11 * Math.cos(a)) * 100) / 100 };
  });
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={className}>
      <circle cx="16" cy="16" r="4.5" fill="#E8B04B" />
      {seats.map((s, i) => (
        <circle key={i} cx={s.x} cy={s.y} r="2.6" fill={i < 3 ? '#E8B04B' : 'none'} stroke={i < 3 ? '#E8B04B' : '#988C7B'} strokeWidth="1.4" />
      ))}
    </svg>
  );
}

/** The mark and the name, as the top of every black screen carries them. */
export function NjangiWordmark({ href }: { href: string }) {
  return (
    <Link
      href={href}
      aria-label="Njangi On-Chain: home"
      className="-ms-1 flex min-h-[44px] items-center gap-2 rounded-full px-1 text-mist focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
    >
      <NjangiMark className="h-7 w-7 shrink-0" />
      <span className="font-display text-[1.375rem] font-bold leading-none tracking-tight">Njangi</span>
    </Link>
  );
}

/**
 * The brand's ring: six seats that spell the name. `filled` seats have paid
 * in, so on the callback screen the pot fills as the sign-in advances.
 */
export function BrandRing({ filled = 2, className = '' }: { filled?: number; className?: string }) {
  const letters = ['N', 'J', 'A', 'N', 'G', 'I'];
  const done = filled >= letters.length;
  const seats: RingSeat[] = letters.map((name, i) => ({
    id: `seat-${i}`,
    name,
    turn: done || i < filled ? 'collected' : i === filled ? 'current' : 'upcoming',
    paid: i < filled,
  }));
  return (
    <div aria-hidden className={className}>
      <RotationRing seats={seats} label="" />
    </div>
  );
}

/**
 * One calm black screen for everything around signing in: the sign-in page,
 * the return from Google, Facebook or Apple, and "not available here". The
 * name at the top, one column in the middle, the legal links and the hem at
 * the bottom. `header={false}` where the app's own top bar is already shown.
 */
export function AuthScreen({
  children,
  controls,
  header = true,
}: {
  children: React.ReactNode;
  /** Top bar, end side: the language switch on the sign-in page. */
  controls?: React.ReactNode;
  header?: boolean;
}) {
  return (
    <div
      className={`flex flex-col bg-night text-mist ${
        header ? 'min-h-[100dvh]' : 'min-h-[calc(100dvh-3.5rem-var(--tabbar))]'
      }`}
    >
      {header && (
        <header className="mx-auto flex h-14 w-full max-w-6xl shrink-0 items-center justify-between gap-3 px-4 sm:px-8">
          <NjangiWordmark href="/" />
          {controls}
        </header>
      )}
      <main className="mx-auto flex w-full max-w-[26rem] flex-1 flex-col justify-center px-5 py-6">{children}</main>
      <footer className="shrink-0 px-5 pb-6">
        <LegalFooter tone="dark" className="justify-center text-sm" />
      </footer>
      <WovenBand />
    </div>
  );
}

type CallbackTone = 'processing' | 'success' | 'error';

type CallbackStatusShellProps = {
  tone: CallbackTone;
  /** What is happening now. On an error it is the headline. */
  status: string;
  progress: number;
  /** One sentence under the headline: what happened, or what to do. */
  helper: string;
  /** A second sentence for an outcome that needs one (a blocked wallet). */
  note?: React.ReactNode;
  /** Shown on an error: how to start again from this tab. */
  action?: React.ReactNode;
};

function clampProgress(progress: number) {
  return Math.max(0, Math.min(progress, 100));
}

/**
 * Coming back from Google, Facebook or Apple. Three outcomes, each saying
 * what happened and what to do next:
 *  - signing in: wait, keep the page open (the ring fills as it goes);
 *  - signed in: nothing to do, the app opens;
 *  - did not finish: why, that this tab is not signed in, and the way to
 *    start again.
 */
export function CallbackStatusShell({
  tone,
  status,
  progress,
  helper,
  note,
  action,
}: CallbackStatusShellProps) {
  const normalizedProgress = clampProgress(progress);
  const isError = tone === 'error';
  const isSuccess = tone === 'success';
  const filled = isSuccess ? 6 : isError ? 0 : Math.min(5, Math.floor((normalizedProgress / 100) * 6));

  const headline = isError ? status : isSuccess ? 'You are signed in' : 'Signing you in';

  return (
    <AuthScreen>
      <div className={isError ? 'text-start' : 'text-center'}>
        <BrandRing filled={filled} className={`w-28 ${isError ? 'opacity-60' : 'mx-auto'}`} />
        <h1 className="mt-6 font-display text-[2rem] font-bold leading-[1.1] tracking-tight">{headline}</h1>
        <p className="mt-3 text-[17px] leading-relaxed text-mist-2">{helper}</p>
        {note ? <p className="mt-2 text-[17px] leading-relaxed text-mist-2">{note}</p> : null}

        {isError ? (
          <div className="mt-6 border-t border-night-line pt-6">
            <p className="text-base leading-relaxed text-mist-2">
              This sign-in didn&apos;t finish, so this tab isn&apos;t signed in.
              Start a new sign-in from this tab.
            </p>
            {action ? <div className="mt-5">{action}</div> : null}
          </div>
        ) : (
          <>
            {/* The ring is the progress: no second bar for the same fact. */}
            {/* The step in progress, announced as it changes. */}
            <p role="status" className="mt-4 min-h-[1.5rem] text-[15px] text-mist-3">
              {isSuccess ? '' : status}
            </p>
          </>
        )}
      </div>
    </AuthScreen>
  );
}
