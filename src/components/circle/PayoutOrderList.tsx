import { Check, CircleDashed, Clock3, HandCoins } from 'lucide-react';
import type { ReactNode } from 'react';

/**
 * The payout order as a list: position, who, where their turn stands, and
 * (while a round is open) whether their share is in. Always words beside the
 * icon, never colour alone.
 */
export interface PayoutOrderRow {
  id: string;
  name: string;
  /** A second line under the name (a short account), or null. */
  detail?: string | null;
  you?: boolean;
  turn: 'collected' | 'current' | 'upcoming';
  /** This round's share: undefined when no round is open or it does not apply. */
  share?: 'paid' | 'due' | 'none';
}

export interface PayoutOrderWords {
  you: string;
  collected: string;
  current: string;
  upcoming: string;
  paid: string;
  due: string;
  /** The recipient pays nothing into their own round. */
  none: string;
  /** The same three turn lines, said to the reader about their own row. */
  yourTurn?: Partial<Record<PayoutOrderRow['turn'], string>>;
}

const TURN_ICON: Record<PayoutOrderRow['turn'], ReactNode> = {
  collected: <Check aria-hidden className="h-4 w-4 shrink-0 text-leaf-600" />,
  current: <HandCoins aria-hidden className="h-4 w-4 shrink-0 text-gold-600" />,
  upcoming: <Clock3 aria-hidden className="h-4 w-4 shrink-0 text-soot-3" />,
};

export function PayoutOrderList({ rows, words, onNight = false }: { rows: PayoutOrderRow[]; words: PayoutOrderWords; onNight?: boolean }) {
  const line = onNight ? 'divide-white/10' : 'divide-paper-line';
  const sub = onNight ? 'text-mist-2' : 'text-soot-2';
  return (
    <ol className={`divide-y ${line}`}>
      {rows.map((row, index) => (
        <li key={row.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
          <span
            aria-hidden
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[15px] font-semibold ${
              row.turn === 'current'
                ? 'bg-gold text-soot'
                : onNight
                  ? 'bg-white/10 text-mist'
                  : 'bg-paper-sunk text-soot'
            }`}
          >
            {index + 1}
          </span>
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-center gap-x-2 text-base font-semibold [overflow-wrap:anywhere]">
              {row.name}
              {row.you && row.name !== words.you ? (
                <span className={`rounded-full px-2 py-0.5 text-sm font-semibold ${onNight ? 'bg-white/10 text-mist' : 'bg-paper-sunk text-soot'}`}>
                  {words.you}
                </span>
              ) : null}
            </p>
            <p className={`mt-0.5 flex items-center gap-1.5 text-[15px] ${sub}`}>
              {onNight && row.turn !== 'current' ? null : TURN_ICON[row.turn]}
              {(row.you && words.yourTurn?.[row.turn]) || words[row.turn]}
              {row.detail ? <span className="font-mono text-sm opacity-80">· {row.detail}</span> : null}
            </p>
          </div>
          {row.share ? (
            <span
              className={`flex shrink-0 items-center gap-1.5 text-[15px] font-semibold ${
                row.share === 'paid'
                  ? onNight ? 'text-gold' : 'text-leaf-700'
                  : sub
              }`}
            >
              {row.share === 'paid' ? (
                <Check aria-hidden className="h-4 w-4" />
              ) : row.share === 'due' ? (
                <CircleDashed aria-hidden className="h-4 w-4" />
              ) : null}
              {words[row.share]}
            </span>
          ) : null}
        </li>
      ))}
    </ol>
  );
}
