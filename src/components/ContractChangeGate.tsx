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
// Structure mirrors AddressDriftModal: same overlay, same dialog shell.

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useTranslation } from '@/hooks/useTranslation';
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
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4" role="presentation">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[#e6ddd1] bg-[#fbfaf7] shadow-2xl"
      >
        <header className="flex items-start justify-between gap-3 border-b border-[#e6ddd1] bg-[#f1ece4]/80 px-5 py-4">
          <h2 id={titleId} className="text-lg font-bold text-[#111827]">
            {title}
          </h2>
          <div
            className="inline-flex shrink-0 overflow-hidden rounded-full border border-[#ddd5ca] bg-white text-xs font-semibold"
            role="group"
            aria-label={t('contractGate.languageLabel')}
          >
            {(['en', 'fr'] as const).map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => setLocale(code)}
                aria-pressed={locale === code}
                className={
                  locale === code
                    ? 'bg-[#111827] px-3 py-1.5 text-white'
                    : 'px-3 py-1.5 text-[#556070] hover:text-[#111827]'
                }
              >
                {code.toUpperCase()}
              </button>
            ))}
          </div>
        </header>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        <footer className="border-t border-[#e6ddd1] bg-[#f1ece4]/60 px-5 py-4">{footer}</footer>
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
          className="w-full rounded-xl bg-[#111827] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1f2937]"
        >
          {t('contractGate.confirm', { version: version.version })}
        </button>
      }
    >
      <p className="text-sm leading-relaxed text-[#374151]">
        {t('contractGate.intro', {
          version: version.version,
          date: formatDate(version.publishedAt, locale),
        })}
      </p>

      <div className="mt-4 space-y-3">
        <div className="rounded-xl border border-[#e6ddd1] bg-white p-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#8a8578]">
            {t('contractGate.whatChanged')}
          </p>
          <p className="mt-1 text-sm leading-relaxed text-[#111827]">{summary}</p>
        </div>
        <div className="rounded-xl border border-[#e6ddd1] bg-white p-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#8a8578]">
            {t('contractGate.addressLabel')}
          </p>
          <p className="mt-1 break-all font-mono text-xs text-[#111827]" title={version.packageId}>
            {shortenId(version.packageId)}
          </p>
          <p className="mt-2 text-sm">
            <Link
              href="/contract"
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-[#111827] underline underline-offset-4 hover:opacity-80"
            >
              {t('contractGate.check')}
            </Link>
          </p>
        </div>
      </div>

      <div className="mt-4 rounded-xl border border-emerald-300 bg-emerald-50 p-3">
        <p className="text-xs leading-relaxed text-emerald-900">{t('contractGate.reassure')}</p>
      </div>
      <p className="mt-4 text-sm font-semibold leading-relaxed text-[#111827]">{t('contractGate.fromNow')}</p>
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
            className="w-full rounded-xl border border-[#ddd5ca] bg-white px-4 py-2.5 text-sm font-semibold text-[#111827] hover:bg-[#f6f2ea]"
          >
            {t('contractGate.stopDismissDev')}
          </button>
        ) : (
          <a
            href={SUPPORT_MAILTO}
            className="block w-full rounded-xl bg-[#111827] px-4 py-2.5 text-center text-sm font-semibold text-white hover:bg-[#1f2937]"
          >
            {SUPPORT_EMAIL}
          </a>
        )
      }
    >
      <div className="rounded-xl border border-red-300 bg-red-50 p-3">
        <p className="text-sm font-semibold leading-relaxed text-red-900">{t('contractGate.stopBody')}</p>
      </div>
      <p className="mt-4 text-sm leading-relaxed text-[#374151]">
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
