#!/usr/bin/env node
// upgrade-key-check — two read-only checks for the upgrade-key multisig
// runbook (docs/upgrade-key-multisig.md).
//
// It never signs, never submits a transaction and never reads a key or a
// keystore. It reads public chain state over Sui GraphQL, and JSON files you
// hand it. The logic is in scripts/lib/upgrade-key.ts.
//
//   holders      Who holds each privileged object of a network's lineage (the
//                UpgradeCap and every object the approved list watches), next
//                to a multisig address and next to what the approved list
//                (src/config/approved-contracts.json) expects.
//
//   upgrade-tx   Is this UNSIGNED upgrade exactly "upgrade this package, with
//                this upgrade key, to the code built from this folder", and
//                nothing more? Every signer runs it before signing.
//
// Usage:
//   node scripts/upgrade-key-check.mjs holders [--multisig 0x…] [--network testnet] [--require-all]
//   node scripts/upgrade-key-check.mjs upgrade-tx --decoded tx.json --build build.json --sender 0x…
//                                      [--network testnet] [--cap 0x… --package 0x… [--policy 0]]
//
// Options, holders:
//   --multisig <address>   the multisig address to compare each holder with
//   --require-all          exit 1 unless every object is held by --multisig
//
// Options, upgrade-tx:
//   --decoded <file>       output of: sui keytool decode-or-verify-tx --tx-bytes "$TX" --json
//   --build <file>         output of: sui move build --dump-bytecode-as-base64 (in the folder being shipped)
//   --sender <address>     who must be sending: the multisig, or today's holder for a dry run
//   --cap / --package      the upgrade key and the package it points at now. Default: the
//                          network's entry in the approved list. Give both for a package
//                          the list does not know, such as the rehearsal package.
//   --policy <n>           expected upgrade policy byte with --cap/--package. Default 0.
//
// Options, both:
//   --network testnet|mainnet   default testnet
//   --manifest <path>           default src/config/approved-contracts.json
//   --graphql-url <url>         override the GraphQL endpoint (holders)
//   --json                      print the result as JSON
//
// Exit codes:
//   0  done: every object was read (holders) / every check passed (upgrade-tx)
//   1  holders with --require-all: something is not at the multisig.
//      upgrade-tx: a check failed. Do not sign.
//   2  the chain could not be read. Never "all clear".
//   3  bad arguments, an unreadable file, or a malformed approved list
//
// Env: NJANGI_MONITOR_TESTNET_GRAPHQL_URL / NJANGI_MONITOR_MAINNET_GRAPHQL_URL
// override the endpoints, as for scripts/contract-monitor.mjs;
// NJANGI_MONITOR_RETRY_DELAY_MS shortens the wait between retries (tests).

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  CONTRACT_NETWORKS,
  ChainReadError,
  DEFAULT_GRAPHQL_URLS,
  getNetworkManifest,
  latestApprovedVersion,
  readObjectState,
  validateManifest,
} from './lib/contract-guard.ts';
import {
  formatSui,
  holderRow,
  inspectUpgradeTransaction,
  normalizeAddress,
  rolesOf,
  summarizeHolders,
} from './lib/upgrade-key.ts';

const REPO_ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), '..');

const RETRY_DELAY_OVERRIDE = /^\d+$/.test(process.env.NJANGI_MONITOR_RETRY_DELAY_MS ?? '')
  ? Number(process.env.NJANGI_MONITOR_RETRY_DELAY_MS)
  : null;

/** A problem with what the caller gave us: exit 3. */
class InputError extends Error {}

