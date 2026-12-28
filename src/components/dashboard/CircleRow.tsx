import Link from 'next/link';
import type { ReactNode } from 'react';
import { ChevronDown, MoreHorizontal } from 'lucide-react';
import { RotationRing, buttonClass, type RingSeat } from '@/components/njangi';

/**
 * Pure presentation for the signed-in home page: one circle is one row, not a
 * card with a grid inside. Props in, markup out; nothing here reads a chain.
 */

// A seat with no initial on it. RotationRing falls back to the seat's number
// when a name is empty; on the first screen's ring of open chairs a
// zero-width name keeps the seats blank.
const NO_INITIAL = '\u200B';

/**
 * The seats of a circle's small ring, from what the list already knows: how
 * many members, how many chairs, whether the lap is finished, and how many
 * shares of the open round are paid. The list does not know WHO paid or whose
 * turn it is, so the seats carry no names and no turn: the ring shows counts
 * only, and its label says the same in words.
 */
export function circleRingSeats(input: {
  members: number;
  capacity: number;
  /** Every member has collected once (paused between laps). */
  lapDone?: boolean;
  /** Shares paid into the open round, when that round was read. */
  paid?: number | null;
}): RingSeat[] {
  const members = Math.max(0, Math.min(Math.floor(input.members) || 0, 24));
  const capacity = Math.max(members, Math.min(Math.floor(input.capacity) || 0, 24));
  const paid = typeof input.paid === 'number' ? Math.max(0, Math.min(input.paid, members)) : 0;
  const seats: RingSeat[] = [];
  for (let i = 0; i < Math.max(capacity, 1); i += 1) {
    seats.push({
      id: `seat-${i}`,
      name: NO_INITIAL,
      turn: i >= members ? 'open' : input.lapDone ? 'collected' : 'upcoming',
      paid: i < paid ? true : undefined,
    });
  }
  return seats;
}

/**
 * A circle's avatar: the rotation ring redrawn for 56px. RotationRing is
 * built to be read at 140px and up (initials, stitches, a halo); at avatar
 * size its seats and thread fall under half a pixel. This keeps its grammar
 * with marks that survive the size: seats around the pot, an open chair as a
 * dashed outline, a seat in gold once its share is paid, the thread in gold
 * when the lap is finished, and the pot's rim in gold for the part of the
 * round that is paid.
 */
export function CircleAvatar({ seats, label }: { seats: RingSeat[]; label: string }) {
  const n = Math.max(seats.length, 1);
  const orbit = 21;
  const seatR = Math.max(1.9, Math.min(4.6, orbit * Math.sin(Math.PI / n) * 0.68));
  const paid = seats.filter((seat) => seat.paid).length;
  const taken = seats.filter((seat) => seat.turn !== 'open').length;
  const lapDone = taken > 0 && seats.every((seat) => seat.turn === 'collected');
  const rim = 2 * Math.PI * 10.5;
  const round = (value: number) => Math.round(value * 100) / 100;
  return (
    <svg viewBox="0 0 56 56" role="img" aria-label={label} className="block h-14 w-14">
      <circle cx="28" cy="28" r={orbit} fill="none" stroke={lapDone ? '#DFA236' : '#CFC2AB'} strokeWidth={lapDone ? 2 : 1.25} />
      <circle cx="28" cy="28" r="10.5" fill="#EBE1CF" />
      {paid > 0 && taken > 0 && (
        <circle
          cx="28"
          cy="28"
          r="10.5"
          fill="none"
          stroke="#DFA236"
          strokeWidth="3"
          strokeDasharray={`${round((Math.min(paid, taken) / taken) * rim)} ${round(rim)}`}
          transform="rotate(-90 28 28)"
        />
      )}
      {seats.map((seat, i) => {
        const angle = (i / n) * 2 * Math.PI;
        const x = round(28 + orbit * Math.sin(angle));
        const y = round(28 - orbit * Math.cos(angle));
        const open = seat.turn === 'open';
        return (
          <circle
            key={seat.id}
            cx={x}
            cy={y}
            r={round(seatR)}
            fill={open ? '#FBF8F2' : seat.paid ? '#DFA236' : '#1A150F'}
            stroke={open ? '#857963' : '#FBF8F2'}
            strokeWidth={open ? 1 : 1.5}
            strokeDasharray={open ? '1.6 1.6' : undefined}
          />
        );
      })}
    </svg>
  );
}

export interface CircleRowAction {
  label: string;
  href: string;
}

