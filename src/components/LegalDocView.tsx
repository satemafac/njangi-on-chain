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

// Scoped styles for the rendered markdown. Inlined (instead of styled-jsx or
// a typography plugin) to keep the page self-contained and type-check clean.
const LEGAL_DOC_CSS = `
.legal-doc { color: rgba(248, 241, 228, 0.86); font-size: 1.0625rem; line-height: 1.75; max-width: 68ch; overflow-wrap: anywhere; }
.legal-doc h1 { font-family: var(--font-display), system-ui, sans-serif; color: #F8F1E4; font-size: clamp(1.875rem, 1.5rem + 1.9vw, 2.75rem); line-height: 1.1; font-weight: 700; margin: 1.25rem 0 1rem; letter-spacing: -0.02em; }
.legal-doc h2 { color: #F8F1E4; font-size: 1.3125rem; line-height: 1.3; font-weight: 600; margin: 2.5rem 0 0.75rem; letter-spacing: -0.01em; }
.legal-doc h3 { color: #F8F1E4; font-size: 1.125rem; font-weight: 600; margin: 1.75rem 0 0.5rem; }
.legal-doc p { margin: 0.85rem 0; }
.legal-doc ul, .legal-doc ol { margin: 0.85rem 0; margin-inline-start: 1.4rem; display: grid; gap: 0.45rem; }
.legal-doc ul { list-style: disc; }
.legal-doc ol { list-style: decimal; }
.legal-doc blockquote { border-inline-start: 3px solid #E8B04B; background: #1A1612; color: #F8F1E4; padding: 0.85rem 1.1rem; border-radius: 0 1rem 1rem 0; margin: 1.25rem 0; }
.legal-doc blockquote p { margin: 0.25rem 0; }
.legal-doc code { background: #241F19; border-radius: 0.35rem; padding: 0.05rem 0.4rem; font-size: 0.9em; color: #F8F1E4; }
.legal-doc strong { color: #F8F1E4; font-weight: 700; }
.legal-doc a { color: #E8B04B; text-decoration: underline; text-underline-offset: 3px; }
.legal-doc a:hover { color: #f0bd5e; }
.legal-doc a:focus-visible { outline: 2px solid #E8B04B; outline-offset: 2px; border-radius: 2px; }
.legal-doc table { width: 100%; border-collapse: collapse; margin: 1.25rem 0; font-size: 0.9375rem; display: block; overflow-x: auto; }
.legal-doc th, .legal-doc td { border: 1px solid #373027; padding: 0.6rem 0.75rem; text-align: start; vertical-align: top; }
.legal-doc th { background: #1A1612; color: #F8F1E4; font-weight: 600; }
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

      <div className={`min-h-screen bg-night text-[17px] text-mist-2`}>
        <header className="border-b border-night-line">
          <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 px-5 py-3 sm:px-8">
            <nav className="flex flex-wrap items-center gap-x-4 gap-y-1 text-base" aria-label={ui.otherDocs}>
              <Link href="/" className="inline-flex min-h-[44px] items-center font-semibold text-mist hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold">
                {ui.home}
              </Link>
              {LEGAL_DOC_IDS.map((id) => (
                <Link
                  key={id}
                  href={LEGAL_DOC_ROUTES[id]}
                  aria-current={id === doc && status === 'current' ? 'page' : undefined}
                  className={
                    id === doc
                      ? 'inline-flex min-h-[44px] items-center rounded-full bg-white/10 px-4 font-semibold text-mist'
                      : 'inline-flex min-h-[44px] items-center text-mist-2 hover:text-mist hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold'
                  }
                >
                  {LEGAL_DOC_LABELS[lang][id]}
                </Link>
              ))}
            </nav>

            <div
              className="inline-flex overflow-hidden rounded-full border border-white/25 text-[15px] font-semibold"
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
                      ? 'min-h-[44px] min-w-[48px] bg-mist px-3 text-night focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gold'
                      : 'min-h-[44px] min-w-[48px] px-3 text-mist-2 hover:text-mist focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gold'
                  }
                >
                  {code.toUpperCase()}
                </button>
              ))}
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-3xl px-5 py-10 sm:px-8 sm:py-14">
          {/* DRAFT banner — must remain until counsel signs off. */}
          <div
            role="status"
            className="mb-8 flex flex-wrap items-start gap-3 rounded-2xl bg-amber-50 p-4 text-amber-900"
          >
            <span className="shrink-0 rounded-full bg-amber-900 px-3 py-1 text-base font-bold text-amber-50">
              {draft.badge}
            </span>
            <p className="text-base leading-relaxed">{draft.body}</p>
          </div>

          {status === 'earlier' ? (
            <p
              data-testid="legal-version-notice"
              className="mb-4 rounded-2xl bg-night-tile px-4 py-3.5 text-base leading-relaxed text-mist"
            >
              {ui.earlierNotice(render.version, currentVersion)}{' '}
              <Link href={currentHref} className="font-semibold text-gold underline underline-offset-4 hover:text-[#f0bd5e]">
                {ui.readCurrent}
              </Link>
            </p>
          ) : null}

          {status === 'upcoming' ? (
            <p
              data-testid="legal-version-notice"
              className="mb-4 rounded-2xl bg-night-tile px-4 py-3.5 text-base leading-relaxed text-mist"
            >
              {ui.upcomingNotice(render.version, upcomingDate, currentVersion)}{' '}
              <Link href={currentHref} className="font-semibold text-gold underline underline-offset-4 hover:text-[#f0bd5e]">
                {ui.readCurrent}
              </Link>
            </p>
          ) : null}

          {status === 'current' && upcomingVersion ? (
            <p
              data-testid="legal-upcoming-notice"
              className="mb-4 rounded-2xl bg-night-tile px-4 py-3.5 text-base leading-relaxed text-mist"
            >
              {ui.upcomingOnCurrent(upcomingVersion, upcomingDate)}{' '}
              <Link
                href={`${legalVersionPath(doc, upcomingVersion)}?lang=${lang}`}
                className="font-semibold text-gold underline underline-offset-4 hover:text-[#f0bd5e]"
              >
                {ui.readUpcoming}
              </Link>
            </p>
          ) : null}

          {status === 'current' && requestedVersion && requestedVersion !== render.version ? (
            <p className="mb-4 rounded-2xl bg-night-tile px-4 py-3.5 text-base leading-relaxed text-mist">
              {ui.versionNote(requestedVersion, render.version)}
            </p>
          ) : null}

          <div className="border-t border-night-line pt-8">
            <p className="text-base font-semibold text-mist">
              {render.title}
            </p>
            <p className="mt-2 text-base text-mist-2">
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
            <p data-testid="legal-earlier-versions" className="mt-6 text-base text-mist-2">
              {ui.earlierVersions}{' '}
              {earlier.map((version, index) => (
                <span key={version}>
                  {index > 0 ? ' · ' : null}
                  {version === render.version && status === 'earlier' ? (
                    <span aria-current="page" className="font-semibold text-mist">
                      {version}
                    </span>
                  ) : (
                    <Link
                      href={`${legalVersionPath(doc, version)}?lang=${lang}`}
                      className="text-gold underline underline-offset-4 hover:text-[#f0bd5e]"
                    >
                      {version}
                    </Link>
                  )}
                </span>
              ))}
            </p>
          ) : null}

          <div className="mt-12 border-t border-night-line pt-6">
            <LegalFooter tone="dark" />
          </div>
        </main>
      </div>
    </>
  );
}

export default LegalDocView;
