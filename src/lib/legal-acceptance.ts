// legal-acceptance.ts — Shared constants + markdown rendering for the legal
// surface (June 2026 GTM readiness; see docs/legal-drafts/ACCEPTANCE-GATE-SPEC.md).
//
// Source of truth for the documents is docs/legal-drafts/*.{en,fr}.md. This
// module is deliberately **client-safe** (no node imports): the pages under
// src/pages/legal/ read the markdown with `fs` inside getStaticProps and feed
// it through `parseLegalMarkdown` at build time, while client components
// (footer, acceptance modal) import only the constants below.
//
// Versioning: a new document version is released by
//   1. copying the outgoing version's files into docs/legal-drafts/versions/
//      and listing it in EARLIER_LEGAL_VERSIONS (src/lib/legal-versions.ts),
//      so it stays available in the app (see the README there);
//   2. bumping the version here, updating the markdown frontmatter and adding
//      a LEGAL_CHANGE_NOTES entry.
// Before a material change, announce it with UPCOMING_LEGAL_RELEASE (same
// file) for the notice period. The server always resolves versions from
// CURRENT_LEGAL_VERSIONS — never from client input.

export const LEGAL_DOC_IDS = ['terms', 'privacy', 'risk'] as const;
export type LegalDocId = (typeof LEGAL_DOC_IDS)[number];

export type LegalLocale = 'en' | 'fr';
export const LEGAL_LOCALES: LegalLocale[] = ['en', 'fr'];

export function isLegalDocId(value: unknown): value is LegalDocId {
  return typeof value === 'string' && (LEGAL_DOC_IDS as readonly string[]).includes(value);
}

export function isLegalLocale(value: unknown): value is LegalLocale {
  return value === 'en' || value === 'fr';
}

/**
 * Current published version per document. The acceptance gate compares a
 * user's latest accepted version against this map; the legal pages render
 * the matching markdown file.
 */
export const CURRENT_LEGAL_VERSIONS: Record<LegalDocId, string> = {
  // 1.1.0 (2026-10-01 text, bumped 2026-11-20): Enoki (Mysten Labs)
  // supplies the zkLogin salt, the recovery-code claims were dropped and
  // Enoki joined the third-party list. Founder-approved change note below.
  terms: '1.1.0',
  // 1.1.0 (2026-07-05): named Vercel + Neon explicitly in the processor
  // table (GDPR transparency — roadmap A2/A4).
  // 1.2.0 (2026-10-01): named Enoki (Mysten Labs) as the zkLogin salt and
  // proof processor, dropped the retired salt-server and recovery-code
  // claims, and stopped describing deletion as locking the wallet. Terms
  // and risk changed in the same release; their 1.1.0 bump (with change
  // notes) followed on 2026-11-20.
  privacy: '1.2.0',
  // 1.1.0 (2026-10-01 text, bumped 2026-11-20): spells out the risk of
  // losing your login (no recovery codes, sign-in relies on Enoki).
  // Founder-approved change note below.
  risk: '1.1.0',
};

/**
 * The "what changed" line the acceptance modal shows when a version bump
 * re-prompts someone who accepted an earlier version (ACCEPTANCE-GATE-SPEC.md,
 * "When the gate triggers"). Each note names the version it describes and is
 * shown only while that version is current, so a later bump can never inherit
 * a stale note. Add one with every bump: legal-change-notes.test.ts fails for
 * any doc past 1.0.0 without a note for its current version.
 */
export const LEGAL_CHANGE_NOTES: Partial<
  Record<LegalDocId, { version: string } & Record<LegalLocale, string>>
