// /legal/[doc]/[version] — an earlier or upcoming version of a legal
// document, statically generated from docs/legal-drafts/versions/ (see the
// README there and src/lib/legal-versions.ts). The current version lives at
// /legal/[doc]. Not indexed: search engines should send people to the
// current version.

import type { GetStaticPaths, GetStaticProps } from 'next';
import {
  LEGAL_DOC_LABELS,
  type LegalDocId,
  type LegalDocRender,
  type LegalLocale,
} from '../../../lib/legal-acceptance';
import {
  getLegalVersionStatus,
  legalVersionPath,
  listVersionPages,
  type LegalVersionStatus,
} from '../../../lib/legal-versions';
import { loadLegalDocRender } from '../../../lib/legal-doc-files';
import { LegalDocView } from '../../../components/LegalDocView';
import { Seo } from '../../../components/Seo';

interface LegalVersionPageProps {
  doc: LegalDocId;
  version: string;
  status: Exclude<LegalVersionStatus, 'current'>;
  renders: Record<LegalLocale, LegalDocRender>;
}

export default function LegalVersionPage({ doc, version, status, renders }: LegalVersionPageProps) {
  return (
    <>
      <Seo
        title={`${LEGAL_DOC_LABELS.en[doc]} (version ${version})`}
        description={`${
          status === 'earlier' ? 'An earlier' : 'An upcoming'
        } version (${version}) of the ${LEGAL_DOC_LABELS.en[doc]} for Njangi On-Chain. Available in English and French.`}
        path={legalVersionPath(doc, version) as `/${string}`}
        noindex
      />
      <LegalDocView doc={doc} renders={renders} status={status} />
    </>
  );
}

export const getStaticPaths: GetStaticPaths = async () => ({
  paths: listVersionPages().map(({ doc, version }) => ({ params: { doc, version } })),
  fallback: false,
});

export const getStaticProps: GetStaticProps<LegalVersionPageProps> = async ({ params }) => {
  const doc = params?.doc as LegalDocId;
  const version = params?.version as string;
  const status = getLegalVersionStatus(doc, version);
  if (status !== 'earlier' && status !== 'upcoming') {
    return { notFound: true };
  }
  return {
    props: {
      doc,
      version,
      status,
      renders: {
        en: await loadLegalDocRender(doc, 'en', version, true),
        fr: await loadLegalDocRender(doc, 'fr', version, true),
      },
    },
  };
};
