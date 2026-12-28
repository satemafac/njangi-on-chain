import Link from 'next/link';
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';

/**
 * `gold` is the next step: at most one on a screen. `ink` is the main action of
 * a secondary area, `quiet` everything else, `danger` what cannot be undone.
 * On the black stage pass `onNight` so `quiet` stays legible.
 */
export type ButtonTone = 'gold' | 'ink' | 'quiet' | 'danger' | 'text';
type Look = { tone?: ButtonTone; size?: 'md' | 'sm'; full?: boolean; onNight?: boolean };

export function buttonClass({ tone = 'quiet', size = 'md', full = false, onNight = false }: Look = {}): string {
  const tones: Record<ButtonTone, string> = {
    gold: 'bg-gold text-soot hover:bg-[#f0bd5e]',
    ink: 'bg-soot text-paper hover:bg-slate-700',
    quiet: onNight
      ? 'border border-white/25 text-mist hover:bg-white/10'
      : 'border border-slate-300 bg-white text-soot hover:border-slate-400 hover:bg-paper-sunk',
    danger: 'bg-camwood-600 text-white hover:bg-camwood-700',
    text: onNight
      ? 'text-gold underline-offset-4 hover:underline'
      : 'text-soot underline decoration-slate-300 underline-offset-4 hover:decoration-soot',
  };
  const sizes = size === 'sm' ? 'min-h-[44px] px-4 text-[15px]' : 'min-h-[52px] px-6 text-[17px]';
  return [
    'inline-flex items-center justify-center gap-2 rounded-full py-2 text-center font-semibold leading-tight',
    'transition-[background-color,border-color,transform] duration-150 active:scale-[0.98]',
    'disabled:cursor-not-allowed disabled:opacity-70 disabled:saturate-50 disabled:active:scale-100',
    'focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-gold focus-visible:ring-offset-2',
    onNight ? 'focus-visible:ring-offset-night' : 'focus-visible:ring-offset-paper',
    tone === 'text' ? sizes.replace(/px-\d/, 'px-1') : sizes,
    tones[tone],
    full ? 'w-full' : '',
  ].join(' ');
}

export const Button = forwardRef<
  HTMLButtonElement,
  Look & ButtonHTMLAttributes<HTMLButtonElement> & { busy?: boolean; icon?: ReactNode }
>(function Button({ tone, size, full, onNight, busy, icon, className = '', children, disabled, type = 'button', ...rest }, ref) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={`${buttonClass({ tone, size, full, onNight })} ${className}`}
      {...rest}
    >
      {busy ? <Loader2 aria-hidden className="h-5 w-5 shrink-0 animate-spin" /> : icon}
      {children}
    </button>
  );
});

export function ButtonLink({
  href, tone, size, full, onNight, icon, className = '', children, external = false,
}: Look & { href: string; icon?: ReactNode; className?: string; children: ReactNode; external?: boolean }) {
  const cls = `${buttonClass({ tone, size, full, onNight })} ${className}`;
  return external ? (
    <a href={href} target="_blank" rel="noopener noreferrer" className={cls}>{icon}{children}</a>
  ) : (
    <Link href={href} className={cls}>{icon}{children}</Link>
  );
}