> = {
  privacy: {
    version: '1.2.0',
    en: 'Enoki (Mysten Labs), which helps sign you in, is now listed among the services that process your data. Recovery codes, which the app does not offer, are no longer mentioned. Deleting your data does not affect your wallet.',
    fr: "Enoki (Mysten Labs), qui intervient dans votre connexion, figure désormais parmi les services qui traitent vos données. Les codes de récupération, que l'application ne propose pas, ne sont plus mentionnés. La suppression de vos données n'affecte pas votre portefeuille.",
  },
  terms: {
    version: '1.1.0',
    en: "Your wallet address now also depends on a private value (a 'salt') that Enoki, run by Mysten Labs, supplies each time you sign in, and Enoki is listed among the third-party services. Recovery codes, which the app does not offer, are no longer mentioned: without your social account there is no way to restore access to your wallet. If Enoki stopped supplying your salt, you could lose access to your wallet.",
    fr: "L'adresse de votre portefeuille dépend désormais aussi d'une valeur privée (un « sel ») qu'Enoki, exploité par Mysten Labs, fournit à chaque connexion, et Enoki figure parmi les services tiers. Les codes de récupération, que l'application ne propose pas, ne sont plus mentionnés : sans votre compte social, il n'existe aucun moyen de rétablir l'accès à votre portefeuille. Si Enoki cessait de fournir votre sel, vous pourriez perdre l'accès à votre portefeuille.",
  },
  risk: {
    version: '1.1.0',
    en: "The risk of losing your login is spelled out: Njangi On-Chain has no recovery codes and cannot restore your access. Signing in also relies on Enoki, run by Mysten Labs; if it stopped working for Njangi On-Chain, you could lose access to your wallet. Keep your social account's recovery options up to date.",
    fr: "Le risque de perdre votre connexion est désormais précisé : Njangi On-Chain n'a pas de codes de récupération et ne peut pas rétablir votre accès. La connexion repose aussi sur Enoki, exploité par Mysten Labs ; s'il cessait de fonctionner pour Njangi On-Chain, vous pourriez perdre l'accès à votre portefeuille. Tenez à jour les options de récupération de votre compte social.",
  },
};

/**
 * From these versions on, a document is acknowledged rather than accepted:
 * its checkbox says "I have read", not "I have read and accept". The Privacy
 * Policy is a notice, not part of the contract (Terms 1.1.0 §18; founder
 * decision 2026-12-16). Keyed by version, so it changes nothing until the
 * privacy policy is bumped to 1.3.0. The record /api/legal/accept writes is
 * the same either way: the version, the time and the language.
 */
export const LEGAL_ACKNOWLEDGE_ONLY_FROM: Partial<Record<LegalDocId, string>> = {
  privacy: '1.3.0',
};

function versionAtLeast(version: string, floor: string): boolean {
  const a = version.split('.').map(Number);
  const b = floor.split('.').map(Number);
  for (let i = 0; i < 3; i += 1) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (Number.isNaN(diff)) return false;
    if (diff !== 0) return diff > 0;
  }
  return true;
}

/** True when the member confirms they have read this version rather than accepting it. */
export function isAcknowledgeOnly(
  doc: LegalDocId,
  version: string = CURRENT_LEGAL_VERSIONS[doc],
): boolean {
  const floor = LEGAL_ACKNOWLEDGE_ONLY_FROM[doc];
  return floor !== undefined && versionAtLeast(version, floor);
}

/** The doc's "what changed" line for its current version, or null if none. */
export function getLegalChangeNote(
  doc: LegalDocId,
  locale: LegalLocale,
  versions: Record<LegalDocId, string> = CURRENT_LEGAL_VERSIONS,
): string | null {
  const note = LEGAL_CHANGE_NOTES[doc];
  return note && note.version === versions[doc] ? note[locale] : null;
}

/**
 * Of the docs the user must accept (`missing`), the ones they accepted in an
 * earlier version: a version bump rather than a first acceptance. `required`
 * is the list /api/legal/status returns ({ doc, acceptedVersion }), read
 * defensively because it arrives over the network.
 */
export function legalDocsUpdatedSinceAcceptance(
  missing: readonly LegalDocId[],
  required: unknown,
): LegalDocId[] {
  if (!Array.isArray(required)) return [];
  return missing.filter((doc) =>
    required.some(
      (entry) =>
        entry?.doc === doc &&
        typeof entry.acceptedVersion === 'string' &&
        entry.acceptedVersion.length > 0,
    ),
  );
}

/** Markdown basenames inside docs/legal-drafts (suffix `.{en,fr}.md`). */
export const LEGAL_DOC_SOURCE_BASENAMES: Record<LegalDocId, string> = {
  terms: 'terms-of-service',
  privacy: 'privacy-policy',
  risk: 'risk-disclosure',
};

export const LEGAL_DOC_ROUTES: Record<LegalDocId, string> = {
  terms: '/legal/terms',
  privacy: '/legal/privacy',
  risk: '/legal/risk',
};