function parseArgs(argv) {
  const [command, ...rest] = argv;
  if (command !== 'holders' && command !== 'upgrade-tx') {
    throw new InputError('the first argument must be "holders" or "upgrade-tx"');
  }
  const args = {
    command,
    network: 'testnet',
    manifest: null,
    graphqlUrl: null,
    json: false,
    multisig: null,
    requireAll: false,
    decoded: null,
    build: null,
    sender: null,
    cap: null,
    package: null,
    policy: null,
  };
  for (let index = 0; index < rest.length; index += 1) {
    const arg = rest[index];
    const next = () => {
      index += 1;
      if (index >= rest.length) throw new InputError(`${arg} needs a value`);
      return rest[index];
    };
    if (arg === '--network') args.network = next();
    else if (arg === '--manifest') args.manifest = next();
    else if (arg === '--graphql-url') args.graphqlUrl = next();
    else if (arg === '--json') args.json = true;
    else if (arg === '--multisig' && command === 'holders') args.multisig = next();
    else if (arg === '--require-all' && command === 'holders') args.requireAll = true;
    else if (arg === '--decoded' && command === 'upgrade-tx') args.decoded = next();
    else if (arg === '--build' && command === 'upgrade-tx') args.build = next();
    else if (arg === '--sender' && command === 'upgrade-tx') args.sender = next();
    else if (arg === '--cap' && command === 'upgrade-tx') args.cap = next();
    else if (arg === '--package' && command === 'upgrade-tx') args.package = next();
    else if (arg === '--policy' && command === 'upgrade-tx') args.policy = next();
    else throw new InputError(`unknown option ${arg} for ${command}`);
  }
  if (!CONTRACT_NETWORKS.includes(args.network)) {
    throw new InputError('--network must be testnet or mainnet');
  }
  return args;
}

function address(value, option) {
  const normalized = normalizeAddress(value);
  if (!normalized) throw new InputError(`${option} must be a Sui address (0x followed by up to 64 hex digits)`);
  return normalized;
}

function readJsonFile(path, option) {
  try {
    return JSON.parse(readFileSync(resolve(process.cwd(), path), 'utf8'));
  } catch (error) {
    throw new InputError(`${option}: could not read ${path} as JSON (${error.message})`);
  }
}

/** The network's entry in the approved list, or an InputError saying why not. */
function loadNetwork(args) {
  const manifestPath = resolve(REPO_ROOT, args.manifest ?? 'src/config/approved-contracts.json');
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  } catch (error) {
    throw new InputError(`the approved contract list could not be read: ${error.message}`);
  }
  const problems = validateManifest(manifest);
  if (problems.length > 0) {
    throw new InputError(`the approved contract list is malformed: ${problems.join('; ')}`);
  }
  const net = getNetworkManifest(manifest, args.network);
  if (!net) {
    throw new InputError(`the approved contract list has no contract for ${args.network}`);
  }
  return net;
}

function graphqlUrlFor(args) {
  if (args.graphqlUrl) return args.graphqlUrl;
  const override = process.env[`NJANGI_MONITOR_${args.network.toUpperCase()}_GRAPHQL_URL`];
  return (override && override.trim()) || DEFAULT_GRAPHQL_URLS[args.network];
}

async function holders(args) {
  const multisig = args.multisig === null ? null : address(args.multisig, '--multisig');
  if (args.requireAll && multisig === null) {
    throw new InputError('--require-all needs --multisig');
  }
  const net = loadNetwork(args);
  const url = graphqlUrlFor(args);
  const readOptions = RETRY_DELAY_OVERRIDE === null ? {} : { retryDelayMs: RETRY_DELAY_OVERRIDE };

  const rows = [];
  for (const role of rolesOf(net)) {
    // A read that fails throws ChainReadError: "could not check", never "gone".
    rows.push(holderRow(role, await readObjectState(url, role.id, readOptions), multisig));
  }
  const summary = summarizeHolders(rows);
  const allAtMultisig = multisig !== null && summary.atMultisig === summary.total;
  const exitCode = args.requireAll && !allAtMultisig ? 1 : 0;

  if (args.json) {
    console.log(JSON.stringify({ command: 'holders', network: args.network, multisig, rows, summary, allAtMultisig }, null, 2));
  } else {
    const lines = [`upgrade-key-check: holders on ${args.network}`];
    if (multisig) lines.push(`multisig: ${multisig}`);
    for (const row of rows) {
      lines.push('');
      lines.push(`${row.label}`);
      lines.push(`  object    ${row.id}`);
      lines.push(`  held by   ${row.holder ?? row.note}`);
      if (multisig) lines.push(`  multisig  ${row.atMultisig ? 'yes' : 'no'}`);
      lines.push(`  list      ${row.matchesApprovedList ? 'matches the approved list' : 'DIFFERS from the approved list'}`);
    }
    lines.push('');
    if (multisig) lines.push(`${summary.atMultisig} of ${summary.total} are held by the multisig.`);
    lines.push(
      summary.matchApprovedList === summary.total
        ? 'The approved list matches the chain for all of them.'
        : `The approved list matches the chain for ${summary.matchApprovedList} of ${summary.total}. ` +
            'Until the list is updated (docs/upgrade-key-multisig.md), the contract monitor reports the others.',
    );
    console.log(lines.join('\n'));
  }
  process.exitCode = exitCode;
}

