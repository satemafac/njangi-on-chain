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
          <Loader2 className="mt-0.5 h-5 w-5 shrink-0 animate-spin motion-reduce:animate-none text-soot-2" aria-hidden />
        ) : (
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-leaf-700" aria-hidden />
        )}
        <div>
          <p className="text-[17px] font-semibold leading-tight text-soot">
            {t('safety.summary.eyebrow')}
          </p>
          <p className="mt-1 max-w-prose text-base leading-relaxed text-soot-2">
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
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full px-4 py-2 text-[15px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-gold focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 border border-slate-300 bg-white text-soot hover:border-slate-400 hover:bg-paper-sunk"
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
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full px-4 py-2 text-[15px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-gold focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 border border-slate-300 bg-white text-soot hover:border-slate-400 hover:bg-paper-sunk"
          >
            {expanded ? t('safety.summary.hide') : t('safety.summary.show')}
            {expanded ? <ChevronUp className="h-4 w-4" aria-hidden /> : <ChevronDown className="h-4 w-4" aria-hidden />}
          </button>
        ) : null}
      </div>
    </div>
  );
}
