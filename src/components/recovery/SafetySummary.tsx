// SafetySummary — the one line that stands in for the safety cards (away
// period, delegate, emergency stop) when nothing about them needs anyone
// (safety-disclosure.ts). The full cards stay one tap away. While the
// circle's settings are loading it says so; when the read failed it says it
// couldn't check and offers a retry, never "nothing needs you", and there
// are no cards to open: they would only show what was not read.

import { AlertTriangle, ChevronDown, ChevronUp, Loader2, ShieldCheck } from 'lucide-react';
import { useTranslation } from '@/hooks/useTranslation';
import type { SafetyView } from '@/lib/safety-disclosure';

export function SafetySummary({
  view,
  expanded,
  onToggle,
  onRetry,
  retrying = false,
  detailsId,
}: {
  /** Never 'full': the page shows the cards themselves then. */
  view: Exclude<SafetyView, { kind: 'full' }>;
  expanded: boolean;
  onToggle: () => void;
  onRetry: () => void;
  retrying?: boolean;
  /** The id of the element holding the full cards, for aria-controls. */
  detailsId: string;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between" data-testid="safety-summary">
      <div className="flex items-start gap-3">
        {view.kind === 'unread' ? (
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" aria-hidden />
        ) : view.kind === 'checking' ? (
          <Loader2 className="mt-0.5 h-5 w-5 shrink-0 animate-spin text-slate-500" aria-hidden />
        ) : (
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" aria-hidden />
        )}
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">
            {t('safety.summary.eyebrow')}
          </p>
          <p className="mt-1 text-sm leading-6 text-slate-700">
            {view.kind === 'unread'
              ? t('safety.summary.unread')
              : view.kind === 'checking'
                ? t('safety.summary.checking')
                : t('safety.summary.quiet')}
          </p>
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap gap-2">
        {view.kind === 'unread' ? (
          <button
            type="button"
            onClick={onRetry}
            disabled={retrying}
            className="inline-flex items-center rounded-full border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {t('safety.summary.retry')}
          </button>
        ) : null}
        {view.kind === 'quiet' ? (
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={expanded}
            aria-controls={detailsId}
            className="inline-flex items-center gap-1.5 rounded-full border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-stone-50"
          >
            {expanded ? t('safety.summary.hide') : t('safety.summary.show')}
            {expanded ? <ChevronUp className="h-4 w-4" aria-hidden /> : <ChevronDown className="h-4 w-4" aria-hidden />}
          </button>
        ) : null}
      </div>
    </div>
  );
}
