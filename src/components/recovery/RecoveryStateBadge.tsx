import React from 'react';
import { AlertTriangle, CheckCircle2, CircleDot } from 'lucide-react';

interface RecoveryStateBadgeProps {
  rawState?: number | null;
  stateLabel?: string | null;
  className?: string;
}

export function RecoveryStateBadge({
  rawState,
  stateLabel,
  className = '',
}: RecoveryStateBadgeProps) {
  const resolvedLabel =
    stateLabel || (rawState === 3 ? 'Stopped, deposits returned' : rawState === 2 ? 'Stopped' : rawState === 1 ? 'Stop proposed' : 'No stop in progress');
  const toneClass =
    rawState === 3
      ? 'bg-emerald-100 text-emerald-800'
      : rawState === 2
        ? 'bg-red-100 text-red-800'
        : rawState === 1
          ? 'bg-amber-100 text-amber-800'
          : 'bg-slate-100 text-soot-2';
  const Icon = rawState === 3 ? CheckCircle2 : rawState === 2 ? AlertTriangle : CircleDot;

  return (
    <span
      className={`inline-flex items-center rounded-full px-3 py-1 text-sm font-medium ${toneClass} ${className}`.trim()}
      aria-label={`Stop status: ${resolvedLabel}`}
    >
      <Icon aria-hidden className="me-1.5 h-3.5 w-3.5" />
      {resolvedLabel}
    </span>
  );
}
