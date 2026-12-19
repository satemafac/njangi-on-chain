#!/usr/bin/env node
// contract-monitor — checks the chain and the live site against the approved
// contract list (src/config/approved-contracts.json) and says, loudly, when
// they disagree.
//
// It runs on GitHub's scheduler (.github/workflows/contract-monitor.yml),
// outside Vercel, so someone who got into the hosting account cannot switch
// it off. It needs no secret and installs nothing: Node, this file, the
// shared logic in scripts/lib/contract-guard.ts and the list.
//
// What it reads, per network that has an approved contract:
//   - the lineage's UpgradeCap: newest package id, version counter, policy
//     and holder. A version the list does not name is an unapproved upgrade;
//   - each watched object (registry admin, compliance admin, attestor cap);
//   - with --site, the contract the live site says it calls.
//
// Exit codes:
//   0  everything matches (warnings may be printed)
//   1  at least one critical finding: act now, see docs/contract-monitor.md
//   2  could not check (the chain could not be read). Never "all clear".
//   3  the approved list itself is malformed
//
// Usage:
//   node scripts/contract-monitor.mjs
//   node scripts/contract-monitor.mjs --network testnet --site https://njangionchain.com
//   node scripts/contract-monitor.mjs --json
//
// Options:
//   --network testnet|mainnet|all   default all (networks without an approved contract are skipped)
//   --site <url>                    also check <url>/api/contract-status
//   --manifest <path>               default src/config/approved-contracts.json
//   --graphql-url <url>             override the GraphQL endpoint (needs a single --network)
//   --json                          print the result as JSON
//
// Env: NJANGI_MONITOR_TESTNET_GRAPHQL_URL / NJANGI_MONITOR_MAINNET_GRAPHQL_URL
// override the endpoints; NJANGI_MONITOR_RETRY_DELAY_MS shortens the wait
// between retries (the tests set it); GITHUB_STEP_SUMMARY and GITHUB_OUTPUT
// are written when GitHub Actions sets them.

import { appendFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  CONTRACT_NETWORKS,
  ChainReadError,
  DEFAULT_GRAPHQL_URLS,
  checkNetwork,
  evaluateSite,
  getNetworkManifest,
  hasCritical,
  latestApprovedVersion,
  parseSiteReport,
  validateManifest,
} from './lib/contract-guard.ts';

const REPO_ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), '..');

// Unset means the defaults: 2 s between chain reads, 3 s between site reads.
const RETRY_DELAY_OVERRIDE = /^\d+$/.test(process.env.NJANGI_MONITOR_RETRY_DELAY_MS ?? '')
  ? Number(process.env.NJANGI_MONITOR_RETRY_DELAY_MS)
  : null;

function parseArgs(argv) {
  const args = { network: 'all', site: null, manifest: null, graphqlUrl: null, json: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = () => {
      index += 1;
      if (index >= argv.length) throw new Error(`${arg} needs a value`);
      return argv[index];
    };
    if (arg === '--network') args.network = next();
    else if (arg === '--site') args.site = next();
    else if (arg === '--manifest') args.manifest = next();
    else if (arg === '--graphql-url') args.graphqlUrl = next();
    else if (arg === '--json') args.json = true;
    else throw new Error(`unknown option ${arg}`);
  }
  if (args.network !== 'all' && !CONTRACT_NETWORKS.includes(args.network)) {
    throw new Error('--network must be testnet, mainnet or all');
  }
  if (args.graphqlUrl && args.network === 'all') {
    throw new Error('--graphql-url needs --network testnet or --network mainnet');
  }
  return args;
}

function graphqlUrlFor(network, args) {
  if (args.graphqlUrl) return args.graphqlUrl;
  const override = process.env[`NJANGI_MONITOR_${network.toUpperCase()}_GRAPHQL_URL`];
  return (override && override.trim()) || DEFAULT_GRAPHQL_URLS[network];
}

async function readSite(siteUrl) {
  const url = `${siteUrl.replace(/\/+$/, '')}/api/contract-status`;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(15000),
      });
      if (response.ok) {
        const report = parseSiteReport(await response.json());
        if (report) return report;
      }
    } catch {
      // fall through to the retry
    }
    if (attempt < 3) await new Promise((done) => setTimeout(done, RETRY_DELAY_OVERRIDE ?? 3000));
  }
  return null;
}

