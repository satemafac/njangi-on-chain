import type { CSSProperties, ReactNode } from 'react';

/**
 * The circle, seen from above: members seated around the pot.
 *
 * Three readings, from the outside in:
 * - The stitched thread through the seats turns gold up to the member whose
 *   turn it is. A full gold ring is a finished lap.
 * - A seat fills when that member has paid this round; a gold rim means that
 *   member has already collected this lap. The member whose turn it
 *   is sits larger, inside a halo.
 * - Each paid share lights its own segment of the pot.
 *
 * `paid` is for the round in progress. Leave it undefined when the payment
 * could not be read: the seat then shows neither paid nor unpaid.
 */
export interface RingSeat {
  id: string;
  /** The member's name, or how the page refers to them. Its initial goes on the seat. */
  name: string;
  /** 'open' is an empty chair: a place nobody has taken yet. */
  turn: 'collected' | 'current' | 'upcoming' | 'open';
  paid?: boolean;
  you?: boolean;
}

interface Props {
  seats: RingSeat[];
  /** What the picture says, in one sentence, for screen readers. */
  label: string;
  tone?: 'night' | 'paper';
  /** Shown inside the pot: an amount and one short line. Hidden below about 140px wide. */
  children?: ReactNode;
  className?: string;
}

const C = 160;
const TONES = {
  night: {
    thread: '#6B5F4E', seat: '#241F19', seatLine: '#A39783', text: '#F8F1E4', you: '#F8F1E4',
    share: '#2B251D', ground: '#0F0C09', gold: '#E8B04B',
  },
  paper: {
    thread: '#CFC2AB', seat: '#FFFFFF', seatLine: '#857963', text: '#1A150F', you: '#1A150F',
    share: '#EBE1CF', ground: '#FBF8F2', gold: '#DFA236',
  },
} as const;

/** Rounded so the server and the browser write the same markup. */
const f = (n: number) => Math.round(n * 100) / 100;
const at = (radius: number, angle: number): [number, number] => [
  f(C + radius * Math.sin(angle)),
  f(C - radius * Math.cos(angle)),
];

function initialOf(name: string): string {
  const first = name.trim().replace(/^0x[0-9a-f.…]*$/i, '');
  return first ? Array.from(first)[0]!.toLocaleUpperCase() : '';
}

export function RotationRing({ seats, label, tone = 'night', children, className = '' }: Props) {
  const c = TONES[tone];
  const n = Math.max(seats.length, 1);
  const step = (2 * Math.PI) / n;
  const orbit = 130;
  const seatR = Math.min(23, Math.max(8, orbit * Math.sin(step / 2) * 0.72 || 23));
  const shareR = orbit - Math.max(seatR, 15) - 19;
  const turn = seats.findIndex((s) => s.turn === 'current');
  const lapDone = seats.length > 0 && seats.every((s) => s.turn === 'collected');
  const threaded = lapDone ? n : Math.max(turn, 0);

  // Chain stitch: small chevrons pointing the way the turn travels.
  const marks = Math.max(3, Math.round((orbit * step) / 11)) * n;
  const stitch = (from: number, to: number) => {
    let d = '';
    for (let i = from; i < to; i++) {
      const a = (i / marks) * 2 * Math.PI;
      const [x1, y1] = at(orbit - 3, a);
      const [x2, y2] = at(orbit, a + 0.026);
      const [x3, y3] = at(orbit + 3, a);
      d += `M${x1} ${y1}L${x2} ${y2}L${x3} ${y3}`;
    }
    return d;
  };
  const goldMarks = Math.round((threaded / n) * marks);

  const gap = n > 12 ? 0.05 : 0.075;
  const share = (i: number) => {
    const a0 = i * step - step / 2 + gap;
    const a1 = i * step + step / 2 - gap;
    const [x0, y0] = at(shareR, a0);
    const [x1, y1] = at(shareR, a1);
    return `M${x0} ${y0}A${shareR} ${shareR} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${x1} ${y1}`;
  };

  return (
    <div className={`relative aspect-square w-full ${className}`} style={{ containerType: 'inline-size' }}>
      <svg viewBox="0 0 320 320" role="img" aria-label={label} className="h-full w-full">
        <path d={stitch(goldMarks, marks)} fill="none" stroke={c.thread} strokeWidth="1.8" strokeLinecap="round" />
        <path d={stitch(0, goldMarks)} fill="none" stroke={c.gold} strokeWidth="2.2" strokeLinecap="round" />

        {seats.map((s, i) => (
          <path
            key={`share-${s.id}`}
            d={share(i)}
            fill="none"
            stroke={s.paid ? c.gold : c.share}
            strokeWidth="13"
            strokeLinecap={n > 14 ? 'butt' : 'round'}
            className="ring-share"
          />
        ))}
        {seats.map((s, i) => {
          if (!s.paid) return null;
          const [x, y] = at(shareR, i * step);
          const [ox, oy] = at(orbit, i * step);
          return (
            <circle
              key={`drop-${s.id}`}
              cx={x}
              cy={y}
              r="4"
              fill={tone === 'night' ? '#F6D99A' : '#FBE9C2'}
              className="ring-drop"
              style={{ '--dx': `${f(ox - x)}px`, '--dy': `${f(oy - y)}px` } as CSSProperties}
            />
          );
        })}

        {seats.map((s, i) => {
          const [x, y] = at(orbit, i * step);
          const current = s.turn === 'current';
          const r = f(current ? Math.min(seatR * 1.18, seatR + 4) : seatR);
          const open = s.turn === 'open';
          return (
            <g key={s.id}>
              {/* Lifts the seat off the thread. */}
              <circle cx={x} cy={y} r={r + 5} fill={c.ground} />
              {current && (
                <circle cx={x} cy={y} r={r + 5} fill="none" stroke={c.gold} strokeWidth="2.5" className="ring-turn" />
              )}
              <circle
                cx={x}
                cy={y}
                r={r}
                fill={open ? 'none' : s.paid ? c.gold : c.seat}
                stroke={s.you ? c.you : s.paid || current || s.turn === 'collected' ? c.gold : c.seatLine}
                strokeWidth={s.you ? 3 : 1.6}
                strokeDasharray={open ? '3 4' : undefined}
                className="ring-seat"
              />
              {seatR >= 11 && !open && (
                <text
                  x={x}
                  y={y}
                  dy="0.36em"
                  textAnchor="middle"
                  fontSize={f(r * 0.86)}
                  fontWeight="650"
                  fill={s.paid ? '#1A150F' : c.text}
                >
                  {initialOf(s.name) || i + 1}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {children && (
        <div
          className={`pointer-events-none absolute inset-[27%] flex flex-col items-center justify-center text-center ${
            tone === 'night' ? 'text-mist' : 'text-soot'
          }`}
        >
          {children}
        </div>
      )}
    </div>
  );
}

/** The pot's contents: the amount in the display face, one short line under it. */
export function RingAmount({ amount, note }: { amount: ReactNode; note?: ReactNode }) {
  return (
    <>
      <span className="font-display font-bold leading-none tracking-tight" style={{ fontSize: 'clamp(1rem, 11.5cqw, 3rem)' }}>
        {amount}
      </span>
      {note && (
        <span className="mt-1.5 leading-tight opacity-80" style={{ fontSize: 'clamp(0.6875rem, 4.4cqw, 1rem)' }}>
          {note}
        </span>
      )}
    </>
  );
}
