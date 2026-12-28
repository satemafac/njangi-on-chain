// LegalAcceptanceModal — blocking legal acceptance gate
// (docs/legal-drafts/ACCEPTANCE-GATE-SPEC.md "UX" / "When the gate triggers").
//
// Two exports:
//  * LegalAcceptanceGate — mounted once inside AuthProvider. After
//    authentication it checks GET /api/legal/status and renders the modal
//    when any doc's current version is unaccepted (first login OR version
//    bump). Recovery/claim routes are never gated: see
//    isLegalGateExemptPath in src/lib/legal-acceptance.ts.
//  * LegalAcceptanceModal — the blocking dialog itself: no dismiss/escape,
//    drawn like the shared Sheet but kept in the page's own markup with its
//    own focus trap (nothing may close it),
//    FR/EN toggle, one checkbox per document (no master checkbox), inline
//    scrollable risk disclosure whose checkbox unlocks only after the
//    reader reaches the end, and links opening the full pages in new tabs.
//    On a version bump, each doc the user accepted before shows its "what
//    changed" line (LEGAL_CHANGE_NOTES in src/lib/legal-acceptance.ts).
//
// Versions shown in the checkbox labels come from CURRENT_LEGAL_VERSIONS —
// the same server-resolved constant /api/legal/accept records; the client
// never submits a version. The DRAFT banner must remain until counsel signs
// off (LEGAL_DRAFT_NOTICE).

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/router';
import {
  CURRENT_LEGAL_VERSIONS,
  LEGAL_DOC_IDS,
  LEGAL_DOC_LABELS,
  LEGAL_DOC_ROUTES,
  LEGAL_DRAFT_NOTICE,
  getLegalChangeNote,
  isAcknowledgeOnly,
  isLegalDocId,
  isLegalGateExemptPath,
  isLegalLocale,
  legalDocsUpdatedSinceAcceptance,
  type LegalDocId,
  type LegalDocRender,
  type LegalLocale,
} from '../lib/legal-acceptance';
import { getLocale, setLocale } from '../lib/i18n';
import { trackFunnel } from '../lib/funnel-events';
import { buttonClass } from './njangi';

// ---------------------------------------------------------------------------
// Localised UI strings (the legal documents themselves ship EN+FR only)
// ---------------------------------------------------------------------------

export const LEGAL_MODAL_UI_STRINGS: Record<
  LegalLocale,
  {
    title: string;
    intro: string;
    languageLabel: string;
    read: string;
    riskScrollHint: string;
    riskLoadError: string;
    checkboxLabel: (doc: LegalDocId, version: string) => string;
    summaries: Record<LegalDocId, string>;
    continueLabel: string;
    saving: string;
    submitError: string;
    retry: string;
    versionBumpNote: string;
    changedLabel: string;
  }
> = {
  en: {
    title: 'Before you start',
    intro:
      'Please review and accept the documents below. They explain how Njangi On-Chain works, how your data is handled, and the risks of using crypto assets.',
    languageLabel: 'Language',
    read: 'Read',
    riskScrollHint: 'Scroll to the end of the risk disclosure to enable its checkbox.',
    riskLoadError: 'Could not load the risk disclosure. Check your connection and retry.',
    checkboxLabel: (doc, version) =>
      isAcknowledgeOnly(doc, version)
        ? `I have read the ${LEGAL_DOC_LABELS.en[doc]} (v${version}).`
        : `I have read and accept the ${LEGAL_DOC_LABELS.en[doc]} (v${version}).`,
    summaries: {
      terms:
        'The rules for using the service: non-custodial software, no guarantees on payouts, your responsibilities as a member.',
      privacy:
        'What data we process, how WhatsApp routing data is encrypted, and how to request deletion.',
      risk: 'The key risks of crypto-based savings circles, in plain language.',
    },
    continueLabel: 'Accept and continue',
    saving: 'Recording your acceptance…',
    submitError: 'We could not record your acceptance. Nothing was saved — please retry.',
    retry: 'Retry',
    versionBumpNote: 'An updated version of the document(s) below requires your acceptance.',
    changedLabel: 'What changed:',
  },
  fr: {
    title: 'Avant de commencer',
    intro:
      "Veuillez lire et accepter les documents ci-dessous. Ils expliquent le fonctionnement de Njangi On-Chain, le traitement de vos données et les risques liés aux crypto-actifs.",
    languageLabel: 'Langue',
    read: 'Lire',
    riskScrollHint:
      "Faites défiler l'information sur les risques jusqu'à la fin pour activer sa case.",
    riskLoadError:
      "Impossible de charger l'information sur les risques. Vérifiez votre connexion et réessayez.",
    checkboxLabel: (doc, version) =>
      `J'ai lu${isAcknowledgeOnly(doc, version) ? '' : " et j'accepte"} ${
        doc === 'terms'
          ? 'les '
          : doc === 'privacy'
            ? 'la '
            : "l'"
      }${LEGAL_DOC_LABELS.fr[doc]} (v${version}).`,
    summaries: {
      terms:
        "Les règles d'utilisation du service : logiciel non dépositaire, aucune garantie de versement, vos responsabilités en tant que membre.",
      privacy:
        'Les données que nous traitons, le chiffrement des données de routage WhatsApp et la procédure de suppression.',
      risk: "Les principaux risques des tontines en crypto-actifs, expliqués simplement.",
    },
    continueLabel: 'Accepter et continuer',
    saving: 'Enregistrement de votre acceptation…',
    submitError:
      "Votre acceptation n'a pas pu être enregistrée. Rien n'a été sauvegardé — veuillez réessayer.",
    retry: 'Réessayer',
    versionBumpNote:
      'Une version mise à jour du ou des documents ci-dessous requiert votre acceptation.',
    changedLabel: 'Ce qui a changé :',
  },
};

