import type { ReactNode } from 'react';
import { ChevronRight, Minus, Plus } from 'lucide-react';
import { RotationRing, RingAmount, type RingSeat } from '@/components/njangi';

/**
 * Presentational parts of the "Start a circle" screen. No state of the form
 * lives here: the page owns every value, default, limit and handler.
 */

/** One large field: 56px tall, 18px text, so a thumb and tired eyes both manage. */
export const fieldClass =
  'block min-h-[56px] w-full rounded-2xl border border-slate-300 bg-white px-4 text-[18px] text-soot placeholder:text-soot-3 ' +
  'focus:border-soot focus:outline-none focus:ring-2 focus:ring-gold';

/** "Step 2 of 6" in words, and the same thing as a row of marks. */
export function StepProgress({ current, total, label }: { current: number; total: number; label: string }) {
  return (
    <div>
      <p className="text-[15px] font-medium text-mist-2">{label}</p>
      <div
        className="mt-2 flex gap-1.5"
        role="progressbar"
        aria-valuemin={1}
        aria-valuemax={total}
        aria-valuenow={current}
        aria-label={label}
      >
        {Array.from({ length: total }, (_, i) => (
          <span
            key={i}
            className={`h-1.5 flex-1 rounded-full transition-colors duration-200 motion-reduce:transition-none ${
              i < current ? 'bg-gold' : 'bg-white/15'
            }`}
          />
        ))}
      </div>
    </div>
  );
}

/** One question of the guided set-up: the question, a line of help, the answer. */
export function Question({
  title,
  help,
  children,
  headingRef,
}: {
  title: ReactNode;
  help?: ReactNode;
  children: ReactNode;
  headingRef?: React.Ref<HTMLHeadingElement>;
}) {
  return (
    <div>
      <h2
        ref={headingRef}
        tabIndex={-1}
        className="text-[26px] font-semibold leading-tight tracking-tight focus:outline-none sm:text-[30px]"
      >
        {title}
      </h2>
      {help && <p className="mt-2 max-w-prose text-base leading-relaxed text-soot-2">{help}</p>}
      <div className="mt-6">{children}</div>
    </div>
  );
}

/** A big, whole-row choice: a title and one line that says what it means. */
export function ChoiceCard({
  title,
  body,
  onClick,
  disabled,
  busy,
}: {
  title: ReactNode;
  body: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  busy?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-busy={busy || undefined}
      className="flex min-h-[76px] w-full items-center gap-4 rounded-2xl border border-slate-300 bg-white px-5 py-4 text-start transition-colors hover:border-soot focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-gold disabled:opacity-60"
    >
      <span className="min-w-0 flex-1">
        <span className="block text-[18px] font-semibold leading-snug">{title}</span>
        <span className="mt-1 block text-base leading-snug text-soot-2">{body}</span>
      </span>
      <ChevronRight aria-hidden className="h-5 w-5 shrink-0 text-soot-3 rtl:rotate-180" />
    </button>
  );
}

/** Minus, the number, plus. The number stays a real field so it can be typed. */
export function Stepper({
  value,
  onStep,
  min,
  max,
  decreaseLabel,
  increaseLabel,
  children,
}: {
  value: number;
  onStep: (next: number) => void;
  min: number;
  max: number;
  decreaseLabel: string;
  increaseLabel: string;
  /** The number field itself. */
  children: ReactNode;
}) {
  const round =
    'flex h-14 w-14 shrink-0 items-center justify-center rounded-full border border-slate-300 bg-white text-soot transition-colors ' +
    'hover:border-soot focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-gold disabled:opacity-40';
  return (
    <div className="flex items-center gap-3">
      <button type="button" className={round} aria-label={decreaseLabel} disabled={value <= min} onClick={() => onStep(value - 1)}>
        <Minus aria-hidden className="h-6 w-6" />
      </button>
      <div className="min-w-0 flex-1">{children}</div>
      <button type="button" className={round} aria-label={increaseLabel} disabled={value >= max} onClick={() => onStep(value + 1)}>
        <Plus aria-hidden className="h-6 w-6" />
      </button>
    </div>
  );
}

/**
 * The circle as it stands so far: you, the open chairs, and the pot one round
 * collects. `band` is the short strip on the black stage of a phone; the full
 * picture sits beside the questions on a wide screen.
 */
