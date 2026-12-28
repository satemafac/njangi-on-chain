// ContractChangeGate — asks a signed-in member to confirm when this site has
// moved to another version of the contract, and stops them outright when the
// site is set to a contract that is not on the approved list.
//
// The decision is src/lib/contract-ack.ts; the site's state is
// src/lib/contract-status.ts. This file is the two dialogs and the
// localStorage read/write.
//
// Mounted inside AuthProvider next to the legal and address-drift gates, for
// the same reason: it must cover a restored session, not only a fresh login.
//
// Which pages it covers:
//   - "changed": every page except the legal gate's exempt set (claim,
//     refund, recovery and the /legal and /auth pages stay reachable, as
//     they do for the other gates) and /contract itself, so the member can
//     read the check page the dialog links to.
//   - "stop": every page except /contract, /legal and /auth. Nothing should
//     be signed against a contract that is not approved, so the circle pages
//     are not exempt here. A Vercel build refuses such a configuration
//     (scripts/approved-contract-gate.cjs), so in practice this is seen only
//     in a local build, where it can be dismissed.
//
// Copy lives in the shared i18n dictionary (contractGate.* keys, EN + FR).
//
// The shell below draws the shared Sheet (a sheet from the bottom edge on a
// phone, a centred panel on desktop) without its portal: these dialogs must
// be in the page's own markup, cannot be closed by a tap outside or Escape,
// and their tests render them to static markup.

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useTranslation } from '@/hooks/useTranslation';
import { Facts, Notice, buttonClass } from '@/components/njangi';
import { SUPPORT_EMAIL, SUPPORT_MAILTO } from '../lib/constants';
import {
  contractAckKey,
  decideContractPrompt,
  readContractAck,
  writeContractAck,
  type ContractPrompt,
} from '../lib/contract-ack';
import { getSiteContractStatus, shortenId, type SiteContractStatus } from '../lib/contract-status';
import { isLegalGateExemptPath } from '../lib/legal-acceptance';
import type { ApprovedVersion } from '../../scripts/lib/contract-guard';

const STOP_EXEMPT_PREFIXES = ['/contract', '/legal', '/auth'] as const;

function isUnder(pathname: string, prefixes: readonly string[]): boolean {
  return prefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

/** True when the dialog for `kind` must not cover `pathname`. */
export function isContractGateExemptPath(kind: 'changed' | 'stop', pathname: string): boolean {
  if (kind === 'stop') {
    return isUnder(pathname, STOP_EXEMPT_PREFIXES);
  }
  return isUnder(pathname, ['/contract']) || isLegalGateExemptPath(pathname);
}

function formatDate(iso: string, locale: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString(locale === 'fr' ? 'fr-FR' : 'en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function DialogShell({
  titleId,
  title,
  children,
  footer,
}: {
  titleId: string;
  title: string;
  children: React.ReactNode;
  footer: React.ReactNode;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const { t, locale, setLocale } = useTranslation();

  useEffect(() => {
    dialogRef.current?.focus();
  }, []);

  return (
    <div className="sheet-scrim fixed inset-0 z-[100] flex items-end justify-center bg-night/60 sm:items-center sm:p-4" role="presentation" data-state="open">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-state="open"
        className="sheet-up flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[28px] bg-paper text-soot shadow-2xl focus:outline-none sm:max-h-[86dvh] sm:max-w-lg sm:rounded-[28px]"
      >
        <header className="flex items-start justify-between gap-4 px-6 pb-3 pt-6">
          <h2 id={titleId} className="min-w-0 font-display text-[1.75rem] font-bold leading-tight">
            {title}
          </h2>
          <div
            className="inline-flex shrink-0 rounded-full bg-paper-sunk p-1 text-[15px] font-semibold"
            role="group"
            aria-label={t('contractGate.languageLabel')}
          >
            {(['en', 'fr'] as const).map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => setLocale(code)}
                aria-pressed={locale === code}
                className={`min-h-[44px] min-w-[48px] rounded-full px-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold ${
                  locale === code ? 'bg-soot text-paper' : 'text-soot-2 hover:text-soot'
                }`}
              >
                {code.toUpperCase()}
              </button>
            ))}
          </div>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 pb-6">{children}</div>
        <footer className="border-t border-paper-line px-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-4">{footer}</footer>
      </div>
    </div>
  );
}

export interface ContractChangedModalProps {
  version: ApprovedVersion;
  onConfirm: () => void;
}

