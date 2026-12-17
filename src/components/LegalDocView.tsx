// LegalDocView — the page body shared by /legal/[doc] (the current version)
// and /legal/[doc]/[version] (an earlier or upcoming version). The markdown
// is rendered at build time; this component only lays it out.
//
// The DRAFT banner must remain visible until qualified counsel signs off on
// the documents (docs/legal-drafts/ACCEPTANCE-GATE-SPEC.md). Removing it is a
// legal decision, not a design one.

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import localFont from 'next/font/local';
import {
  CURRENT_LEGAL_VERSIONS,
  LEGAL_DOC_IDS,
  LEGAL_DOC_LABELS,
  LEGAL_DOC_ROUTES,
  LEGAL_DRAFT_NOTICE,
  formatEffectiveDate,
  isLegalLocale,
  type LegalDocId,
  type LegalDocRender,
  type LegalLocale,
} from '../lib/legal-acceptance';
import {
  EARLIER_LEGAL_VERSIONS,
  UPCOMING_LEGAL_RELEASE,
  formatNoticeDate,
  getUpcomingVersion,
  legalVersionPath,
  type LegalVersionStatus,
} from '../lib/legal-versions';
import { getLocale, setLocale } from '../lib/i18n';
import { LegalFooter } from './LegalFooter';

// Manrope's variable Latin file, bundled (src/fonts, SIL OFL 1.1) so a build never downloads it; see src/lib/fonts.ts.
const bodyFont = localFont({
  src: '../fonts/manrope/manrope-latin-wght-normal.woff2',
  weight: '200 800',
  style: 'normal',
  display: 'swap',
});

// Scoped styles for the rendered markdown. Inlined (instead of styled-jsx or
// a typography plugin) to keep the page self-contained and type-check clean.
const LEGAL_DOC_CSS = `
.legal-doc { color: #374151; font-size: 0.95rem; line-height: 1.7; }
.legal-doc h1 { color: #111827; font-size: 1.65rem; line-height: 1.25; font-weight: 700; margin: 1.75rem 0 0.75rem; letter-spacing: -0.02em; }
.legal-doc h2 { color: #111827; font-size: 1.2rem; font-weight: 700; margin: 2rem 0 0.65rem; letter-spacing: -0.01em; }
.legal-doc h3 { color: #111827; font-size: 1.05rem; font-weight: 600; margin: 1.5rem 0 0.5rem; }
.legal-doc p { margin: 0.7rem 0; }
.legal-doc ul, .legal-doc ol { margin: 0.7rem 0 0.7rem 1.4rem; display: grid; gap: 0.35rem; }
.legal-doc ul { list-style: disc; }
.legal-doc ol { list-style: decimal; }
.legal-doc blockquote { border-left: 3px solid #d97706; background: #fffbeb; color: #92400e; padding: 0.75rem 1rem; border-radius: 0 0.5rem 0.5rem 0; margin: 1rem 0; font-size: 0.9rem; }
.legal-doc blockquote p { margin: 0.25rem 0; }
.legal-doc code { background: #f1ece4; border: 1px solid #e6ddd1; border-radius: 0.3rem; padding: 0.05rem 0.35rem; font-size: 0.85em; color: #1f2937; }
.legal-doc strong { color: #111827; font-weight: 700; }
.legal-doc a { color: #111827; text-decoration: underline; text-underline-offset: 3px; }
.legal-doc table { width: 100%; border-collapse: collapse; margin: 1rem 0; font-size: 0.85rem; display: block; overflow-x: auto; }
.legal-doc th, .legal-doc td { border: 1px solid #e6ddd1; padding: 0.5rem 0.65rem; text-align: left; vertical-align: top; }
.legal-doc th { background: #f1ece4; color: #111827; font-weight: 600; }
`;

interface UiStrings {
  home: string;
  version: string;
  effective: string;
  otherDocs: string;
  languageLabel: string;
  versionNote: (requested: string, current: string) => string;
  earlierNotice: (version: string, current: string) => string;
  upcomingNotice: (version: string, date: string, current: string) => string;
  readCurrent: string;
  upcomingOnCurrent: (version: string, date: string) => string;
  readUpcoming: string;
  earlierVersions: string;
}