function upgradeTx(args) {
  if (!args.decoded || !args.build || !args.sender) {
    throw new InputError('upgrade-tx needs --decoded, --build and --sender');
  }
  if ((args.cap === null) !== (args.package === null)) {
    throw new InputError('give --cap and --package together, or neither');
  }
  if (args.policy !== null && args.cap === null) {
    throw new InputError('--policy only applies with --cap and --package');
  }
  if (args.policy !== null && !/^\d{1,3}$/.test(args.policy)) {
    throw new InputError('--policy must be a number from 0 to 255');
  }

  let expected;
  let source;
  if (args.cap !== null) {
    expected = {
      sender: address(args.sender, '--sender'),
      upgradeCap: address(args.cap, '--cap'),
      currentPackage: address(args.package, '--package'),
      policy: args.policy === null ? 0 : Number(args.policy),
    };
    source = 'the --cap and --package you gave';
  } else {
    const net = loadNetwork(args);
    const latest = latestApprovedVersion(net);
    expected = {
      sender: address(args.sender, '--sender'),
      upgradeCap: net.upgradeCap,
      currentPackage: latest.packageId,
      policy: net.upgradePolicy,
    };
    source = `the approved list for ${args.network} (version ${latest.version} is the one being replaced)`;
  }

  const inspection = inspectUpgradeTransaction(
    readJsonFile(args.decoded, '--decoded'),
    readJsonFile(args.build, '--build'),
    expected,
  );

  if (args.json) {
    console.log(JSON.stringify({ command: 'upgrade-tx', expected, ...inspection }, null, 2));
  } else {
    const lines = ['upgrade-key-check: unsigned upgrade', `expected values come from ${source}`, ''];
    for (const check of inspection.checks) {
      lines.push(`${check.ok ? 'PASS' : 'FAIL'}  ${check.name}`);
      lines.push(`      ${check.detail}`);
    }
    lines.push('');
    const budget = formatSui(inspection.gasBudgetMist);
    if (budget) lines.push(`gas budget: up to ${budget} SUI, paid by the sender`);
    if (inspection.validity === 'none') {
      lines.push('valid: no expiry is set on this transaction');
    } else if (inspection.validity && inspection.validity.maxEpoch !== null) {
      lines.push(
        `valid: until the end of epoch ${inspection.validity.maxEpoch}. ` +
          'If it is not executed by then, build it again and sign the new one.',
      );
    }
    lines.push('');
    lines.push(
      inspection.ok
        ? 'Every check passed: this transaction upgrades that package to the code built from this folder, and does nothing else.'
        : 'A check FAILED. Do not sign this transaction.',
    );
    console.log(lines.join('\n'));
  }
  process.exitCode = inspection.ok ? 0 : 1;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.command === 'holders') await holders(args);
  else upgradeTx(args);
}

main().catch((error) => {
  if (error instanceof InputError) {
    console.error(`upgrade-key-check: ${error.message}`);
    process.exitCode = 3;
    return;
  }
  if (error instanceof ChainReadError) {
    console.error(`upgrade-key-check: could not check. ${error.message}`);
    process.exitCode = 2;
    return;
  }
  // A bug must not read as "all clear".
  console.error(`upgrade-key-check failed: ${error && error.stack ? error.stack : error}`);
  process.exitCode = 2;
});
