// Small presentational parts of the manage page. No logic: the page decides
// what each one says.

import type { ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, CircleDashed, Clock, Crown } from 'lucide-react';

export type MemberStateTone = 'done' | 'wait' | 'turn' | 'idle' | 'attention';

const STATE = {
  done: { cls: 'text-leaf-700', Icon: CheckCircle2 },
  wait: { cls: 'text-amber-800', Icon: Clock },
  turn: { cls: 'text-soot', Icon: Crown },
  idle: { cls: 'text-soot-2', Icon: CircleDashed },
  attention: { cls: 'text-camwood-700', Icon: AlertTriangle },
} as const;

/** One state of a member, in words with an icon: never colour alone. */
export function MemberState({
  tone,
  children,
  title,
}: {
  tone: MemberStateTone;
  children: ReactNode;
  /** The longer sentence behind the short label. */
  title?: string;
}) {
  const { cls, Icon } = STATE[tone];
  return (
    <span title={title} className={`inline-flex items-center gap-1.5 text-[15px] font-medium leading-tight ${cls}`}>
      <Icon aria-hidden className="h-4 w-4 shrink-0" />
      <span>{children}</span>
    </span>
  );
}

/** A member's place in the payout order. The member whose turn it is gets the gold ring. */
export function PayoutPosition({ value, current = false, unset = false }: { value: ReactNode; current?: boolean; unset?: boolean }) {
  return (
    <span
      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-base font-semibold ${
        unset
          ? 'border border-dashed border-slate-400 text-soot-2'
          : current
            ? 'bg-soot text-paper ring-2 ring-gold ring-offset-2 ring-offset-paper'
            : 'bg-paper-sunk text-soot'
      }`}
    >
      {value}
    </span>
  );
}

/** One stop in the slim jump bar under the stage. */
export function JumpChip({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-slate-300 bg-white px-4 text-[15px] font-medium text-soot transition-colors hover:border-slate-400 hover:bg-paper-sunk focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-gold focus-visible:ring-offset-2 focus-visible:ring-offset-paper"
    >
      {children}
    </button>
  );
}

/** A section's heading row on the paper: title, an optional count, an optional action. */
export function SectionHead({ title, count, action, intro }: { title: ReactNode; count?: ReactNode; action?: ReactNode; intro?: ReactNode }) {
  return (
    <div className="mb-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 className="flex items-center gap-2.5 text-[21px] font-semibold leading-tight tracking-tight text-soot">
          {title}
          {count !== undefined && count !== null ? (
            <span className="inline-flex min-w-[1.75rem] items-center justify-center rounded-full bg-soot px-2 py-0.5 text-sm font-semibold text-paper">
              {count}
            </span>
          ) : null}
        </h2>
        {action}
      </div>
      {intro ? <p className="mt-2 max-w-prose text-base leading-relaxed text-soot-2">{intro}</p> : null}
    </div>
  );
}
