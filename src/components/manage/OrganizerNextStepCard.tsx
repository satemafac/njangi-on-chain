// OrganizerNextStepCard — "What's next" at the top of the manage page: the
// organizer's one next action, with the button it needs, and the steps
// around it (organizer-next-step.ts decides both).
//
// The button never signs anything itself: the page maps each target to the
// control that does the work (a scroll to it, or the same handler).

import { AlertTriangle, ArrowRight, Check, Circle, Loader2 } from 'lucide-react';
import { useTranslation } from '@/hooks/useTranslation';
import { Button } from '@/components/njangi';
import type {
  OrganizerActionTarget,
  OrganizerPlan,
  OrganizerStepStatus,
} from '@/lib/organizer-next-step';

type Words = { key: string; vars?: Record<string, string | number> } | { text: string };

// The card sits on the page's black stage: no box of its own. The step that
// is the organizer's to do gets the screen's one gold button; a step she is
// only waiting on gets a quiet one.
const STEP_CLASS: Record<OrganizerStepStatus, string> = {
  done: 'text-mist-2',
  current: 'font-semibold text-mist',
  upcoming: 'text-mist-2 opacity-70',
  checking: 'text-mist-2 opacity-70',
  unknown: 'text-gold',
};

function StepIcon({ status }: { status: OrganizerStepStatus }) {
  if (status === 'done') return <Check className="h-4 w-4 text-leaf-400" aria-hidden />;
  if (status === 'checking') return <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden />;
  if (status === 'unknown') return <AlertTriangle className="h-4 w-4" aria-hidden />;
  return (
    <Circle
      className={`h-3 w-3 ${status === 'current' ? 'fill-gold text-gold' : ''}`}
      aria-hidden
    />
  );
}

export function OrganizerNextStepCard({
  plan,
  onAction,
  actionDisabled = false,
}: {
  plan: OrganizerPlan;
  onAction: (target: OrganizerActionTarget) => void;
  /** The page is busy with a transaction: the button waits. */
  actionDisabled?: boolean;
}) {
  const { t } = useTranslation();
  const say = (words: Words): string => ('text' in words ? words.text : t(words.key, words.vars));
  const { next, steps } = plan;

  return (
    <section data-testid="organizer-next-step" aria-live="polite">
      <h2 className="text-[15px] font-medium text-mist-2">{t('organizer.next.heading')}</h2>
      <div className="mt-1 flex items-start gap-3">
        {next.tone === 'unknown' ? (
          <AlertTriangle className="mt-1.5 h-5 w-5 shrink-0 text-gold" aria-hidden />
        ) : next.key === 'checking' ? (
          <Loader2 className="mt-1.5 h-5 w-5 shrink-0 animate-spin text-mist-2 motion-reduce:animate-none" aria-hidden />
        ) : null}
        <div className="min-w-0 flex-1">
          <p className="text-[22px] font-semibold leading-snug text-mist sm:text-2xl">{say(next.title)}</p>
          {next.body ? (
            <p className="mt-2 max-w-prose text-[17px] leading-relaxed text-mist-2">{say(next.body)}</p>
          ) : null}
          {next.action ? (
            <Button
              tone={next.tone === 'next' ? 'gold' : 'quiet'}
              onNight
              onClick={() => onAction(next.action!.target)}
              disabled={actionDisabled}
              className="mt-5 w-full sm:w-auto"
            >
              {say(next.action.label)}
              <ArrowRight className="h-5 w-5 rtl:rotate-180" aria-hidden />
            </Button>
          ) : null}
        </div>
      </div>
      {steps.length > 0 ? (
        <ol
          className="mt-6 flex flex-wrap gap-x-5 gap-y-1.5 text-sm"
          aria-label={t('organizer.next.heading')}
        >
          {steps.map((step) => (
            <li
              key={step.key}
              className={`inline-flex min-h-[24px] items-center gap-1.5 ${STEP_CLASS[step.status]}`}
              aria-current={step.status === 'current' ? 'step' : undefined}
            >
              <StepIcon status={step.status} />
              <span>{t(step.labelKey, step.vars)}</span>
              <span className="sr-only">({t(`organizer.step.status.${step.status}`)})</span>
            </li>
          ))}
        </ol>
      ) : null}
    </section>
  );
}
