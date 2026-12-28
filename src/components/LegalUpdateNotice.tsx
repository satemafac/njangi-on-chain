// LegalUpdateNotice — the in-app advance notice of new legal document
// versions (Terms §17: at least 30 days before a material change takes
// effect; privacy policy 1.3.0 "Changes to This Policy").
//
// Shown to signed-in members while UPCOMING_LEGAL_RELEASE is set and its
// effective date has not arrived (src/lib/legal-versions.ts). With no release
// announced it renders nothing. On the effective date the acceptance modal
// takes over. A member can dismiss it; the dismissal is remembered per
// release, in this browser only.

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { LEGAL_DOC_IDS, LEGAL_DOC_LABELS, type LegalLocale } from '../lib/legal-acceptance';
import {
  UPCOMING_LEGAL_RELEASE,
  formatNoticeDate,
  isUpcomingReleaseNoticeActive,
  legalVersionPath,
  type UpcomingLegalRelease,
} from '../lib/legal-versions';
import { getLocale } from '../lib/i18n';

const DISMISS_KEY_PREFIX = 'njangi.legalNotice.dismissed.';

export const LEGAL_UPDATE_NOTICE_COPY: Record<
  LegalLocale,
  { headline: (date: string) => string; readLead: string; dismiss: string }
> = {
  en: {
    headline: (date) => `Our legal documents change on ${date}.`,
    readLead: 'Read the new versions:',
    dismiss: 'Dismiss',
  },
  fr: {
    headline: (date) => `Nos documents juridiques changent le ${date}.`,
    readLead: 'Lire les nouvelles versions :',
    dismiss: 'Fermer',
  },
};

export interface LegalUpdateNoticeProps {
  /** For tests; defaults to the announced release. */
  release?: UpcomingLegalRelease | null;
  /** For tests; defaults to the current time. */
  now?: Date;
}

export function LegalUpdateNotice({
  release = UPCOMING_LEGAL_RELEASE,
  now,
}: LegalUpdateNoticeProps) {
  // Decided after mount: the server cannot see the dismissal, and rendering
  // nothing first keeps the server and client markup identical.
  const [visible, setVisible] = useState(false);
  const [lang, setLang] = useState<LegalLocale>('en');

  useEffect(() => {
    if (!release || !isUpcomingReleaseNoticeActive(now ?? new Date(), release)) return;
    let dismissed = false;
    try {
      dismissed = window.localStorage.getItem(DISMISS_KEY_PREFIX + release.effectiveDate) === '1';
    } catch {
      // Storage blocked: show the notice; dismissing then lasts this page only.
    }
    const appLocale = getLocale();
    setLang(appLocale === 'fr' ? 'fr' : 'en');
    setVisible(!dismissed);
  }, [release, now]);

  if (!visible || !release) return null;

  const dismiss = () => {
    setVisible(false);
    try {
      window.localStorage.setItem(DISMISS_KEY_PREFIX + release.effectiveDate, '1');
    } catch {
      // Storage blocked: hidden for this page only.
    }
  };

  return <LegalUpdateNoticeBanner release={release} lang={lang} onDismiss={dismiss} />;
}

/** The banner itself, with no state: what LegalUpdateNotice shows once it decides to. */
export function LegalUpdateNoticeBanner({
  release,
  lang,
  onDismiss,
}: {
  release: UpcomingLegalRelease;
  lang: LegalLocale;
  onDismiss: () => void;
}) {
  const copy = LEGAL_UPDATE_NOTICE_COPY[lang];
  const headline = copy.headline(formatNoticeDate(release.effectiveDate, lang));
  const docs = LEGAL_DOC_IDS.filter((doc) => release.versions[doc]);

  return (
    <div
      role="region"
      aria-label={headline}
      data-testid="legal-update-notice"
      className="border-b border-paper-line bg-paper-sunk text-soot"
    >
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 text-[15px] leading-snug sm:px-8">
        <p className="min-w-0 flex-1 basis-64 py-1">
          <span className="font-semibold">{headline}</span> {copy.readLead}{' '}
          {docs.map((doc, index) => (
            <span key={doc}>
              {index > 0 ? ' · ' : null}
              <Link
                href={`${legalVersionPath(doc, release.versions[doc] as string)}?lang=${lang}`}
                className="font-semibold underline decoration-slate-400 underline-offset-4 hover:decoration-soot"
              >
                {LEGAL_DOC_LABELS[lang][doc]}
              </Link>
            </span>
          ))}
        </p>
        <button
          type="button"
          onClick={onDismiss}
          className="-me-2 inline-flex min-h-[44px] shrink-0 items-center rounded-full px-3 text-[15px] font-semibold text-soot-2 hover:bg-white/70 hover:text-soot focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
        >
          {copy.dismiss}
        </button>
      </div>
    </div>
  );
}

export default LegalUpdateNotice;
