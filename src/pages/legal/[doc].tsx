// /legal/[doc] — Statically generated legal document pages (terms, privacy,
// risk). Content source of truth: docs/legal-drafts/*.{en,fr}.md, rendered to
// HTML at build time via the dependency-free renderer in
// src/lib/legal-acceptance.ts.
//
// The layout, including the DRAFT banner that must stay until counsel signs
// off, is in src/components/LegalDocView.tsx. Earlier and upcoming versions
// have their own pages: src/pages/legal/[doc]/[version].tsx.

import { useEffect, useMemo } from 'react';
import type { GetStaticPaths, GetStaticProps } from 'next';
import { useRouter } from 'next/router';
import {
  CURRENT_LEGAL_VERSIONS,
  LEGAL_DOC_IDS,
  LEGAL_DOC_LABELS,
  LEGAL_DOC_ROUTES,
  type LegalDocId,
  type LegalDocRender,
  type LegalLocale,
} from '../../lib/legal-acceptance';
import { getLegalVersionStatus, legalVersionPath } from '../../lib/legal-versions';
import { loadLegalDocRender } from '../../lib/legal-doc-files';
import { LegalDocView } from '../../components/LegalDocView';
import { Seo } from '../../components/Seo';
import { breadcrumbs } from '../../lib/structured-data';

interface LegalDocPageProps {
  doc: LegalDocId;
  renders: Record<LegalLocale, LegalDocRender>;
}

export default function LegalDocPage({ doc, renders }: LegalDocPageProps) {
  const router = useRouter();
  const currentVersion = CURRENT_LEGAL_VERSIONS[doc];

  const requestedVersion = useMemo(() => {
    const v = router.query.version;
    return typeof v === 'string' && v.length > 0 ? v : null;
  }, [router.query.version]);

  // ?version= naming an earlier or upcoming version that has its own page
  // moves there (Terms §17: earlier versions stay available in the app).
  // Any other value stays here, with the "not published" note.
  const status = requestedVersion ? getLegalVersionStatus(doc, requestedVersion) : null;
  useEffect(() => {
    if (!requestedVersion || (status !== 'earlier' && status !== 'upcoming')) return;
    const lang = router.query.lang;
    void router.replace({
      pathname: legalVersionPath(doc, requestedVersion),
      query: typeof lang === 'string' ? { lang } : {},
    });
  }, [doc, requestedVersion, status, router]);

  return (
    <>
      <Seo
        title={LEGAL_DOC_LABELS.en[doc]}
        description={`${LEGAL_DOC_LABELS.en[doc]} for Njangi On-Chain (version ${currentVersion}, draft pending counsel review). Available in English and French.`}
        path={LEGAL_DOC_ROUTES[doc] as `/${string}`}
        image={{ url: '/og/legal.png', alt: 'Njangi On-Chain — terms, privacy, and risk disclosure' }}
        jsonLd={[
          breadcrumbs([
            { name: 'Home', path: '/' },
            { name: LEGAL_DOC_LABELS.en[doc] },
          ]),
        ]}
      />
      <LegalDocView
        doc={doc}
        renders={renders}
        status="current"
        requestedVersion={status === 'earlier' || status === 'upcoming' ? null : requestedVersion}
      />
    </>
  );
}

export const getStaticPaths: GetStaticPaths = async () => ({
  paths: LEGAL_DOC_IDS.map((doc) => ({ params: { doc } })),
  fallback: false,
});

export const getStaticProps: GetStaticProps<LegalDocPageProps> = async ({ params }) => {
  const doc = params?.doc as LegalDocId;
  const version = CURRENT_LEGAL_VERSIONS[doc];
  return {
    props: {
      doc,
      renders: {
        en: await loadLegalDocRender(doc, 'en', version, false),
        fr: await loadLegalDocRender(doc, 'fr', version, false),
      },
    },
  };
};
