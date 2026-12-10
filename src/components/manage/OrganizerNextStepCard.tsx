// OrganizerNextStepCard — "What's next" at the top of the manage page: the
// organizer's one next action, with the button it needs, and the steps
// around it (organizer-next-step.ts decides both).
//
// The button never signs anything itself: the page maps each target to the
// control that does the work (a scroll to it, or the same handler).

import { AlertTriangle, ArrowRight, Check, Circle, Loader2 } from 'lucide-react';
import { useTranslation } from '@/hooks/useTranslation';
import type {
  OrganizerActionTarget,
  OrganizerNextAction,
  OrganizerPlan,
  OrganizerStepStatus,
} from '@/lib/organizer-next-step';

type Words = { key: string; vars?: Record<string, string | number> } | { text: string };

const TONE_CLASS: Record<OrganizerNextAction['tone'], string> = {
  next: 'border-emerald-300',
  waiting: 'border-slate-200',
  unknown: 'border-amber-300',
  ended: 'border-slate-200',
};

const STEP_CLASS: Record<OrganizerStepStatus, string> = {
  done: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  current: 'border-emerald-400 bg-white font-semibold text-slate-950',
  upcoming: 'border-stone-200 bg-white text-slate-500',
  checking: 'border-stone-200 bg-white text-slate-500',
  unknown: 'border-amber-200 bg-amber-50 text-amber-900',
};

function StepIcon({ status }: { status: OrganizerStepStatus }) {
  if (status === 'done') return <Check className="h-3.5 w-3.5" aria-hidden />;
  if (status === 'checking') return <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />;
  if (status === 'unknown') return <AlertTriangle className="h-3.5 w-3.5" aria-hidden />;
  return <Circle className={`h-3 w-3 ${status === 'current' ? 'fill-emerald-500 text-emerald-500' : ''}`} aria-hidden />;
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
    <section
      className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4 sm:p-5"
      data-testid="organizer-next-step"
      aria-live="polite"
    >
      <h2 className="text-sm font-semibold uppercase tracking-[0.18em] text-emerald-800">
        {t('organizer.next.heading')}
      </h2>
      <div className={`mt-3 rounded-xl border bg-white p-4 shadow-sm ${TONE_CLASS[next.tone]}`}>
        <div className="flex items-start gap-3">
          {next.tone === 'unknown' ? (
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" aria-hidden />
          ) : next.key === 'checking' ? (
            <Loader2 className="mt-0.5 h-5 w-5 shrink-0 animate-spin text-slate-500" aria-hidden />
          ) : null}
          <div className="min-w-0">
            <p className="text-base font-semibold text-slate-950">{say(next.title)}</p>
            {next.body ? <p className="mt-1 text-sm leading-6 text-slate-700">{say(next.body)}</p> : null}
            {next.action ? (
              <button
                type="button"
                onClick={() => onAction(next.action!.target)}
                disabled={actionDisabled}
                className="mt-3 inline-flex items-center gap-2 rounded-full bg-slate-950 px-4 py-2 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-stone-300"
              >
                {say(next.action.label)}
                <ArrowRight className="h-4 w-4" aria-hidden />
              </button>
            ) : null}
          </div>
        </div>
      </div>
      {steps.length > 0 ? (
        <ol className="mt-3 flex flex-wrap gap-2 text-xs" aria-label={t('organizer.next.heading')}>
          {steps.map((step) => (
            <li
              key={step.key}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 ${STEP_CLASS[step.status]}`}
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