export const LEGAL_DOC_LABELS: Record<LegalLocale, Record<LegalDocId, string>> = {
  en: {
    terms: 'Terms of Service',
    privacy: 'Privacy Policy',
    risk: 'Risk Disclosure',
  },
  fr: {
    terms: "Conditions Générales d'Utilisation",
    privacy: 'Politique de Confidentialité',
    risk: 'Information sur les Risques',
  },
};

/**
 * The rendered pages must keep a prominent DRAFT banner until counsel signs
 * off on the documents. Do not remove this notice as part of a UI cleanup —
 * removal is a legal decision, not a design one.
 */
export const LEGAL_DRAFT_NOTICE: Record<LegalLocale, { badge: string; body: string }> = {
  en: {
    badge: 'DRAFT',
    body: 'This document is a draft pending review by qualified counsel. It is published for transparency and is not yet in force.',
  },
  fr: {
    badge: 'PROJET',
    body: "Ce document est un projet en attente de revue par un conseil juridique qualifié. Il est publié à titre de transparence et n'est pas encore en vigueur.",
  },
};

/**
 * Routes the acceptance gate must NEVER block (mirror of the "fund access is
 * never paywalled/held" rule in docs/legal-drafts/ACCEPTANCE-GATE-SPEC.md):
 *
 *  - `/auth`   — the login/callback flow itself (the gate runs after it);
 *  - `/legal`  — users must be able to read the documents they are accepting;
 *  - `/circle` — claim_payout, recovery proposals/votes/execution, refund,
 *    and withdraw all live on the circle detail page (`/circle/[id]`) and
 *    its non-entry subroutes. A read-only legal hold must never lock a user
 *    out of their money, so these stay exempt even with outstanding
 *    acceptances.
 *
 * EXCEPTION (2026-07 GTM hardening): the two ENTRY actions that create a new
 * financial commitment — joining a circle and contributing — are NOT exempt.
 * A user must have accepted the current Terms/Privacy/Risk before they can
 * join or pay in. This closes the gap where a deep link to
 * `/circle/[id]/contribute` let someone commit funds without ever accepting
 * the disclosures. Claiming, recovering, and withdrawing what they are owed
 * remain always-open (the detail page is exempt), so nothing about accessing
 * existing funds is gated — only entering a NEW commitment is.
 *
 * Matched against `router.pathname` (route-pattern form like
 * `/circle/[id]/contribute`) and also robust to concrete `asPath` ids.
 */
export const LEGAL_GATE_EXEMPT_PATH_PREFIXES = ['/auth', '/legal', '/circle'] as const;

// Entry subroutes under /circle that DO require acceptance. Matched on the
// last path segment so both `/circle/[id]/contribute` and
// `/circle/0xabc/join` are caught.
const LEGAL_GATE_CIRCLE_ENTRY_SUBROUTES = /^\/circle\/[^/]+\/(contribute|join)(\/|$)/;

export function isLegalGateExemptPath(pathname: string): boolean {
  // Entry actions are gated even though they live under /circle.
  if (LEGAL_GATE_CIRCLE_ENTRY_SUBROUTES.test(pathname)) {
    return false;
  }
  return LEGAL_GATE_EXEMPT_PATH_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

/** Renders the frontmatter effective_date, mapping unresolved placeholders. */
export function formatEffectiveDate(value: string | undefined, locale: LegalLocale): string {
  if (!value || /\{\{.*\}\}/.test(value)) {
    return locale === 'fr' ? 'à déterminer (projet)' : 'to be announced (draft)';
  }
  return value;
}

export interface LegalDocRender {
  title: string;
  version: string;
  effectiveDate: string;
  language: string;
  html: string;
}

// ---------------------------------------------------------------------------
// Tiny markdown renderer
//
// The legal drafts use a small, known subset of markdown: frontmatter,
// headings, blockquotes, bold, inline code, unordered/ordered lists, tables,
// and paragraphs. A ~100-line renderer keeps us off a heavy markdown
// dependency (none exists in package.json) and produces deterministic,
// fully-escaped HTML at build time.
// ---------------------------------------------------------------------------

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Links: `[text](https://…)` and `[text](mailto:…)` only. The text and URL
// are already escaped by escapeHtml (quotes become &quot;), so neither can
// break out of the attribute; any other scheme stays as plain text.
const LINK_PATTERN = /\[([^\]]+)\]\(((?:https:\/\/|mailto:)[^\s()]+)\)/g;

