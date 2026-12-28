import { useId, useState } from 'react';
import { ArrowLeft, ArrowRight, ChevronDown, RotateCcw } from 'lucide-react';
import { RingAmount, RotationRing, buttonClass, type RingSeat } from '@/components/njangi';
import { focusRing } from './ui';

/*
 * The landing's centrepiece: one made-up circle, stepped through by hand.
 *
 * Five example members, one example share. The visitor presses Next: the
 * members pay, the pot fills, the member whose turn it is collects, the turn
 * moves on, until everyone has collected. It follows the product's own rule:
 * the member whose turn it is pays nothing into their own round, so the pot
 * is four shares, not five.
 *
 * Nothing here is read from anywhere. It is labelled "Example" so nobody
 * takes it for a live circle. Buttons only (no scroll-jacking, no autoplay);
 * the ring's own transitions are switched off by the global reduced-motion
 * rule, and every step is also written out in words.
 */

const MEMBERS = ['Ama', 'Biko', 'Chantal', 'Dayo', 'Efua'] as const;
const SHARE = 100;
const POT = SHARE * (MEMBERS.length - 1);
const ROUNDS = MEMBERS.length;
const LAST_STEP = ROUNDS * 2;
const money = (n: number) => `$${n}`;

type View = {
  /** 0-based round on screen; -1 before the first round. */
  round: number;
  phase: 'before' | 'paid' | 'collected';
  seats: RingSeat[];
  pot: number;
  potNote: string;
  title: string;
  body: string;
  paidIn: number[];
  collected: boolean[];
};

function viewAt(step: number): View {
  const round = step === 0 ? -1 : Math.floor((step - 1) / 2);
  const phase: View['phase'] = step === 0 ? 'before' : (step - 1) % 2 === 0 ? 'paid' : 'collected';
  // Rounds whose pot has been collected, and rounds whose shares are in.
  const collectedRounds = phase === 'collected' ? round + 1 : Math.max(round, 0);
  const paidRounds = round + 1;
  const turn = collectedRounds; // whose turn the ring points at
  const lapDone = collectedRounds >= ROUNDS;

  const seats: RingSeat[] = MEMBERS.map((name, i) => ({
    id: name,
    name,
    turn: i < collectedRounds ? 'collected' : i === turn ? 'current' : 'upcoming',
    // The member whose turn it is has no share to pay: leave their seat unmarked.
    paid: phase === 'paid' ? (i === round ? undefined : true) : false,
  }));

  const paidIn = MEMBERS.map((_, i) => {
    let rounds = 0;
    for (let r = 0; r < paidRounds; r++) if (r !== i) rounds++;
    return rounds * SHARE;
  });
  const collected = MEMBERS.map((_, i) => i < collectedRounds);

  const who = MEMBERS[Math.max(round, 0)];
  const next = MEMBERS[turn];
  const others = MEMBERS.length - 1;

  if (phase === 'before') {
    return {
      round, phase, seats, paidIn, collected, pot: 0, potNote: 'before round 1',
      title: 'Five people agree the rules',
      body: `${MEMBERS.join(', ')} agree on ${money(SHARE)} a round and the order of turns. Each posts a security deposit before the circle starts. ${MEMBERS[0]} is first.`,
    };
  }
  if (phase === 'paid') {
    return {
      round, phase, seats, paidIn, collected, pot: POT, potNote: 'in the pot',
      title: `Round ${round + 1}: the other ${others} pay their share`,
      body: `It is ${who}'s turn, so ${who} pays nothing this round. The other ${others} each pay ${money(SHARE)}. The pot holds ${money(POT)}, and the organizer does not hold it.`,
    };
  }
  return {
    round, phase, seats, paidIn, collected, pot: 0,
    potNote: lapDone ? 'everyone has collected' : `${next}'s turn next`,
    title: `${who} collects ${money(POT)}`,
    body: lapDone
      ? `That was the last turn. Each member paid ${money(POT)} over the ${ROUNDS} rounds and collected ${money(POT)} once. The circle can close and return the security deposits, or go round again.`
      : `Only ${who} can collect this pot. The turn moves on to ${next}, and ${who} keeps paying a share in every round that follows.`,
  };
}

