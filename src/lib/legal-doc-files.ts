// legal-doc-files.ts — reads a legal document's markdown at build time.
// Call it only from getStaticProps: the node imports are dynamic so the
// client bundle never sees fs.

import {
  LEGAL_DOC_SOURCE_BASENAMES,
  parseLegalMarkdown,
  type LegalDocId,
  type LegalDocRender,
  type LegalLocale,
} from './legal-acceptance';
import { legalVersionSourcePath } from './legal-versions';

/**
 * Loads one language of a document. `version` null = the current file in
 * docs/legal-drafts/; otherwise the archived or upcoming file in
 * docs/legal-drafts/versions/. Throws (failing the build) when the file's
 * frontmatter version is not the one expected.
 */
export async function loadLegalDocRender(
  doc: LegalDocId,
  locale: LegalLocale,
  expectedVersion: string,
  fromVersionsDir: boolean,
): Promise<LegalDocRender> {
  const { readFile } = await import('node:fs/promises');
  const path = await import('node:path');
  const basename = LEGAL_DOC_SOURCE_BASENAMES[doc];
  const relative = fromVersionsDir
    ? legalVersionSourcePath(basename, expectedVersion, locale)
    : `docs/legal-drafts/${basename}.${locale}.md`;
  const raw = await readFile(path.join(process.cwd(), relative), 'utf8');
  const render = parseLegalMarkdown(raw);
  if (render.version !== expectedVersion) {
    throw new Error(
      `[legal] ${relative} frontmatter version ${render.version} does not match the expected ` +
        `${expectedVersion}. Update src/lib/legal-acceptance.ts or src/lib/legal-versions.ts.`,
    );
  }
  return render;
}
