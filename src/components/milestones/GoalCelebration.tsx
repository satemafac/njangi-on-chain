// GoalCelebration.tsx — The full-circle GoalAchieved moment. Fires when
// the tracker's final milestone completes (the contract emits
// `GoalAchieved` exactly once). The pot, full, plus a shareable summary:
// no confetti loop running over the page.
// the celebration belongs to the whole circle, so the copy centres
// "we", not "you".

import React, { useMemo, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import GoalPotProgress from '@/components/goals/GoalPotProgress';
import { buttonClass } from '@/components/njangi/Button';
import { toast } from 'react-hot-toast';
import { copyToClipboard, manualCopyMessage } from '@/lib/copy-to-clipboard';
import { formatBaseAmount } from './milestone-plan';

export interface GoalCelebrationProps {
  circleName?: string | null;
  milestoneCount: number;
  /** Total credited contributions, base units of the settlement coin. */
  totalContributed: string;
  coinSymbol: string;
  coinDecimals: number;
  /** Completion timestamp of the final milestone (ms); 0/undefined hides the date. */
  achievedAtMs?: number;
}

export function GoalCelebration({
  circleName,
  milestoneCount,
  totalContributed,
  coinSymbol,
  coinDecimals,
  achievedAtMs,
}: GoalCelebrationProps) {
  const [copied, setCopied] = useState(false);

  const amountLabel = `${formatBaseAmount(totalContributed, coinDecimals)} ${coinSymbol}`;
  const dateLabel =
    achievedAtMs && achievedAtMs > 0
      ? new Date(achievedAtMs).toLocaleDateString(undefined, {
          year: 'numeric',
          month: 'long',
          day: 'numeric',
        })
      : null;

  const shareText = useMemo(() => {
    const name = circleName?.trim() ? `“${circleName.trim()}”` : 'Our savings circle';
    const when = dateLabel ? ` on ${dateLabel}` : '';
    return (
      `${name} reached its goal${when}! ` +
      `Together we saved ${amountLabel} and hit all ${milestoneCount} milestone${milestoneCount === 1 ? '' : 's'} — ` +
      `every contribution counted. Saving works better when we do it together.`
    );
  }, [circleName, dateLabel, amountLabel, milestoneCount]);

  const onCopy = async () => {
    // Called first, inside the click, so the browser still counts it as a
    // user gesture. Falls back to execCommand and never throws.
    const outcome = await copyToClipboard(shareText);
    if (outcome === 'failed') {
      // The card never shows the message itself, so the toast carries it.
      toast.error(manualCopyMessage('celebration message', shareText), { duration: 12000 });
      return;
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  return (
    <div className="rounded-2xl bg-paper-sunk p-5 sm:p-7">
      <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-start sm:gap-7">
        {/* The pot, full: the same picture the page has shown filling up. */}
        <GoalPotProgress percent={100} achieved size={132} label="goal reached" />
        <div className="min-w-0 text-center sm:text-start">
          <h2 className="font-display text-[1.75rem] font-bold leading-tight tracking-tight text-soot">
            We did it — goal achieved!
          </h2>
          <p className="mt-2 max-w-prose text-base leading-relaxed text-soot-2">
            {circleName?.trim() ? (
              <>
                <span className="font-semibold text-soot">{circleName.trim()}</span> reached
                every milestone it set out for
              </>
            ) : (
              <>This circle reached every milestone it set out for</>
            )}
            {dateLabel ? ` on ${dateLabel}` : ''}. Every member&rsquo;s contribution
            made this happen — this win belongs to the whole circle.
          </p>
        </div>
      </div>

      <dl className="mt-6 divide-y divide-paper-line border-t border-paper-line">
        <div className="flex items-baseline justify-between gap-5 py-3">
          <dt className="text-base text-soot-2">Saved together</dt>
          <dd className="text-end text-base font-semibold text-soot">{amountLabel}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-5 py-3">
          <dt className="text-base text-soot-2">Milestones reached</dt>
          <dd className="text-end text-base font-semibold text-soot">
            {milestoneCount} of {milestoneCount}
          </dd>
        </div>
      </dl>

      <div className="mt-4">
        <button type="button" onClick={onCopy} className={buttonClass({ tone: 'ink', full: true })}>
          {copied ? <Check aria-hidden className="h-5 w-5" /> : <Copy aria-hidden className="h-5 w-5" />}
          {copied ? 'Copied — share it with the circle' : 'Copy celebration message'}
        </button>
        <p className="mt-3 text-center text-[15px] text-soot-2">
          Paste it into your circle&rsquo;s WhatsApp chat and celebrate together.
        </p>
      </div>
    </div>
  );
}

export default GoalCelebration;
