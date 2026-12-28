import Link from 'next/link';
import type { ReactNode } from 'react';
import { AlertTriangle, ArrowLeft, CheckCircle2, ChevronDown, Info, OctagonAlert } from 'lucide-react';
import { WovenBand } from './WovenBand';

/**
 * A signed-in screen: a black stage that says where you are and what to do
 * next, then plain paper for the details.
 */
export function Screen({ stage, children, width = 'normal' }: { stage?: ReactNode; children?: ReactNode; width?: 'narrow' | 'normal' | 'wide' }) {
  const max = { narrow: 'max-w-xl', normal: 'max-w-3xl', wide: 'max-w-6xl' }[width];
  return (
    <main id="content" tabIndex={-1} className="focus:outline-none min-h-screen bg-paper pb-[calc(var(--tabbar)+3rem)] text-soot">
      {stage && (
        <div className="bg-night text-mist">
          <div className={`mx-auto ${max} px-5 pb-8 pt-5 sm:px-8 sm:pb-10 sm:pt-7`}>{stage}</div>
          <WovenBand />
        </div>
      )}
      <div className={`mx-auto ${max} px-5 pt-8 sm:px-8 sm:pt-10`}>{children}</div>
    </main>
  );
}

/** "Where am I": the way back, the title and an optional status beside it. */
export function StageHeader({ back, title, status, children }: { back?: { href: string; label: string }; title: ReactNode; status?: ReactNode; children?: ReactNode }) {
  return (
    <header>
      {back && (
        <Link href={back.href} className="-ms-1 mb-3 inline-flex min-h-[44px] items-center gap-2 rounded-full px-1 text-[15px] font-medium text-mist-2 hover:text-mist focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold">
          <ArrowLeft aria-hidden className="h-[18px] w-[18px] rtl:rotate-180" />
          {back.label}
        </Link>
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="font-display text-[clamp(1.875rem,1.5rem+1.9vw,2.75rem)] font-bold leading-[1.08] tracking-tight [overflow-wrap:anywhere]">{title}</h1>
        {status}
      </div>
      {children && <div className="mt-2.5 max-w-prose text-[17px] leading-relaxed text-mist-2">{children}</div>}
    </header>
  );
}

/** A block of the page. No box: a heading and space do the grouping. */
export function Section({ id, title, action, intro, children, className = '' }: { id?: string; title?: ReactNode; action?: ReactNode; intro?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section id={id} className={`scroll-mt-24 border-t border-paper-line py-8 first:border-t-0 first:pt-0 ${className}`}>
      {(title || action) && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          {title && <h2 className="text-[21px] font-semibold leading-tight tracking-tight">{title}</h2>}
          {action}
        </div>
      )}
      {intro && <p className="-mt-1.5 mb-4 max-w-prose text-base leading-relaxed text-soot-2">{intro}</p>}
      {children}
    </section>
  );
}

/** Label and value on one line; use it in place of a grid of small tiles. */
export function Facts({ items, onNight = false }: { items: { label: ReactNode; value: ReactNode; note?: ReactNode }[]; onNight?: boolean }) {
  return (
    <dl className={`divide-y ${onNight ? 'divide-white/10' : 'divide-paper-line'}`}>
      {items.map((item, i) => (
        <div key={i} className="flex items-baseline justify-between gap-5 py-3 first:pt-0 last:pb-0">
          <dt className={`shrink-0 text-base ${onNight ? 'text-mist-2' : 'text-soot-2'}`}>{item.label}</dt>
          <dd className="min-w-0 text-end text-base font-semibold [overflow-wrap:anywhere]">
            {item.value}
            {item.note && <span className={`block text-sm font-normal ${onNight ? 'text-mist-2' : 'text-soot-3'}`}>{item.note}</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export type NoticeTone = 'info' | 'done' | 'attention' | 'danger';
const NOTICE = {
  info: { box: 'bg-ndop-50 text-ndop-800', Icon: Info },
  done: { box: 'bg-leaf-50 text-leaf-800', Icon: CheckCircle2 },
  attention: { box: 'bg-amber-50 text-amber-900', Icon: AlertTriangle },
  danger: { box: 'bg-camwood-50 text-camwood-800', Icon: OctagonAlert },
} as const;

/** One message, one tone. `role="alert"` only for a failure the person just caused. */
export function Notice({ tone = 'info', title, action, children, role }: { tone?: NoticeTone; title?: ReactNode; action?: ReactNode; children?: ReactNode; role?: 'alert' | 'status' }) {
  const { box, Icon } = NOTICE[tone];
  return (
    <div role={role} className={`flex gap-3 rounded-2xl px-4 py-3.5 ${box}`}>
      <Icon aria-hidden className="mt-0.5 h-5 w-5 shrink-0" />
      <div className="min-w-0 flex-1 text-base leading-relaxed">
        {title && <p className="font-semibold">{title}</p>}
        {children}
        {action && <div className="mt-3 flex flex-wrap gap-2">{action}</div>}
      </div>
    </div>
  );
}

/** Status in words with a dot: never colour alone. */
export function Status({ tone = 'idle', children, onNight = false }: { tone?: 'idle' | 'done' | 'attention' | 'danger'; children: ReactNode; onNight?: boolean }) {
  const dot = { idle: 'bg-slate-400', done: 'bg-leaf-400', attention: 'bg-gold', danger: 'bg-camwood-400' }[tone];
  return (
    <span className={`inline-flex items-center gap-2 whitespace-nowrap rounded-full px-3 py-1 text-sm font-semibold ${onNight ? 'bg-white/10 text-mist' : 'bg-paper-sunk text-soot'}`}>
      <span aria-hidden className={`h-2 w-2 rounded-full ${dot}`} />
      {children}
    </span>
  );
}

export function EmptyState({ title, children, action, art }: { title: ReactNode; children?: ReactNode; action?: ReactNode; art?: ReactNode }) {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center py-8 text-center">
      {art && <div className="mb-6 w-44">{art}</div>}
      <p className="font-display text-[1.75rem] font-bold leading-tight">{title}</p>
      {children && <div className="mt-2 text-base leading-relaxed text-soot-2">{children}</div>}
      {action && <div className="mt-6 flex w-full flex-col items-stretch gap-3 sm:w-auto sm:flex-row">{action}</div>}
    </div>
  );
}

/** Same height as what replaces it, so the page does not jump. */
export function Skeleton({ className = 'h-5 w-full', onNight = false }: { className?: string; onNight?: boolean }) {
  return <span aria-hidden className={`block animate-pulse rounded-lg ${onNight ? 'bg-white/10' : 'bg-paper-sunk'} ${className}`} />;
}

/** Detail most people never need, one tap away. */
export function More({ summary, children, id, open }: { summary: ReactNode; children: ReactNode; id?: string; open?: boolean }) {
  return (
    <details id={id} open={open} className="group border-t border-paper-line last:border-b">
      <summary className="flex min-h-[56px] cursor-pointer list-none items-center justify-between gap-4 py-3 text-[17px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold [&::-webkit-details-marker]:hidden">
        {summary}
        <ChevronDown aria-hidden className="h-5 w-5 shrink-0 text-soot-3 transition-transform duration-200 group-open:rotate-180" />
      </summary>
      <div className="pb-6 text-base leading-relaxed">{children}</div>
    </details>
  );
}