function renderInline(text: string): string {
  let out = escapeHtml(text);
  out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
  out = out.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  out = out.replace(LINK_PATTERN, (_match, label: string, href: string) =>
    href.startsWith('mailto:')
      ? `<a href="${href}">${label}</a>`
      : `<a href="${href}" target="_blank" rel="noopener noreferrer">${label}</a>`,
  );
  return out;
}

interface FrontmatterSplit {
  meta: Record<string, string>;
  body: string;
}

export function parseFrontmatter(raw: string): FrontmatterSplit {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!match) {
    return { meta: {}, body: raw };
  }
  const meta: Record<string, string> = {};
  for (const line of match[1].split(/\r?\n/)) {
    const idx = line.indexOf(':');
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    let value = line.slice(idx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (key) meta[key] = value;
  }
  return { meta, body: raw.slice(match[0].length) };
}

const TABLE_SEPARATOR = /^\|?[\s:-]+\|[\s|:-]*$/;

function renderTable(rows: string[]): string {
  const parseRow = (row: string): string[] =>
    row
      .trim()
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map((cell) => renderInline(cell.trim()));

  const [headerRow, ...rest] = rows;
  const bodyRows = rest.filter((row) => !TABLE_SEPARATOR.test(row.trim()));
  const header = parseRow(headerRow)
    .map((cell) => `<th>${cell}</th>`)
    .join('');
  const body = bodyRows
    .map((row) => `<tr>${parseRow(row).map((cell) => `<td>${cell}</td>`).join('')}</tr>`)
    .join('');
  return `<table><thead><tr>${header}</tr></thead><tbody>${body}</tbody></table>`;
}

export function renderLegalMarkdownBody(body: string): string {
  const lines = body.split(/\r?\n/);
  const html: string[] = [];
  let i = 0;

  const isBlockBoundary = (line: string): boolean =>
    !line.trim() ||
    /^#{1,6}\s/.test(line) ||
    line.startsWith('>') ||
    /^\s*-\s+/.test(line) ||
    /^\s*\d+\.\s+/.test(line) ||
    line.trimStart().startsWith('|');

  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) {
      i += 1;
      continue;
    }

    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      const level = heading[1].length;
      html.push(`<h${level}>${renderInline(heading[2].trim())}</h${level}>`);
      i += 1;
      continue;
    }

    if (line.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].startsWith('>')) {
        const content = lines[i].replace(/^>\s?/, '').trim();
        if (content) quoteLines.push(`<p>${renderInline(content)}</p>`);
        i += 1;
      }
      html.push(`<blockquote>${quoteLines.join('')}</blockquote>`);
      continue;
    }

    if (/^\s*-\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*-\s+/.test(lines[i])) {
        items.push(`<li>${renderInline(lines[i].replace(/^\s*-\s+/, '').trim())}</li>`);
        i += 1;
      }
      html.push(`<ul>${items.join('')}</ul>`);
      continue;
    }

    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(`<li>${renderInline(lines[i].replace(/^\s*\d+\.\s+/, '').trim())}</li>`);
        i += 1;
      }
      html.push(`<ol>${items.join('')}</ol>`);
      continue;
    }

    if (line.trimStart().startsWith('|')) {
      const rows: string[] = [];
      while (i < lines.length && lines[i].trimStart().startsWith('|')) {
        rows.push(lines[i]);
        i += 1;
      }
      html.push(renderTable(rows));
      continue;
    }

    // Paragraph: accumulate until a blank line or the next block construct.
    const paragraph: string[] = [line.trim()];
    i += 1;
    while (i < lines.length && !isBlockBoundary(lines[i])) {
      paragraph.push(lines[i].trim());
      i += 1;
    }
    html.push(`<p>${renderInline(paragraph.join(' '))}</p>`);
  }

  return html.join('\n');
}

/** Parses a docs/legal-drafts markdown file into metadata + rendered HTML. */
export function parseLegalMarkdown(raw: string): LegalDocRender {
  const { meta, body } = parseFrontmatter(raw);
  return {
    title: meta.title ?? '',
    version: meta.version ?? '',
    effectiveDate: meta.effective_date ?? '',
    language: meta.language ?? '',
    html: renderLegalMarkdownBody(body),
  };
}