// Scoped styles for the inline risk disclosure markdown (subset of the CSS
// used by src/pages/legal/[doc].tsx, namespaced to the modal).
const MODAL_DOC_CSS = `
.legal-modal-doc { color: #554B3D; font-size: 0.9375rem; line-height: 1.6; }
.legal-modal-doc h1 { color: #1A150F; font-size: 1.125rem; font-weight: 700; margin: 1rem 0 0.5rem; }
.legal-modal-doc h2 { color: #1A150F; font-size: 1.0625rem; font-weight: 700; margin: 1rem 0 0.4rem; }
.legal-modal-doc h3 { color: #1A150F; font-size: 1rem; font-weight: 600; margin: 0.85rem 0 0.35rem; }
.legal-modal-doc p { margin: 0.5rem 0; }
.legal-modal-doc ul, .legal-modal-doc ol { margin: 0.5rem 0; margin-inline-start: 1.2rem; display: grid; gap: 0.25rem; }
.legal-modal-doc ul { list-style: disc; }
.legal-modal-doc ol { list-style: decimal; }
.legal-modal-doc blockquote { border-inline-start: 3px solid #DFA236; background: #FBF3E0; color: #5C4310; padding: 0.5rem 0.75rem; border-radius: 0.5rem; margin: 0.75rem 0; font-size: 0.9375rem; }
.legal-modal-doc blockquote p { margin: 0.2rem 0; }
.legal-modal-doc code { background: #F3ECDF; border-radius: 0.3rem; padding: 0.05rem 0.3rem; font-size: 0.9em; color: #1A150F; }
.legal-modal-doc strong { color: #1A150F; font-weight: 700; }
.legal-modal-doc table { width: 100%; border-collapse: collapse; margin: 0.75rem 0; font-size: 0.875rem; display: block; overflow-x: auto; }
.legal-modal-doc th, .legal-modal-doc td { border: 1px solid #E4DAC8; padding: 0.4rem 0.5rem; text-align: start; vertical-align: top; }
.legal-modal-doc th { background: #F3ECDF; color: #1A150F; font-weight: 600; }
`;

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

// ---------------------------------------------------------------------------
// Modal
// ---------------------------------------------------------------------------

export interface LegalAcceptanceModalProps {
  /** Docs whose current version is unaccepted — the only docs shown. */
  missing: LegalDocId[];
  /**
   * Docs among `missing` that this user accepted in an earlier version (a
   * version bump, not a first acceptance). Each shows its "what changed"
   * line. When omitted, a partial `missing` list counts as a bump, as before.
   */
  updated?: LegalDocId[];
  /** Called ONLY after /api/legal/accept returns 2xx (never optimistic). */
  onAccepted: () => void;
}

type RiskRenders = Record<LegalLocale, LegalDocRender>;