export default function CircleExample({ className = '' }: { className?: string }) {
  const [step, setStep] = useState(0);
  const headingId = useId();
  const view = viewAt(step);
  const atEnd = step === LAST_STEP;
  const roundLabel =
    view.round < 0 ? 'Before the first round' : `Round ${view.round + 1} of ${ROUNDS}`;

  const label = `Example circle. ${roundLabel}. ${view.title}. ${view.body}`;

  const record = (
      <table className="w-full text-[15px]">
        <caption className="sr-only">The record every member sees</caption>
        <thead>
          <tr className="text-mist-3">
            <th scope="col" className="py-1.5 text-start font-medium">Member</th>
            <th scope="col" className="py-1.5 text-end font-medium">Paid in</th>
            <th scope="col" className="py-1.5 text-end font-medium">Collected</th>
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {MEMBERS.map((name, i) => (
            <tr key={name} className="border-t border-night-line/70">
              <th scope="row" className="py-2 text-start font-medium text-mist">
                {name}
                <span className="font-normal text-mist-3"> · turn {i + 1}</span>
              </th>
              <td className="py-2 text-end text-mist-2">{money(view.paidIn[i])}</td>
              <td className={`py-2 text-end ${view.collected[i] ? 'font-semibold text-gold' : 'text-mist-3'}`}>
                {view.collected[i] ? money(POT) : 'Not yet'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
  );

  return (
    <section aria-labelledby={headingId} className={className}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 id={headingId} className="font-display text-[26px] font-semibold leading-tight text-mist sm:text-[30px]">
          How a circle works
        </h2>
        <span className="rounded-full border border-gold/50 px-3 py-1 text-[14px] font-semibold text-gold">
          Example
        </span>
      </div>
      <p className="mt-2 text-[16px] leading-6 text-mist-2">
        Made-up names and amounts. Step through one full lap.
      </p>

      <RotationRing
        seats={view.seats}
        label={label}
        className="mx-auto mt-6 max-w-[300px] sm:max-w-[340px]"
      >
        <RingAmount amount={money(view.pot)} note={view.potNote} />
      </RotationRing>

      {/* Round progress: one bar per round, filled once its pot is collected. */}
      <div aria-hidden className="mx-auto mt-6 flex max-w-[340px] gap-1.5">
        {MEMBERS.map((name, i) => (
          <span
            key={name}
            className={`h-1 flex-1 rounded-full transition-colors duration-300 ${
              view.collected[i] ? 'bg-gold' : i === view.round ? 'bg-gold/45' : 'bg-white/15'
            }`}
          />
        ))}
      </div>

      {/* The step in words. Space is reserved so the buttons never jump. */}
      <div aria-live="polite" className="mt-5 min-h-[168px] sm:min-h-[150px]">
        <p className="text-[14px] font-medium text-mist-3">{roundLabel}</p>
        <p className="mt-1 text-[19px] font-semibold leading-snug text-mist">{view.title}</p>
        <p className="mt-2 text-[16px] leading-6 text-mist-2">{view.body}</p>
      </div>

      <div className="mt-4 flex items-center gap-3">
        <button
          type="button"
          onClick={() => setStep((s) => Math.max(0, s - 1))}
          disabled={step === 0}
          aria-label="Back one step"
          className={`${buttonClass({ tone: 'quiet', onNight: true })} !px-4`}
        >
          <ArrowLeft aria-hidden className="h-5 w-5 rtl:rotate-180" />
        </button>
        {atEnd ? (
          <button
            type="button"
            onClick={() => setStep(0)}
            className={`${lightButtonClass} flex-1`}
          >
            <RotateCcw aria-hidden className="h-5 w-5" />
            Start again
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setStep((s) => Math.min(LAST_STEP, s + 1))}
            className={`${lightButtonClass} flex-1`}
          >
            {step === 0 ? 'Start round 1' : view.phase === 'paid' ? 'Collect the pot' : 'Next round'}
            <ArrowRight aria-hidden className="h-5 w-5 rtl:rotate-180" />
          </button>
        )}
      </div>
      <div className="mt-1 flex min-h-[44px] items-center justify-between gap-4 text-[14px] text-mist-3">
        <span>
          Step {step + 1} of {LAST_STEP + 1}
        </span>
        {!atEnd && step > 0 && (
          <button
            type="button"
            onClick={() => setStep(LAST_STEP)}
            className={`min-h-[44px] rounded px-1 text-[15px] font-medium text-mist-2 underline decoration-white/30 underline-offset-4 hover:text-mist ${focusRing}`}
          >
            Skip to the end
          </button>
        )}
      </div>

      {/* The same facts as a record: what each member has paid and collected.
          Folded on a phone, where the ring already says it; open on desktop. */}
      <details className="group mt-2 border-t border-night-line lg:hidden">
        <summary className={`flex min-h-[48px] cursor-pointer list-none items-center justify-between gap-4 rounded text-[15px] font-semibold text-mist [&::-webkit-details-marker]:hidden ${focusRing}`}>
          The record every member sees
          <ChevronDown aria-hidden className="h-5 w-5 text-mist-3 transition-transform duration-200 group-open:rotate-180" />
        </summary>
        <div className="pb-2">{record}</div>
      </details>
      <div className="mt-2 hidden border-t border-night-line pt-4 lg:block">
        <p className="pb-2 text-[15px] font-semibold text-mist">The record every member sees</p>
        {record}
      </div>
    </section>
  );
}

/** The example's own step button: light, so gold stays the page's one action. */
const lightButtonClass = `inline-flex min-h-[52px] items-center justify-center gap-2 rounded-full bg-mist px-6 py-2 text-[17px] font-semibold leading-tight text-soot transition-[background-color,transform] duration-150 hover:bg-white active:scale-[0.98] ${focusRing}`;
