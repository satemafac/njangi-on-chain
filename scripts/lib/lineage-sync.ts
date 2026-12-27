/**
 * lineage-sync.ts — the file-free half of scripts/sync-package-lineage.mjs: what one publish or
 * upgrade changes in the in-code lineage table (src/lib/package-lineage.ts), and what has to be true
 * before a FRESH publish may start.
 *
 * Imported by Node's type stripping as well as jest: plain TypeScript, no relative or Node-only imports.
 * Callers read move/Published.toml with publishedValue (registry-bootstrap.ts) and pass the values in.
 */
export type LineageNetwork = 'testnet' | 'mainnet';

const OBJECT_ID = /^0x[0-9a-f]{64}$/;
const isZero = (id: string) => /^0x0+$/.test(id);

/** `name = "0x…"` from a Move manifest's [addresses], or undefined. */
export function manifestAddress(manifest: string, name: string): string | undefined {
  return new RegExp(`^${name}\\s*=\\s*"([^"]*)"`, 'm').exec(manifest)?.[1];
}

/**
 * Reasons a fresh `sui client publish` must not start. Empty means it may.
 *
 * The pin rule is about funds safety, not tidiness. `assert_canonical_upgrade_cap` accepts either
 * this package's own cap or the object `njangi_upgrade_cap` names, and version 1's code stays callable
 * for good. A fresh publish cannot know its own cap's id yet, so whatever cap the manifest names at
 * that moment, always another lineage's, could mint attestor caps, reset the compliance admin and
 * bless a registry on the new lineage forever. No object has id 0x0, so 0x0 closes that arm.
 */
export function freshPublishBlockers(args: { network: LineageNetwork; publishedAt: string | undefined; manifest: string }): string[] {
  const out: string[] = [];
  if (args.publishedAt) {
    out.push(`move/Published.toml already records ${args.network} package ${args.publishedAt}. Use \`sui client upgrade\` for that lineage; a fresh publish needs the entry removed first, on purpose.`);
  }
  const pin = manifestAddress(args.manifest, 'njangi_upgrade_cap');
  if (pin === undefined) {
    out.push('Move.toml has no njangi_upgrade_cap address.');
  } else if (!isZero(pin)) {
    out.push(`njangi_upgrade_cap is ${pin}, which can only be another lineage's upgrade key. It must be "0x0" for a fresh publish, or the holder of that key keeps admin powers over the new contracts.`);
  }
  return out;
}

/** What move/Published.toml records: equal ids mean version 1, a fresh publish. */
export interface LineageRecord { publishedAt: string; originalId: string }

/** Throws when either id is missing or malformed. */
export function lineageRecord(publishedAt: string | undefined, originalId: string | undefined): LineageRecord {
  if (!publishedAt || !OBJECT_ID.test(publishedAt) || !originalId || !OBJECT_ID.test(originalId)) {
    throw new Error('move/Published.toml has no complete entry for this network (published-at and original-id)');
  }
  return { publishedAt, originalId };
}

const TYPE_ORIGIN_FIELDS = ['timedEntriesPackageId', 'assetTermsPackageId', 'circleCompletionPackageId'];

/**
 * package-lineage.ts with `network`'s entry brought up to `record`.
 *
 * Version 1 defines every type itself, so all the type-origin fields name it too: left null, on-time
 * evidence and the v11/v12 event lookups would find nothing, without an error. An upgrade moves
 * only publishedAt. Whether it defined new types is for its own pull request to say.
 */
export function syncLineageSource(source: string, network: LineageNetwork, record: LineageRecord): string {
  const tableStart = source.indexOf('PACKAGE_LINEAGE_BY_NETWORK: Record');
  const start = tableStart < 0 ? -1 : source.indexOf(`\n  ${network}: {\n`, tableStart);
  const end = start < 0 ? -1 : source.indexOf('\n  },', start);
  if (end < 0) throw new Error(`package-lineage.ts has no ${network} entry in PACKAGE_LINEAGE_BY_NETWORK`);
  let block = source.slice(start, end);
  const set = (field: string, value: string) => {
    const line = new RegExp(`(\\n    ${field}:\\s*)(?:null|'[^']*')(,)`);
    if (!line.test(block)) throw new Error(`package-lineage.ts: ${network}.${field} was not found`);
    block = block.replace(line, (_match, before: string, comma: string) => `${before}'${value}'${comma}`);
  };
  set('publishedAt', record.publishedAt);
  set('originalId', record.originalId);
  if (record.publishedAt === record.originalId) for (const field of TYPE_ORIGIN_FIELDS) set(field, record.originalId);
  return source.slice(0, start) + block + source.slice(end);
}