export function CircleRow({
  href,
  name,
  label,
  avatar,
  organizer = false,
  statusLabel,
  statusDotClass,
  summary,
  aside,
  action,
  onMore,
}: {
  /** The circle page: the whole row opens it. */
  href: string;
  name: string;
  /** The row's accessible name: the circle and its status. */
  label: string;
  avatar: ReactNode;
  organizer?: boolean;
  statusLabel: string;
  /** Tailwind classes for the dot beside the status word. */
  statusDotClass: string;
  /** What is happening in the circle, in one sentence. */
  summary?: string;
  /** A fact shown at the row's end on wide screens only. */
  aside?: ReactNode;
  /** The one step this circle needs from the person, if any. */
  action?: CircleRowAction | null;
  onMore: () => void;
}) {
  // The summary often begins with the status word itself ("Not started yet.
  // Open Manage to start it."): say it once.
  const repeats = summary ? summary.toLowerCase().startsWith(statusLabel.toLowerCase()) : false;
  const actionLink = action ? (
    <Link href={action.href} className={`${buttonClass({ tone: 'ink', size: 'sm' })} whitespace-nowrap`}>
      {action.label}
    </Link>
  ) : null;

  return (
    <li className="relative flex items-center gap-3.5 py-3.5 sm:gap-4">
      <div className="w-14 shrink-0">{avatar}</div>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2">
          <Link
            href={href}
            aria-label={label}
            className="min-w-0 truncate text-[17px] font-semibold leading-snug text-soot after:absolute after:inset-0 after:rounded-2xl hover:underline focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-gold"
          >
            {name}
          </Link>
          {organizer && (
            <span className="shrink-0 rounded-full bg-paper-sunk px-2.5 py-0.5 text-sm font-medium text-soot-2">
              Organizer
            </span>
          )}
        </p>
        <p className="mt-0.5 text-[15px] leading-snug text-soot-2 [overflow-wrap:anywhere]">
          {!repeats && (
            <>
              <span aria-hidden className={`me-1.5 inline-block h-2 w-2 rounded-full align-middle ${statusDotClass}`} />
              <span className="font-medium text-soot">{statusLabel}</span>
              {summary ? <span aria-hidden> · </span> : null}
            </>
          )}
          {repeats && <span aria-hidden className={`me-1.5 inline-block h-2 w-2 rounded-full align-middle ${statusDotClass}`} />}
          {summary}
        </p>
        {actionLink && <div className="relative z-10 mt-2.5 sm:hidden">{actionLink}</div>}
      </div>
      {aside && <p className="hidden shrink-0 text-end text-[15px] text-soot-2 lg:block">{aside}</p>}
      {actionLink && <div className="relative z-10 hidden shrink-0 sm:block">{actionLink}</div>}
      <button
        type="button"
        onClick={onMore}
        aria-label={`More about ${name}`}
        className="relative z-10 -me-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-soot-2 hover:bg-paper-sunk hover:text-soot focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
      >
        <MoreHorizontal aria-hidden className="h-5 w-5" />
      </button>
    </li>
  );
}

/** The same height as a row, so the list does not jump when circles arrive. */
export function CircleRowSkeleton() {
  return (
    <li aria-hidden className="flex items-center gap-3.5 py-3.5 sm:gap-4">
      <span className="block h-14 w-14 shrink-0 animate-pulse rounded-full bg-paper-sunk" />
      <span className="min-w-0 flex-1">
        <span className="block h-5 w-2/5 animate-pulse rounded-lg bg-paper-sunk" />
        <span className="mt-2 block h-4 w-4/5 animate-pulse rounded-lg bg-paper-sunk" />
      </span>
    </li>
  );
}

/** A row of quiet pills for the list's views; shown only when the list is long. */
export const filterPillClass = (selected: boolean) =>
  `min-h-[44px] whitespace-nowrap rounded-full px-4 text-[15px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold ${
    selected ? 'bg-soot text-paper' : 'bg-paper-sunk text-soot-2 hover:text-soot'
  }`;

/** A small native menu: the order of the list, and nothing else. */
export function SortMenu<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <label className="relative inline-flex min-h-[44px] items-center text-[15px] font-medium text-soot-2">
      <span className="sr-only">{label}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value as T)}
        className="h-11 appearance-none rounded-full border-0 bg-transparent py-0 pe-8 ps-3 text-[15px] font-medium text-soot-2 hover:text-soot focus:outline-none focus-visible:ring-2 focus-visible:ring-gold"
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <ChevronDown aria-hidden className="pointer-events-none absolute end-2 h-4 w-4" />
    </label>
  );
}

/**
 * The first screen's picture: a ring with one seat taken (you) and the other
 * chairs still open.
 */
export function OpenChairsRing({ chairs = 6 }: { chairs?: number }) {
  const seats: RingSeat[] = Array.from({ length: chairs }, (_, i) => ({
    id: `chair-${i}`,
    name: NO_INITIAL,
    turn: i === 0 ? 'upcoming' : 'open',
    you: i === 0,
  }));
  return (
    <RotationRing
      seats={seats}
      tone="paper"
      label={`A circle with your seat taken and ${chairs - 1} chairs still open`}
    />
  );
}

/** A plain link row for the page's lesser destinations. */
export function LinkRow({ href, icon, title, note }: { href: string; icon?: ReactNode; title: ReactNode; note?: ReactNode }) {
  return (
    <Link
      href={href}
      className="-mx-2 flex min-h-[56px] items-center gap-3 rounded-xl px-2 py-2.5 hover:bg-paper-sunk focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
    >
      {icon}
      <span className="min-w-0 flex-1">
        <span className="block text-[17px] font-semibold leading-snug text-soot">{title}</span>
        {note && <span className="block text-[15px] leading-snug text-soot-2">{note}</span>}
      </span>
      <ChevronDown aria-hidden className="h-5 w-5 shrink-0 -rotate-90 text-soot-3 rtl:rotate-90" />
    </Link>
  );
}
