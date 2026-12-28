import type { ReactNode } from 'react';
import { RotationRing, RingAmount, type RingSeat } from '@/components/njangi';

/**
 * Presentational parts of the invite page (/circle/<id>/join). The page owns
 * every read, state and handler; these only draw what it already knows.
 */

/** The terms as large rows: what it is, then the figure, then one plain line. */
export function JoinFacts({ children }: { children: ReactNode }) {
  return <dl className="divide-y divide-paper-line border-y border-paper-line">{children}</dl>;
}

export function JoinFact({ label, value, note }: { label: ReactNode; value: ReactNode; note?: ReactNode }) {
  return (
    <div className="py-4">
      <div className="flex items-baseline justify-between gap-5">
        <dt className="text-[17px] text-soot-2">{label}</dt>
        <dd className="min-w-0 text-end text-[19px] font-semibold [overflow-wrap:anywhere]">{value}</dd>
      </div>
      {note && <p className="mt-1 text-[15px] leading-snug text-soot-2">{note}</p>}
    </div>
  );
}

/**
 * The circle's seats: one per place, filled for each member already in and an
 * open chair for each place left. The page has the two counts, not the names.
 */
export function SeatsRing({
  taken,
  seats,
  countLabel,
  className = '',
  showCount = false,
}: {
  taken: number;
  seats: number;
  /** "3 of 5 members", already translated: the picture's label and its centre note. */
  countLabel: string;
  className?: string;
  showCount?: boolean;
}) {
  const total = Math.max(seats, taken, 1);
  const ringSeats: RingSeat[] = Array.from({ length: total }, (_, i) =>
    // A dot, not a number: the page knows how many are in, not the payout order.
    i < taken ? { id: `member-${i}`, name: '•', turn: 'upcoming' } : { id: `open-${i}`, name: '', turn: 'open' },
  );
  const open = total - taken;
  return (
    <RotationRing
      seats={ringSeats}
      tone="night"
      className={className}
      label={`${countLabel}. ${open === 0 ? 'No open chairs.' : open === 1 ? 'One open chair.' : `${open} open chairs.`}`}
    >
      {showCount ? <RingAmount amount={`${taken}/${total}`} note={open === 0 ? 'all seats taken' : open === 1 ? '1 chair open' : `${open} chairs open`} /> : null}
    </RotationRing>
  );
}

/** "What happens next" as short numbered lines. */
export function NextSteps({ steps }: { steps: { title: ReactNode; body: ReactNode }[] }) {
  return (
    <ol className="space-y-5">
      {steps.map((step, i) => (
        <li key={i} className="flex gap-4">
          <span
            aria-hidden
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-paper-sunk text-[15px] font-semibold text-soot"
          >
            {i + 1}
          </span>
          <div className="min-w-0">
            <p className="text-[17px] font-semibold leading-snug">{step.title}</p>
            <p className="mt-1 text-base leading-relaxed text-soot-2">{step.body}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}