export function CirclePreview({
  seats,
  name,
  pot,
  potNote,
  potInCoin,
  sentence,
  band = false,
  bandNote,
}: {
  seats: number;
  name: string;
  /** The pot of one round, already formatted; null until an amount is typed. */
  pot: string | null;
  potNote: string;
  /** The same pot in the coin members pay, already formatted. */
  potInCoin: string | null;
  sentence: string;
  band?: boolean;
  /** The band's one short line under the pot, e.g. "5 people, $100 each". */
  bandNote?: string;
}) {
  const ringSeats: RingSeat[] = Array.from({ length: seats }, (_, i) =>
    i === 0
      ? { id: 'you', name: 'You', turn: 'upcoming', you: true }
      : { id: `open-${i}`, name: '', turn: 'open' },
  );
  const label = `A circle of ${seats} seats: yours and ${seats - 1} open chairs.${pot ? ` The pot of one round is ${pot}.` : ''}`;

  if (band) {
    return (
      <div className="flex items-center gap-4" aria-live="polite">
        <RotationRing seats={ringSeats} label={label} tone="night" className="!w-[84px] shrink-0" />
        <div className="min-w-0">
          {name && <p className="text-[17px] font-semibold leading-tight [overflow-wrap:anywhere]">{name}</p>}
          {pot ? (
            <p className="mt-1 font-display text-[26px] font-bold leading-none tracking-tight [overflow-wrap:anywhere]">
              {pot}
              <span className="ms-2 font-sans text-[15px] font-medium tracking-normal text-mist-2">{potNote}</span>
            </p>
          ) : (
            <p className="mt-1 text-[15px] leading-snug text-mist-2">{sentence}</p>
          )}
          {pot && bandNote && <p className="mt-1.5 text-[15px] leading-snug text-mist-2">{bandNote}</p>}
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-2xl bg-paper-sunk p-6" aria-live="polite">
      {name && <p className="mb-4 text-center text-[19px] font-semibold leading-tight [overflow-wrap:anywhere]">{name}</p>}
      <RotationRing seats={ringSeats} label={label} tone="paper" className="mx-auto max-w-[300px]">
        <RingAmount amount={pot ?? '—'} note={potNote} />
      </RotationRing>
      {potInCoin && <p className="mt-3 text-center text-[15px] text-soot-2">{potInCoin}</p>}
      <p className="mt-4 text-center text-base leading-relaxed text-soot">{sentence}</p>
    </div>
  );
}

/** A line of the review: tap it to go back and change that answer. */
export function ReviewRow({
  label,
  value,
  note,
  onChange,
  changeLabel,
}: {
  label: ReactNode;
  value: ReactNode;
  note?: ReactNode;
  onChange?: () => void;
  changeLabel?: string;
}) {
  const body = (
    <>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-4">
          <span className="shrink-0 text-base text-soot-2">{label}</span>
          <span className="min-w-0 text-end text-[17px] font-semibold [overflow-wrap:anywhere]">{value}</span>
        </span>
        {note && <span className="mt-1 block text-[15px] leading-snug text-soot-2">{note}</span>}
      </span>
      {onChange && changeLabel && <span className="sr-only">{changeLabel}</span>}
      {onChange && <ChevronRight aria-hidden className="h-5 w-5 shrink-0 text-soot-3 rtl:rotate-180" />}
    </>
  );
  if (!onChange) {
    // The same end padding as a row with a chevron, so the values line up.
    return <div className="flex min-h-[56px] items-center gap-3 py-3.5 pe-8">{body}</div>;
  }
  return (
    <button
      type="button"
      onClick={onChange}
      className="flex min-h-[56px] w-full items-center gap-3 py-3.5 text-start hover:bg-paper-sunk focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
    >
      {body}
    </button>
  );
}

/**
 * Back and the next step, held above the tab bar on a phone. `inline` puts the
 * bar in the flow instead, for the review: "Create circle" comes after
 * everything the organizer is agreeing to, never beside the first lines of it.
 */
export function BottomBar({ children, inline = false }: { children: ReactNode; inline?: boolean }) {
  if (inline) {
    return <div className="mt-8 flex max-w-xl items-center gap-3">{children}</div>;
  }
  return (
    <div className="fixed inset-x-0 bottom-[var(--tabbar)] z-30 border-t border-paper-line bg-paper/95 px-5 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur lg:static lg:z-auto lg:mt-10 lg:border-0 lg:bg-transparent lg:p-0 lg:backdrop-blur-none">
      <div className="mx-auto flex max-w-xl items-center gap-3 lg:mx-0">{children}</div>
    </div>
  );
}

/**
 * "More settings": flat blocks under one another, each separated from the
 * last by a line. No panel around them and none inside them.
 */
export function SettingBlock({ children, id }: { children: ReactNode; id?: string }) {
  return (
    <section id={id} className="scroll-mt-24 border-t border-paper-line py-7 first:border-t-0 first:pt-5">
      {children}
    </section>
  );
}

/** A setting's label: sentence case, tied to its control with htmlFor. */
export const settingLabelClass = 'block text-[17px] font-semibold leading-snug text-soot';

/** The sentence under a control: what it does and why you might change it. */
export const settingHelpClass = 'mt-2.5 space-y-1.5 text-[15px] leading-relaxed text-soot-2';

/** A setting's text or number field: 52px tall, 17px text. */
export const settingFieldClass =
  'block min-h-[52px] w-full rounded-2xl border border-slate-300 bg-white px-4 text-[17px] text-soot placeholder:text-soot-3 ' +
  'focus:border-soot focus:outline-none focus:ring-2 focus:ring-gold';

/** A quick pick: a pill 48px tall that fills when it is the current value. */
export function settingChipClass(selected: boolean): string {
  return (
    'inline-flex min-h-[48px] items-center rounded-full border px-4 text-base font-semibold transition-colors ' +
    'focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-gold ' +
    (selected ? 'border-soot bg-soot text-paper' : 'border-slate-300 bg-white text-soot hover:border-soot')
  );
}