export const LEGAL_DOC_UI_STRINGS: Record<LegalLocale, UiStrings> = {
  en: {
    home: 'Home',
    version: 'Version',
    effective: 'Effective date',
    otherDocs: 'Legal documents',
    languageLabel: 'Document language',
    versionNote: (requested, current) =>
      `Version ${requested} is not published. Showing the current version (${current}).`,
    earlierNotice: (version, current) =>
      `This is an earlier version (${version}). It has been replaced by the current version (${current}).`,
    upcomingNotice: (version, date, current) =>
      `This is a new version (${version}). It takes effect on ${date}. Until then, the current version (${current}) applies.`,
    readCurrent: 'Read the current version',
    upcomingOnCurrent: (version, date) => `A new version (${version}) takes effect on ${date}.`,
    readUpcoming: 'Read the new version',
    earlierVersions: 'Earlier versions:',
  },
  fr: {
    home: 'Accueil',
    version: 'Version',
    effective: "Date d'entrée en vigueur",
    otherDocs: 'Documents juridiques',
    languageLabel: 'Langue du document',
    versionNote: (requested, current) =>
      `La version ${requested} n'est pas publiée. Affichage de la version actuelle (${current}).`,
    earlierNotice: (version, current) =>
      `Ceci est une version antérieure (${version}). Elle a été remplacée par la version actuelle (${current}).`,
    upcomingNotice: (version, date, current) =>
      `Ceci est une nouvelle version (${version}). Elle entre en vigueur le ${date}. D'ici là, la version actuelle (${current}) s'applique.`,
    readCurrent: 'Lire la version actuelle',
    upcomingOnCurrent: (version, date) =>
      `Une nouvelle version (${version}) entre en vigueur le ${date}.`,
    readUpcoming: 'Lire la nouvelle version',
    earlierVersions: 'Versions antérieures :',
  },
};

export interface LegalDocViewProps {
  doc: LegalDocId;
  renders: Record<LegalLocale, LegalDocRender>;
  /** Which version this page shows, relative to the current one. */
  status: LegalVersionStatus;
  /** Shown on the current page when ?version= names a version with no page. */
  requestedVersion?: string | null;
}

