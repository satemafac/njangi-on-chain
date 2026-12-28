import React, { useEffect, useRef, useState } from 'react';
import { Check, Globe } from 'lucide-react';
import { useTranslation } from '@/hooks/useTranslation';
import { SUPPORTED_LOCALE_OPTIONS, type Locale } from '@/lib/i18n';

/**
 * Minimal locale dropdown. Backs onto the tiny `src/lib/i18n.ts` store
 * (no i18next dependency); flipping the locale immediately re-renders
 * any component that uses `useTranslation`.
 *
 * `variant` themes the control: 'light' (default) for the app's light pages,
 * 'dark' for near-black pages, 'glass' for the landing's frosted Apple-style
 * bar. Only the className strings change — the markup, behavior, and a11y
 * attributes are identical across variants.
 *
 * 'list' is the same choice laid out in full, for a sheet on a phone: every
 * language is a 48px row, so nothing opens over the sheet.
 */
export function LocaleSwitcher({
  compact = false,
  variant = 'light',
}: {
  compact?: boolean;
  variant?: 'light' | 'dark' | 'glass' | 'list';
}) {
  const { locale, setLocale } = useTranslation();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handler = (event: MouseEvent) => {
      if (!rootRef.current) return;
      if (!rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  const currentLabel = SUPPORTED_LOCALE_OPTIONS.find((opt) => opt.code === locale)?.label ?? locale;

  const isDark = variant === 'dark';
  const isGlass = variant === 'glass';

  const triggerClass = isGlass
    ? `inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] font-medium text-mist-2 transition-colors duration-200 hover:bg-white/[0.14] hover:text-mist focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/80 ${
        compact ? 'h-8 px-3 text-[12px]' : 'h-10 px-4 text-[14px]'
      }`
    : isDark
    ? compact
      ? 'inline-flex items-center gap-1.5 rounded-full border border-[#2a2620] bg-[#13121a]/70 px-3 py-2 text-xs font-medium text-[#cfc8ba] transition hover:border-[#E8B04B]/50 hover:text-[#f6d99a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f6d99a]'
      : 'inline-flex h-10 items-center gap-2 rounded-full border border-[#2a2620] bg-[#13121a]/70 px-4 text-sm font-medium text-[#cfc8ba] transition hover:border-[#E8B04B]/50 hover:text-[#f6d99a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f6d99a]'
    : compact
      ? 'inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-slate-300 bg-white px-3.5 text-sm font-semibold text-soot transition hover:border-slate-400 hover:bg-paper-sunk focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold'
      : 'inline-flex min-h-[44px] items-center gap-2 rounded-full border border-slate-300 bg-white px-4 text-[15px] font-semibold text-soot transition hover:border-slate-400 hover:bg-paper-sunk focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold';

  const panelClass = isGlass
    ? 'absolute end-0 z-50 mt-2 w-44 overflow-hidden rounded-2xl bg-[#1c1c1e]/95 py-1 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.9)] ring-1 ring-white/[0.08] backdrop-blur-xl'
    : isDark
    ? 'absolute end-0 z-50 mt-2 w-44 overflow-hidden rounded-2xl border border-[#2a2620] bg-[#13121a] shadow-[0_24px_60px_-30px_rgba(0,0,0,0.9)]'
    : 'absolute end-0 z-50 mt-2 w-48 overflow-hidden rounded-2xl border border-paper-line bg-white py-1 shadow-xl';

  const optionClass = (selected: boolean) =>
    isGlass
      ? `flex w-full items-center justify-between px-4 py-2.5 text-[14px] transition-colors hover:bg-white/[0.06] ${
          selected ? 'font-semibold text-gold' : 'text-mist-2'
        }`
      : isDark
      ? `flex w-full items-center justify-between px-4 py-2.5 text-sm transition hover:bg-white/[0.04] ${
          selected ? 'font-semibold text-[#E8B04B]' : 'text-[#cfc8ba]'
        }`
      : `flex min-h-[44px] w-full items-center justify-between px-4 py-2 text-[15px] transition hover:bg-paper-sunk ${
          selected ? 'font-semibold text-soot' : 'text-soot-2'
        }`;

  const codeClass = isGlass
    ? 'text-[11px] uppercase tracking-wider text-mist-3'
    : isDark
    ? 'text-xs uppercase tracking-wider text-[#8b8578]'
    : 'text-sm uppercase text-soot-3';

  if (variant === 'list') {
    return (
      <div role="radiogroup" aria-label="Language" className="grid grid-cols-2 gap-2">
        {SUPPORTED_LOCALE_OPTIONS.map((opt) => {
          const selected = opt.code === locale;
          return (
            <button
              key={opt.code}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => setLocale(opt.code as Locale)}
              className={`flex min-h-[48px] items-center justify-between gap-2 rounded-2xl border px-4 text-start text-base transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold ${
                selected
                  ? 'border-soot bg-white font-semibold text-soot'
                  : 'border-paper-line bg-white/60 text-soot-2 hover:border-slate-400'
              }`}
            >
              <span className="min-w-0 truncate">{opt.label}</span>
              {selected && <Check aria-hidden className="h-[18px] w-[18px] shrink-0" />}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={triggerClass}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <Globe className={compact ? 'h-3.5 w-3.5' : 'h-4 w-4'} />
        <span>{locale.toUpperCase()}</span>
      </button>
      {open ? (
        <div role="listbox" className={panelClass}>
          {SUPPORTED_LOCALE_OPTIONS.map((opt) => (
            <button
              key={opt.code}
              type="button"
              role="option"
              aria-selected={opt.code === locale}
              onClick={() => {
                setLocale(opt.code as Locale);
                setOpen(false);
              }}
              className={optionClass(opt.code === locale)}
            >
              <span>{opt.label}</span>
              <span className={codeClass}>{opt.code}</span>
            </button>
          ))}
        </div>
      ) : null}
      <span className="sr-only">{currentLabel}</span>
    </div>
  );
}

export default LocaleSwitcher;