export function LegalAcceptanceModal({ missing, updated, onAccepted }: LegalAcceptanceModalProps) {
  // Stable, canonically-ordered doc list for rendering + submission.
  const docs = useMemo(
    () => LEGAL_DOC_IDS.filter((doc) => missing.includes(doc)),
    [missing],
  );
  const needsRisk = docs.includes('risk');
  const isVersionBump = updated
    ? docs.some((doc) => updated.includes(doc))
    : docs.length < LEGAL_DOC_IDS.length;

  const [lang, setLang] = useState<LegalLocale>('en');
  const [checked, setChecked] = useState<Record<LegalDocId, boolean>>({
    terms: false,
    privacy: false,
    risk: false,
  });
  const [riskRenders, setRiskRenders] = useState<RiskRenders | null>(null);
  const [riskLoadFailed, setRiskLoadFailed] = useState(false);
  const [riskReadToEnd, setRiskReadToEnd] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitFailed, setSubmitFailed] = useState(false);
  const [riskFetchNonce, setRiskFetchNonce] = useState(0);

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const riskScrollRef = useRef<HTMLDivElement | null>(null);
  const riskSentinelRef = useRef<HTMLDivElement | null>(null);

  // Default language from the app-wide locale (only en/fr are published).
  useEffect(() => {
    const appLocale = getLocale();
    if (isLegalLocale(appLocale)) {
      setLang(appLocale);
    }
  }, []);

  const switchLang = (next: LegalLocale) => {
    setLang(next);
    // Persist the reader's choice app-wide (localStorage 'njangi.locale').
    setLocale(next);
  };

  // Load the risk disclosure for the inline scroll view.
  useEffect(() => {
    if (!needsRisk) return;
    let cancelled = false;
    setRiskLoadFailed(false);
    (async () => {
      try {
        const res = await fetch('/api/legal/doc?doc=risk');
        const data = res.ok ? await res.json() : null;
        if (cancelled) return;
        if (data?.success && data.renders?.en?.html && data.renders?.fr?.html) {
          setRiskRenders(data.renders as RiskRenders);
        } else {
          setRiskLoadFailed(true);
        }
      } catch {
        if (!cancelled) setRiskLoadFailed(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [needsRisk, riskFetchNonce]);

  // Scroll-gate: the risk checkbox stays disabled until the end-of-document
  // sentinel becomes visible inside the scroll container. Once read, it
  // stays unlocked (switching language does not re-lock).
  useEffect(() => {
    if (!needsRisk || !riskRenders || riskReadToEnd) return;
    const sentinel = riskSentinelRef.current;
    const root = riskScrollRef.current;
    if (!sentinel || !root) return;
    if (typeof IntersectionObserver === 'undefined') {
      // Ancient browser fallback: never strand the user behind the gate.
      setRiskReadToEnd(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setRiskReadToEnd(true);
        }
      },
      { root, threshold: 0.5 },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [needsRisk, riskRenders, riskReadToEnd, lang]);

  // Blocking dialog behaviour: focus trap, no Escape dismiss, body scroll lock.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const first = dialog.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
    (first ?? dialog).focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        // Blocking modal: acceptance is the only way forward.
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (event.key !== 'Tab') return;
      const focusables = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
      if (focusables.length === 0) return;
      const firstEl = focusables[0];
      const lastEl = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (event.shiftKey) {
        if (active === firstEl || !dialog.contains(active)) {
          event.preventDefault();
          lastEl.focus();
        }
      } else if (active === lastEl || !dialog.contains(active)) {
        event.preventDefault();
        firstEl.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown, true);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus?.();
    };
  }, []);

  const ui = LEGAL_MODAL_UI_STRINGS[lang];
  const draft = LEGAL_DRAFT_NOTICE[lang];
  const allChecked = docs.every((doc) => checked[doc]);

  const handleContinue = useCallback(async () => {
    setSubmitting(true);
    setSubmitFailed(false);
    try {
      const res = await fetch('/api/legal/accept', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // Versions are intentionally absent: the server resolves them.
        body: JSON.stringify({ docs, locale: lang }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        throw new Error('acceptance not recorded');
      }
      onAccepted();
    } catch {
      // Never proceed optimistically — surface a retry UI instead.
      setSubmitFailed(true);
    } finally {
      setSubmitting(false);
    }
  }, [docs, lang, onAccepted]);

  return (
    <div
      className="sheet-scrim fixed inset-0 z-[100] flex items-end justify-center bg-night/60 sm:items-center sm:p-4"
      role="presentation"
      data-state="open"
    >
      <style dangerouslySetInnerHTML={{ __html: MODAL_DOC_CSS }} />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="legal-acceptance-title"
        tabIndex={-1}
        data-state="open"
        className="sheet-up flex max-h-[94dvh] w-full flex-col overflow-hidden rounded-t-[28px] bg-paper text-soot shadow-2xl focus:outline-none sm:max-h-[90dvh] sm:max-w-xl sm:rounded-[28px]"
      >
        <header className="flex items-start justify-between gap-4 px-6 pb-3 pt-6">
          <h2 id="legal-acceptance-title" className="min-w-0 font-display text-[1.75rem] font-bold leading-tight">
            {ui.title}
          </h2>
          <div
            className="inline-flex shrink-0 rounded-full bg-paper-sunk p-1 text-[15px] font-semibold"
            role="group"
            aria-label={ui.languageLabel}
          >
            {(['en', 'fr'] as const).map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => switchLang(code)}
                aria-pressed={lang === code}
                className={`min-h-[44px] min-w-[48px] rounded-full px-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold ${
                  lang === code ? 'bg-soot text-paper' : 'text-soot-2 hover:text-soot'
                }`}
              >
                {code.toUpperCase()}
              </button>
            ))}
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 pb-6">
          {/* DRAFT banner — must remain until counsel signs off. */}
          <div
            role="status"
            className="mb-4 flex items-start gap-3 rounded-2xl bg-amber-50 px-4 py-3 text-amber-900"
          >
            <span className="mt-0.5 shrink-0 rounded-md bg-amber-900 px-2 py-0.5 text-sm font-bold text-white">
              {draft.badge}
            </span>
            <p className="text-[15px] leading-relaxed">{draft.body}</p>
          </div>

          <p className="text-[17px] leading-relaxed text-soot-2">{ui.intro}</p>
          {isVersionBump ? (
            <p className="mt-2 text-base font-semibold">{ui.versionBumpNote}</p>
          ) : null}

          <div className="mt-2">
            {docs.map((doc) => {
              const version = CURRENT_LEGAL_VERSIONS[doc];
              const isRisk = doc === 'risk';
              const riskCheckboxLocked = isRisk && !riskReadToEnd;
              const changeNote = updated?.includes(doc) ? getLegalChangeNote(doc, lang) : null;
              return (
                <section
                  key={doc}
                  className="border-t border-paper-line py-5 first:border-t-0"
                  aria-label={LEGAL_DOC_LABELS[lang][doc]}
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                    <h3 className="text-[19px] font-semibold leading-tight">
                      {LEGAL_DOC_LABELS[lang][doc]}{' '}
                      <span className="text-base font-normal text-soot-3">v{version}</span>
                    </h3>
                    <a
                      href={`${LEGAL_DOC_ROUTES[doc]}?lang=${lang}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[44px] items-center text-base font-semibold underline decoration-slate-300 underline-offset-4 hover:decoration-soot focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
                    >
                      {ui.read} ↗
                    </a>
                  </div>
                  <p className="text-base leading-relaxed text-soot-2">
                    {ui.summaries[doc]}
                  </p>
                  {changeNote ? (
                    <p className="mt-3 rounded-2xl bg-ndop-50 px-4 py-3 text-[15px] leading-relaxed text-ndop-800">
                      <span className="font-semibold">{ui.changedLabel}</span>{' '}
                      {changeNote}
                    </p>
                  ) : null}

                  {isRisk ? (
                    <div className="mt-3">
                      {riskRenders ? (
                        <div
                          ref={riskScrollRef}
                          className="max-h-56 overflow-y-auto overscroll-contain rounded-2xl bg-white px-4 py-3 ring-1 ring-paper-line focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
                          tabIndex={0}
                          aria-label={LEGAL_DOC_LABELS[lang].risk}
                        >
                          <div
                            lang={lang}
                            className="legal-modal-doc"
                            dangerouslySetInnerHTML={{ __html: riskRenders[lang].html }}
                          />
                          {/* End-of-document sentinel for the scroll gate. */}
                          <div ref={riskSentinelRef} aria-hidden="true" className="h-px" />
                        </div>
                      ) : riskLoadFailed ? (
                        <div className="rounded-2xl bg-camwood-50 px-4 py-3 text-[15px] leading-relaxed text-camwood-800">
                          {ui.riskLoadError}{' '}
                          <button
                            type="button"
                            onClick={() => setRiskFetchNonce((n) => n + 1)}
                            className="inline-flex min-h-[44px] items-center font-semibold underline underline-offset-4"
                          >
                            {ui.retry}
                          </button>
                        </div>
                      ) : (
                        <div className="h-56 animate-pulse rounded-2xl bg-paper-sunk" />
                      )}
                      {riskCheckboxLocked && riskRenders ? (
                        <p className="mt-2 text-[15px] font-medium text-amber-800">{ui.riskScrollHint}</p>
                      ) : null}
                    </div>
                  ) : null}

                  <label
                    className={`mt-3 flex min-h-[48px] items-start gap-3 rounded-2xl bg-paper-sunk px-4 py-3 text-base ${
                      riskCheckboxLocked ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked[doc]}
                      disabled={riskCheckboxLocked || submitting}
                      onChange={(event) =>
                        setChecked((prev) => ({ ...prev, [doc]: event.target.checked }))
                      }
                      className="mt-0.5 h-5 w-5 shrink-0 rounded accent-[#1A150F]"
                    />
                    <span className="font-medium leading-snug">{ui.checkboxLabel(doc, version)}</span>
                  </label>
                </section>
              );
            })}
          </div>
        </div>

        <footer className="border-t border-paper-line px-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-4">
          {submitFailed ? (
            <p role="alert" className="mb-3 text-base font-semibold text-camwood-700">
              {ui.submitError}
            </p>
          ) : null}
          <button
            type="button"
            onClick={handleContinue}
            disabled={!allChecked || submitting}
            aria-busy={submitting || undefined}
            className={buttonClass({ tone: 'gold', full: true })}
          >
            {submitting ? ui.saving : submitFailed ? ui.retry : ui.continueLabel}
          </button>
        </footer>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Gate — mounted once inside AuthProvider
// ---------------------------------------------------------------------------

export interface LegalAcceptanceGateProps {
  /** True once the user is authenticated (login or session restore). */
  active: boolean;
}

export function LegalAcceptanceGate({ active }: LegalAcceptanceGateProps) {
  const router = useRouter();
  const [missing, setMissing] = useState<LegalDocId[]>([]);
  const [updated, setUpdated] = useState<LegalDocId[]>([]);

  useEffect(() => {
    if (!active) {
      setMissing([]);
      setUpdated([]);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/legal/status');
        if (!res.ok) {
          // 401 = no server-verified session (e.g. expired cookie after a
          // localStorage-only restore). Acceptance cannot be bound to an
          // identity, and no server-mediated action will succeed either —
          // don't block the UI; the gate re-runs on the next real login.
          return;
        }
        const data = await res.json();
        if (cancelled || !data?.success || data.allAccepted) return;
        const docs = Array.isArray(data.missing) ? data.missing.filter(isLegalDocId) : [];
        setMissing(docs);
        setUpdated(legalDocsUpdatedSinceAcceptance(docs, data.required));
      } catch {
        // Network hiccup: fail open for this read.
        //
        // This used to claim "server-side gates still hold". They did not —
        // `hasAcceptedAllLegalDocs` had zero callers, so acceptance was
        // recorded and never checked, and this modal was the only thing
        // standing between a user and a circle. A server gate now exists on
        // /api/join-requests/create, but it is one endpoint, not a general
        // backstop: client-signed on-chain actions still bypass it entirely.
        // Enforcing those needs the on-chain attestation gate
        // (njangi_compliance), not a server route.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [active]);

  if (!active || missing.length === 0) {
    return null;
  }
  // NEVER gate recovery/claim (or the legal/auth pages themselves) — a
  // legal hold must not lock funds access. Deep links go straight through.
  if (isLegalGateExemptPath(router.pathname)) {
    return null;
  }

  return (
    <LegalAcceptanceModal
      missing={missing}
      updated={updated}
      onAccepted={() => {
        // Funnel measurement only; the modal itself is unchanged (its UX is
        // fixed by docs/legal-drafts/ACCEPTANCE-GATE-SPEC.md).
        trackFunnel('legal_accepted');
        setMissing([]);
        setUpdated([]);
      }}
    />
  );
}

export default LegalAcceptanceModal;