export function LegalDocView({ doc, renders, status, requestedVersion = null }: LegalDocViewProps) {
  const router = useRouter();
  const [lang, setLang] = useState<LegalLocale>('en');

  // Default language: explicit ?lang= wins, then the app-wide locale stored
  // by src/lib/i18n.ts (only en/fr are published legal languages).
  useEffect(() => {
    if (!router.isReady) return;
    const queryLang = router.query.lang;
    if (isLegalLocale(queryLang)) {
      setLang(queryLang);
      return;
    }
    const appLocale = getLocale();
    if (isLegalLocale(appLocale)) {
      setLang(appLocale);
    }
  }, [router.isReady, router.query.lang]);

  const switchLang = (next: LegalLocale) => {
    setLang(next);
    // Persist the reader's choice app-wide (localStorage 'njangi.locale').
    setLocale(next);
    void router.replace(
      { pathname: router.pathname, query: { ...router.query, lang: next } },
      undefined,
      { shallow: true },
    );
  };

  const render = renders[lang];
  const ui = LEGAL_DOC_UI_STRINGS[lang];
  const draft = LEGAL_DRAFT_NOTICE[lang];
  const currentVersion = CURRENT_LEGAL_VERSIONS[doc];
  const currentHref = `${LEGAL_DOC_ROUTES[doc]}?lang=${lang}`;
  const upcomingVersion = getUpcomingVersion(doc);
  const upcomingDate = UPCOMING_LEGAL_RELEASE
    ? formatNoticeDate(UPCOMING_LEGAL_RELEASE.effectiveDate, lang)
    : '';
  const earlier = EARLIER_LEGAL_VERSIONS[doc];

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: LEGAL_DOC_CSS }} />

      <div className={`${bodyFont.className} min-h-screen bg-[#f6f2ea] text-[#374151]`}>
        <header className="border-b border-[#e6ddd1] bg-[#f1ece4]/80">
          <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
            <nav className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm" aria-label={ui.otherDocs}>
              <Link href="/" className="font-semibold text-[#111827] hover:underline">
                {ui.home}
              </Link>
              {LEGAL_DOC_IDS.map((id) => (
                <Link
                  key={id}
                  href={LEGAL_DOC_ROUTES[id]}
                  aria-current={id === doc && status === 'current' ? 'page' : undefined}
                  className={
                    id === doc
                      ? 'rounded-full border border-[#ddd5ca] bg-white px-3 py-1 font-semibold text-[#111827]'
                      : 'text-[#556070] hover:text-[#111827] hover:underline'
                  }
                >
                  {LEGAL_DOC_LABELS[lang][id]}
                </Link>
              ))}
            </nav>

            <div
              className="inline-flex overflow-hidden rounded-full border border-[#ddd5ca] bg-white text-xs font-semibold"
              role="group"
              aria-label={ui.languageLabel}
            >
              {(['en', 'fr'] as const).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => switchLang(code)}
                  aria-pressed={lang === code}
                  className={
                    lang === code
                      ? 'bg-[#111827] px-3 py-1.5 text-white'
                      : 'px-3 py-1.5 text-[#556070] hover:text-[#111827]'
                  }
                >
                  {code.toUpperCase()}
                </button>
              ))}
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
          {/* DRAFT banner — must remain until counsel signs off. */}
          <div
            role="status"
            className="mb-6 flex items-start gap-3 rounded-xl border border-amber-400 bg-amber-50 p-4 text-amber-900"
          >
            <span className="mt-0.5 shrink-0 rounded-md bg-amber-500 px-2 py-0.5 text-xs font-bold uppercase tracking-wide text-white">
              {draft.badge}
            </span>
            <p className="text-sm leading-relaxed">{draft.body}</p>
          </div>

          {status === 'earlier' ? (
            <p
              data-testid="legal-version-notice"
              className="mb-4 rounded-lg border border-[#ddd5ca] bg-white px-4 py-3 text-sm text-[#374151]"
            >
              {ui.earlierNotice(render.version, currentVersion)}{' '}
              <Link href={currentHref} className="font-semibold text-[#111827] underline underline-offset-4">
                {ui.readCurrent}
              </Link>
            </p>
          ) : null}

          {status === 'upcoming' ? (
            <p
              data-testid="legal-version-notice"
              className="mb-4 rounded-lg border border-[#ddd5ca] bg-white px-4 py-3 text-sm text-[#374151]"
            >
              {ui.upcomingNotice(render.version, upcomingDate, currentVersion)}{' '}
              <Link href={currentHref} className="font-semibold text-[#111827] underline underline-offset-4">
                {ui.readCurrent}
              </Link>
            </p>
          ) : null}

          {status === 'current' && upcomingVersion ? (
            <p
              data-testid="legal-upcoming-notice"
              className="mb-4 rounded-lg border border-[#ddd5ca] bg-white px-4 py-3 text-sm text-[#374151]"
            >
              {ui.upcomingOnCurrent(upcomingVersion, upcomingDate)}{' '}
              <Link
                href={`${legalVersionPath(doc, upcomingVersion)}?lang=${lang}`}
                className="font-semibold text-[#111827] underline underline-offset-4"
              >
                {ui.readUpcoming}
              </Link>
            </p>
          ) : null}

          {status === 'current' && requestedVersion && requestedVersion !== render.version ? (
            <p className="mb-4 rounded-lg border border-[#ddd5ca] bg-white px-4 py-2 text-sm text-[#556070]">
              {ui.versionNote(requestedVersion, render.version)}
            </p>
          ) : null}

          <div className="rounded-2xl border border-[#e6ddd1] bg-[#fbfaf7] p-6 sm:p-8">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#65748b]">
              {render.title}
            </p>
            <p className="mt-2 text-sm text-[#6b7280]">
              {ui.version} {render.version} · {ui.effective}:{' '}
              {formatEffectiveDate(render.effectiveDate, lang)}
            </p>

            <article
              lang={lang}
              className="legal-doc mt-4"
              dangerouslySetInnerHTML={{ __html: render.html }}
            />
          </div>

          {earlier.length > 0 ? (
            <p data-testid="legal-earlier-versions" className="mt-6 text-sm text-[#556070]">
              {ui.earlierVersions}{' '}
              {earlier.map((version, index) => (
                <span key={version}>
                  {index > 0 ? ' · ' : null}
                  {version === render.version && status === 'earlier' ? (
                    <span aria-current="page" className="font-semibold text-[#111827]">
                      {version}
                    </span>
                  ) : (
                    <Link
                      href={`${legalVersionPath(doc, version)}?lang=${lang}`}
                      className="underline underline-offset-4 hover:text-[#111827]"
                    >
                      {version}
                    </Link>
                  )}
                </span>
              ))}
            </p>
          ) : null}

          <div className="mt-8 border-t border-[#ddd5c9] pt-4">
            <LegalFooter />
          </div>
        </main>
      </div>
    </>
  );
}

export default LegalDocView;
