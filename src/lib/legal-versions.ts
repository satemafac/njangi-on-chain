// legal-versions.ts — every version of a legal document that is not the
// current one, and the advance notice of an upcoming release.
//
// Client-safe (no node imports): the /legal pages read the files at build
// time, and the notice banner and footer import these constants.
//
// The files live in docs/legal-drafts/versions/<basename>.<version>.<lang>.md
// (see the README there) and are served at /legal/<doc>/<version>. Terms §17
// and the Privacy Policy promise that earlier versions stay available in the
// app; the 30-day advance notice links to the upcoming text before it is in
// force.

import { CURRENT_LEGAL_VERSIONS, LEGAL_DOC_IDS, type LegalDocId } from './legal-acceptance';

/**
 * Earlier versions, oldest first. At each release, copy the outgoing current
 * files into docs/legal-drafts/versions/ and add their version here.
 */
export const EARLIER_LEGAL_VERSIONS: Record<LegalDocId, readonly string[]> = {
  terms: [],
  privacy: ['1.0.0', '1.1.0'],
  risk: [],
};

export interface UpcomingLegalRelease {
  /** ISO date (YYYY-MM-DD) the new versions take effect, at least 30 days after the notice goes up. */
  effectiveDate: string;
  /** The new version of each document that changes; its files must be in docs/legal-drafts/versions/. */
  versions: Partial<Record<LegalDocId, string>>;
}

/**
 * The advance notice. null = no release announced, so the banner and the
 * "upcoming" links stay hidden. Set it when the notice period starts, with
 * the final texts in docs/legal-drafts/versions/. On the effective date, the
 * release itself bumps CURRENT_LEGAL_VERSIONS and sets this back to null.
 */
export const UPCOMING_LEGAL_RELEASE: UpcomingLegalRelease | null = null;

const VERSION_PATTERN = /^\d+\.\d+\.\d+$/;

export function isLegalVersionString(value: unknown): value is string {
  return typeof value === 'string' && VERSION_PATTERN.test(value);
}

/** Compares x.y.z versions numerically: negative if a < b, 0 if equal, positive if a > b. */
export function compareLegalVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i += 1) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/** The upcoming version of a document, if a release is announced and changes it. */
export function getUpcomingVersion(
  doc: LegalDocId,
  release: UpcomingLegalRelease | null = UPCOMING_LEGAL_RELEASE,
): string | null {
  return release?.versions[doc] ?? null;
}

export type LegalVersionStatus = 'current' | 'earlier' | 'upcoming';

/** Where a version stands, or null if it is not served. */
export function getLegalVersionStatus(
  doc: LegalDocId,
  version: string,
  release: UpcomingLegalRelease | null = UPCOMING_LEGAL_RELEASE,
): LegalVersionStatus | null {
  if (version === CURRENT_LEGAL_VERSIONS[doc]) return 'current';
  if (EARLIER_LEGAL_VERSIONS[doc].includes(version)) return 'earlier';
  if (getUpcomingVersion(doc, release) === version) return 'upcoming';
  return null;
}

/** Every non-current version that has its own page, for getStaticPaths. */
export function listVersionPages(
  release: UpcomingLegalRelease | null = UPCOMING_LEGAL_RELEASE,
): Array<{ doc: LegalDocId; version: string }> {
  const pages: Array<{ doc: LegalDocId; version: string }> = [];
  for (const doc of LEGAL_DOC_IDS) {
    for (const version of EARLIER_LEGAL_VERSIONS[doc]) pages.push({ doc, version });
    const upcoming = getUpcomingVersion(doc, release);
    if (upcoming) pages.push({ doc, version: upcoming });
  }
  return pages;
}

/** The route of one version's page. The current version lives at /legal/<doc>. */
export function legalVersionPath(doc: LegalDocId, version: string): string {
  return version === CURRENT_LEGAL_VERSIONS[doc] ? `/legal/${doc}` : `/legal/${doc}/${version}`;
}

/** Path of a version's markdown, relative to the repository root. */
export function legalVersionSourcePath(basename: string, version: string, locale: string): string {
  return `docs/legal-drafts/versions/${basename}.${version}.${locale}.md`;
}

/**
 * True while the advance notice should show: a release is announced and
 * its effective date has not arrived yet (compared as UTC calendar dates).
 */
export function isUpcomingReleaseNoticeActive(
  now: Date = new Date(),
  release: UpcomingLegalRelease | null = UPCOMING_LEGAL_RELEASE,
): boolean {
  if (!release) return false;
  const today = now.toISOString().slice(0, 10);
  return today < release.effectiveDate;
}

/** Formats an ISO date for the notice, e.g. "15 March 2027" / "15 mars 2027". */
export function formatNoticeDate(isoDate: string, locale: 'en' | 'fr'): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return isoDate;
  return new Intl.DateTimeFormat(locale === 'fr' ? 'fr-FR' : 'en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}
