#!/usr/bin/env node
// sync-package-lineage.mjs — keeps the in-code package lineage in step with move/Published.toml.
// Called by move/build_and_test.sh; safe to run by hand. It reads and writes files in this repository
// only: no network, no key, no transaction.
//
//   node scripts/sync-package-lineage.mjs fresh-check <testnet|mainnet>
//       Exit 1, with the reasons, unless a FRESH publish may start: no entry for the network in
//       move/Published.toml, and `njangi_upgrade_cap = "0x0"` in the active move/Move.toml.
//   node scripts/sync-package-lineage.mjs sync <testnet|mainnet> [--package 0x…]
//       After a publish or upgrade: copy move/Published.toml's ids into src/lib/package-lineage.ts.
//       --package is the id the caller believes it published; a mismatch stops with nothing written.
//
// Needs Node >= 22.18 (type stripping for scripts/lib/*.ts), like the other scripts here.

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { freshPublishBlockers, lineageRecord, syncLineageSource } from './lib/lineage-sync.ts';
import { publishedValue } from './lib/registry-bootstrap.ts';

const root = process.env.NJANGI_LINEAGE_ROOT || resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => readFileSync(resolve(root, file), 'utf8');
const [command, network, flag, packageId] = process.argv.slice(2);

function fail(message) {
  console.error(`[lineage] ${message}`);
  process.exit(1);
}

if (network !== 'testnet' && network !== 'mainnet') fail('usage: sync-package-lineage.mjs <fresh-check|sync> <testnet|mainnet> [--package 0x…]');

try {
  const published = (key) => publishedValue(read('move/Published.toml'), network, key);
  if (command === 'fresh-check') {
    const blockers = freshPublishBlockers({ network, publishedAt: published('published-at'), manifest: read('move/Move.toml') });
    if (blockers.length > 0) fail(`a fresh ${network} publish is blocked:\n  - ${blockers.join('\n  - ')}`);
    console.log(`[lineage] fresh ${network} publish: no earlier entry, and the upgrade-key pin is 0x0`);
  } else if (command === 'sync') {
    const record = lineageRecord(published('published-at'), published('original-id'));
    if (flag === '--package' && packageId !== record.publishedAt) {
      fail(`the publish output names ${packageId}, but move/Published.toml records ${record.publishedAt}. Nothing was written.`);
    }
    const file = 'src/lib/package-lineage.ts';
    writeFileSync(resolve(root, file), syncLineageSource(read(file), network, record));
    console.log(`[lineage] ${file}: ${network} publishedAt ${record.publishedAt}, originalId ${record.originalId}`);
    const cap = published('upgrade-capability');
    console.log(`[lineage] still by hand: set njangi_upgrade_cap = "${cap ?? '<the new UpgradeCap id>'}" in move/config/${network}.toml if it does not say so already, and add the version to src/config/approved-contracts.json.`);
  } else {
    fail(`unknown command ${command}`);
  }
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