/** "This site moved to version N": what changed, the address, a link to check, one button. */
export function ContractChangedModal({ version, onConfirm }: ContractChangedModalProps) {
  const { t, locale } = useTranslation();
  const summary = locale === 'fr' ? version.summary.fr : version.summary.en;

  return (
    <DialogShell
      titleId="contract-changed-title"
      title={t('contractGate.title')}
      footer={
        <button
          type="button"
          onClick={onConfirm}
          data-testid="contract-changed-confirm"
          className={buttonClass({ tone: 'ink', full: true })}
        >
          {t('contractGate.confirm', { version: version.version })}
        </button>
      }
    >
      <p className="text-[17px] leading-relaxed">
        {t('contractGate.intro', {
          version: version.version,
          date: formatDate(version.publishedAt, locale),
        })}
      </p>

      <div className="my-5 border-y border-paper-line py-4">
        <p className="text-base text-soot-2">{t('contractGate.whatChanged')}</p>
        <p className="mt-1 text-base font-semibold leading-relaxed">{summary}</p>
        <div className="mt-4 border-t border-paper-line pt-4">
          <Facts
            items={[
              {
                label: t('contractGate.addressLabel'),
                value: (
                  <span className="font-mono text-[15px]" title={version.packageId}>
                    {shortenId(version.packageId)}
                  </span>
                ),
              },
            ]}
          />
          <p className="mt-2 text-base">
            <Link
              href="/contract"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[44px] items-center font-semibold underline decoration-slate-300 underline-offset-4 hover:decoration-soot focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
            >
              {t('contractGate.check')}
            </Link>
          </p>
        </div>
      </div>

      <Notice tone="done">{t('contractGate.reassure')}</Notice>
      <p className="mt-5 text-base font-semibold leading-relaxed">{t('contractGate.fromNow')}</p>
    </DialogShell>
  );
}

export interface ContractStopModalProps {
  /** Set only outside production builds: lets a developer get past the dialog. */
  onDismiss?: () => void;
}

/** "Do not sign anything here": the site is set to a contract that is not approved. */
export function ContractStopModal({ onDismiss }: ContractStopModalProps) {
  const { t } = useTranslation();
  return (
    <DialogShell
      titleId="contract-stop-title"
      title={t('contractGate.stopTitle')}
      footer={
        onDismiss ? (
          <button
            type="button"
            onClick={onDismiss}
            className={`w-full ${buttonClass({ tone: 'quiet' })}`}
          >
            {t('contractGate.stopDismissDev')}
          </button>
        ) : (
          <a href={SUPPORT_MAILTO} className={buttonClass({ tone: 'ink', full: true })}>
            {SUPPORT_EMAIL}
          </a>
        )
      }
    >
      <Notice tone="danger">
        <p className="font-semibold">{t('contractGate.stopBody')}</p>
      </Notice>
      <p className="mt-5 text-base leading-relaxed text-soot-2">
        {t('contractGate.stopSupport', { email: SUPPORT_EMAIL })}
      </p>
    </DialogShell>
  );
}

export interface ContractChangeGateProps {
  /** True once the user is authenticated (login or session restore). */
  active: boolean;
  /** The signed-in member's address; the confirmation is remembered per address. */
  address: string | null;
  /** Test seam: defaults to the status of this deployment. */
  site?: SiteContractStatus;
}

export function ContractChangeGate({ active, address, site: siteOverride }: ContractChangeGateProps) {
  const router = useRouter();
  const [prompt, setPrompt] = useState<ContractPrompt>({ kind: 'none' });
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (!active || !address) {
      setPrompt({ kind: 'none' });
      setDismissed(false);
      return;
    }
    const site = siteOverride ?? getSiteContractStatus();
    const storage = typeof window !== 'undefined' ? window.localStorage : null;
    const key = contractAckKey(site.network, address);
    const next = decideContractPrompt({ site, storedPackageId: readContractAck(storage, key) });
    if (next.kind === 'baseline') {
      // First sight on this device: remember it, ask nothing.
      writeContractAck(storage, key, next.packageId);
      setPrompt({ kind: 'none' });
      return;
    }
    setPrompt(next);
  }, [active, address, siteOverride]);

  if (!active || !address || dismissed) {
    return null;
  }

  if (prompt.kind === 'stop') {
    if (isContractGateExemptPath('stop', router.pathname)) return null;
    const canDismiss = process.env.NODE_ENV !== 'production';
    return <ContractStopModal onDismiss={canDismiss ? () => setDismissed(true) : undefined} />;
  }

  if (prompt.kind === 'changed') {
    if (isContractGateExemptPath('changed', router.pathname)) return null;
    const version = prompt.to;
    return (
      <ContractChangedModal
        version={version}
        onConfirm={() => {
          const site = siteOverride ?? getSiteContractStatus();
          const storage = typeof window !== 'undefined' ? window.localStorage : null;
          writeContractAck(storage, contractAckKey(site.network, address), version.packageId);
          setPrompt({ kind: 'none' });
        }}
      />
    );
  }

  return null;
}

export default ContractChangeGate;