function writeGithub(result, text) {
  const { GITHUB_STEP_SUMMARY, GITHUB_OUTPUT } = process.env;
  if (GITHUB_STEP_SUMMARY) {
    appendFileSync(GITHUB_STEP_SUMMARY, `### Contract monitor: ${result.outcome}\n\n\`\`\`\n${text}\n\`\`\`\n`);
  }
  if (GITHUB_OUTPUT) {
    const headline = result.headline.replace(/[\r\n]+/g, ' ');
    // `code` names the alert (it titles the issue the workflow opens).
    const critical = result.findings.find((finding) => finding.severity === 'critical');
    const code = critical ? critical.code : result.outcome === 'invalid-list' ? 'APPROVED_LIST_MALFORMED' : '';
    appendFileSync(GITHUB_OUTPUT, `outcome=${result.outcome}\nheadline=${headline}\ncode=${code}\n`);
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const manifestPath = resolve(REPO_ROOT, args.manifest ?? 'src/config/approved-contracts.json');

  let manifest;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  } catch (error) {
    return finish(args, {
      outcome: 'invalid-list',
      exitCode: 3,
      headline: `The approved contract list could not be read: ${error.message}`,
      lines: [`Could not read ${manifestPath}: ${error.message}`],
      findings: [],
      networks: [],
    });
  }
  const problems = validateManifest(manifest);
  if (problems.length > 0) {
    return finish(args, {
      outcome: 'invalid-list',
      exitCode: 3,
      headline: `The approved contract list is malformed (${problems.length} problem${problems.length === 1 ? '' : 's'})`,
      lines: problems.map((problem) => `LIST  ${problem}`),
      findings: [],
      networks: [],
    });
  }

  const networks = args.network === 'all' ? CONTRACT_NETWORKS : [args.network];
  const findings = [];
  const lines = [];
  const networkResults = [];
  const unreadable = [];

  for (const network of networks) {
    const net = getNetworkManifest(manifest, network);
    if (!net) {
      lines.push(`${network}: no approved contract listed, skipped`);
      networkResults.push({ network, checked: false });
      continue;
    }
    const latest = latestApprovedVersion(net);
    try {
      const result = await checkNetwork(
        manifest,
        network,
        graphqlUrlFor(network, args),
        RETRY_DELAY_OVERRIDE === null ? {} : { retryDelayMs: RETRY_DELAY_OVERRIDE },
      );
      findings.push(...result.findings);
      const cap = result.upgradeCap;
      const onChain = cap && cap.exists ? `version ${cap.fields.version}, package ${cap.fields.package}` : 'upgrade key not found';
      lines.push(`${network}: approved version ${latest.version} (${latest.packageId})`);
      lines.push(`${network}: on chain ${onChain}`);
      lines.push(`${network}: ${net.watched.length} watched object${net.watched.length === 1 ? '' : 's'} read`);
      networkResults.push({ network, checked: true, approvedVersion: latest.version, onChainVersion: cap && cap.exists ? Number(cap.fields.version) : null });
    } catch (error) {
      if (!(error instanceof ChainReadError)) throw error;
      unreadable.push(`${network}: ${error.message}`);
      networkResults.push({ network, checked: false, error: error.message });
    }
  }

  if (args.site) {
    const report = await readSite(args.site);
    const siteFindings = evaluateSite(manifest, args.site, report, networks[0]);
    findings.push(...siteFindings);
    lines.push(
      report
        ? `site: ${args.site} uses ${report.packageId ?? 'no package id'} on ${report.network}`
        : `site: ${args.site} could not be read`,
    );
  }

  for (const finding of findings) {
    lines.push(`${finding.severity === 'critical' ? 'CRITICAL' : 'WARNING '} ${finding.code}  ${finding.message}`);
  }
  for (const message of unreadable) {
    lines.push(`UNREAD   ${message}`);
  }

  const critical = findings.filter((finding) => finding.severity === 'critical');
  let outcome = 'ok';
  let exitCode = 0;
  let headline = 'Contracts match the approved list.';
  if (hasCritical(findings)) {
    outcome = 'critical';
    exitCode = 1;
    headline = `${critical[0].code}: ${critical[0].message}`;
  } else if (unreadable.length > 0) {
    outcome = 'could-not-check';
    exitCode = 2;
    headline = `Could not check the contracts: ${unreadable[0]}`;
  }

  return finish(args, { outcome, exitCode, headline, lines, findings, networks: networkResults });
}

function finish(args, result) {
  const text = [`contract-monitor: ${result.outcome}`, ...result.lines].join('\n');
  if (args.json) {
    console.log(JSON.stringify({ outcome: result.outcome, headline: result.headline, findings: result.findings, networks: result.networks }, null, 2));
  } else {
    console.log(text);
  }
  for (const finding of result.findings) {
    if (process.env.GITHUB_ACTIONS) {
      console.log(`::${finding.severity === 'critical' ? 'error' : 'warning'} title=${finding.code}::${finding.message.replace(/[\r\n]+/g, ' ')}`);
    }
  }
  writeGithub(result, text);
  process.exitCode = result.exitCode;
}

main().catch((error) => {
  // A bug or a bad option must not read as "all clear".
  console.error(`contract-monitor failed: ${error && error.stack ? error.stack : error}`);
  process.exitCode = 2;
});
