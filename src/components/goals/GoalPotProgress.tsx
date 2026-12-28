import React, { useEffect, useRef, useState, type ReactNode } from 'react';

export interface GoalPotProgressProps {
  /** Progress toward the goal, 0-100. Values outside the range are clamped. */
  percent: number;
  /** Width and height of the ring in px. */
  size?: number;
  /** Headline under the ring, e.g. the goal amount or a date. */
  primaryLabel?: string;
  /** Supporting line under the headline, e.g. "12 of 50 USDC". */
  secondaryLabel?: string;
  /** The goal's name, above the ring. */
  title?: string;
  /** 'amount' fills with gold (money in the pot); 'date' fills with ink (time passing). */
  goalKind?: 'amount' | 'date';
  /** Show the full, reached state regardless of percent. */
  achieved?: boolean;
  /** Animate the fill and the count-up. Defaults to true. */
  animate?: boolean;
  /** 'night' on the black stage, 'paper' (default) everywhere else. */
  tone?: 'night' | 'paper';
  /** What the picture says, for screen readers, when the labels under it are left out. */
  label?: string;
  /** Shown inside the pot in place of the percent, e.g. the amount collected. */
  center?: ReactNode;
  className?: string;
}

const TONES = {
  night: { thread: '#4A4135', track: '#2B251D', ink: '#F8F1E4', time: '#B9AD98', gold: '#E8B04B', text: 'text-mist', sub: 'text-mist-2' },
  paper: { thread: '#CFC2AB', track: '#EBE1CF', ink: '#1A150F', time: '#5C5244', gold: '#DFA236', text: 'text-soot', sub: 'text-soot-2' },
} as const;

const R = 56;
const CIRCUMFERENCE = 2 * Math.PI * R;

/**
 * A shared goal's pot, seen from above, in the same hand as the rotation
 * ring: a stitched thread around a pot whose rim fills as money comes in.
 * There are no seats, because a goal has no turns.
 *
 * Gold is money in the pot, so only an amount goal fills with gold. A goal
 * that pays out on a date fills with ink as the days pass.
 *
 * Purely presentational: callers compute `percent` (collected / target, or
 * elapsed time for a date goal) and pass the labels.
 */
export default function GoalPotProgress({
  percent,
  size = 168,
  primaryLabel,
  secondaryLabel,
  title,
  goalKind = 'amount',
  achieved = false,
  animate = true,
  tone = 'paper',
  center,
  label,
  className = '',
}: GoalPotProgressProps) {
  const c = TONES[tone];
  const target = Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 0));
  const isFull = achieved || target >= 100;

  // Count-up: the shown value drives both the rim and the number.
  const [displayP, setDisplayP] = useState(animate ? 0 : target);
  const fromRef = useRef(animate ? 0 : target);
  useEffect(() => {
    const reduce =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!animate || reduce) {
      setDisplayP(target);
      fromRef.current = target;
      return;
    }
    const from = fromRef.current;
    let raf = 0;
    let startTs = 0;
    const dur = 700;
    const step = (now: number) => {
      if (!startTs) startTs = now;
      const t = Math.min(1, (now - startTs) / dur);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplayP(from + (target - from) * eased);
      if (t < 1) {
        raf = requestAnimationFrame(step);
      } else {
        fromRef.current = target;
      }
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, animate]);

  const shown = Math.max(0, Math.min(100, displayP));
  // Keep a sliver visible once anything lands, so the pot never looks empty
  // after the first contribution.
  const effectiveP = shown > 0 && shown < 3 ? 3 : shown;
  const showCheck = isFull && shown >= 99.5;
  const fill = goalKind === 'date' && !isFull ? c.time : c.gold;
  const large = size >= 150;

  return (
    <div className={`flex flex-col items-center ${className}`}>
      {title ? (
        <p className={`mb-2 max-w-[16rem] truncate text-center text-[15px] font-semibold ${c.text}`}>{title}</p>
      ) : null}

      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <svg
          width={size}
          height={size}
          viewBox="0 0 160 160"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          role="img"
          aria-label={
            label
              ? `Goal progress: ${Math.round(target)}% — ${label}`
              : secondaryLabel
                ? `Goal progress: ${Math.round(target)}% — ${secondaryLabel}`
                : `Goal progress: ${Math.round(target)}%`
          }
        >
          {/* The stitched thread: gold all the way round once the goal is reached. */}
          <circle
            cx="80"
            cy="80"
            r="74"
            stroke={showCheck ? c.gold : c.thread}
            strokeWidth="2.5"
            strokeDasharray="2.5 7"
            strokeLinecap="round"
          />
          {/* The pot's rim, and what has filled it. */}
          <circle cx="80" cy="80" r={R} stroke={c.track} strokeWidth="13" />
          {effectiveP > 0 && (
            <circle
              cx="80"
              cy="80"
              r={R}
              stroke={fill}
              strokeWidth="13"
              strokeLinecap={effectiveP >= 99.5 ? 'butt' : 'round'}
              strokeDasharray={`${(effectiveP / 100) * CIRCUMFERENCE} ${CIRCUMFERENCE}`}
              transform="rotate(-90 80 80)"
            />
          )}
          {!center && showCheck && (
            <path
              d="M64 81 l11 12 l22 -25"
              stroke={c.ink}
              strokeWidth="7"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
          )}
        </svg>
        {(center || !showCheck) && (
          <div
            className={`pointer-events-none absolute inset-[22%] flex flex-col items-center justify-center text-center ${c.text}`}
            aria-hidden={center ? undefined : true}
          >
            {center ?? (
              <span
                className="font-display font-bold leading-none tracking-tight"
                style={{ fontSize: Math.max(15, Math.round(size * 0.2)), fontVariantNumeric: 'tabular-nums' }}
              >
                {Math.round(shown)}%
              </span>
            )}
          </div>
        )}
      </div>

      {(primaryLabel || secondaryLabel) && (
        <div className="mt-3 text-center">
          {primaryLabel ? (
            <p
              className={
                large
                  ? `font-display text-2xl font-bold leading-tight tracking-tight ${c.text}`
                  : `text-[17px] font-semibold leading-snug ${c.text}`
              }
            >
              {primaryLabel}
            </p>
          ) : null}
          {secondaryLabel ? <p className={`mt-1 text-[15px] leading-snug ${c.sub}`}>{secondaryLabel}</p> : null}
        </div>
      )}
    </div>
  );
}
