/**
 * scripts/contract-monitor.mjs end to end: the real script, run by Node the
 * way the GitHub workflow runs it, against a local stand-in for Sui GraphQL
 * and for the site's /api/contract-status.
 *
 * What matters is the exit code, because the workflow turns it into the
 * alert: 0 all clear, 1 act now, 2 could not check, 3 the list is malformed.
 * A monitor that exits 0 when it could not read the chain would be worse
 * than no monitor.
 *
 * The script is spawned asynchronously: spawnSync would block the in-process
 * stub server it talks to.
 */
import { spawn } from 'child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import http from 'http';
import type { AddressInfo } from 'net';
import os from 'os';
import path from 'path';

import approvedContractsJson from '@/config/approved-contracts.json';
import {
  latestApprovedVersion,
  normalizeObjectId,
  type ApprovedContractsManifest,
  type NetworkManifest,
} from '../../../scripts/lib/contract-guard';

const repoRoot = path.resolve(__dirname, '../../..');
const script = path.join(repoRoot, 'scripts/contract-monitor.mjs');
const manifest = approvedContractsJson as unknown as ApprovedContractsManifest;
const testnet = manifest.networks.testnet as NetworkManifest;
const latest = latestApprovedVersion(testnet)!;
const STRANGER = '0x' + 'ab'.repeat(32);

interface ChainOptions {
  /** What the upgrade key reports. */
  capVersion?: number;
  capPackage?: string;
  capHolder?: string;
  /** Answer every GraphQL request with this HTTP status. */
  failWith?: number;
  /** What /api/contract-status reports; undefined answers 404. */
  sitePackageId?: string;
}

function objectNode(id: string, options: ChainOptions): unknown {
  if (id === normalizeObjectId(testnet.upgradeCap)) {
    return {
      address: id,
      owner: { __typename: 'AddressOwner', address: { address: options.capHolder ?? testnet.upgradeAuthority } },
      previousTransaction: { digest: 'StubDigest', sender: { address: testnet.upgradeAuthority }, effects: { timestamp: '2026-12-09T21:01:15.489Z' } },
      asMoveObject: {
        contents: {
          type: { repr: '0x0000000000000000000000000000000000000000000000000000000000000002::package::UpgradeCap' },
          json: {
            id,
            package: options.capPackage ?? latest.packageId,
            version: String(options.capVersion ?? latest.version),
            policy: 0,
          },
        },
      },
    };
  }
  const watched = testnet.watched.filter((entry) => normalizeObjectId(entry.id) === id);
  if (watched.length === 0) return null;
  const fields: Record<string, unknown> = { id };
  for (const entry of watched) {
    if (entry.check === 'field') fields[entry.field!] = entry.expected;
  }
  const owned = watched.find((entry) => entry.check === 'owner');
  return {
    address: id,
    owner: owned ? { __typename: 'AddressOwner', address: { address: owned.expected } } : { __typename: 'Shared' },
    previousTransaction: { digest: 'StubDigest', sender: { address: testnet.upgradeAuthority }, effects: { timestamp: '2026-10-05T14:09:32.945Z' } },
    asMoveObject: { contents: { type: { repr: 'x::m::T' }, json: fields } },
  };
}

function startStub(options: ChainOptions): Promise<{ url: string; close: () => Promise<void> }> {
  const server = http.createServer((req, res) => {
    if (req.url === '/api/contract-status') {
      if (options.sitePackageId === undefined) {
        res.writeHead(404).end('not found');
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ network: 'testnet', site: { packageId: options.sitePackageId } }));
      return;
    }
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => {
      if (options.failWith) {
        res.writeHead(options.failWith).end('upstream error');
        return;
      }
      const id = (JSON.parse(body) as { variables: { id: string } }).variables.id;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ data: { object: objectNode(id, options) } }));
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      resolve({
        url: `http://127.0.0.1:${port}`,
        close: () => new Promise<void>((done) => server.close(() => done())),
      });
    });
  });
}

interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
  summary: string;
  output: string;
}

async function runMonitor(options: ChainOptions, extraArgs: string[] = [], withSite = false): Promise<RunResult> {
  const stub = await startStub(options);
  const dir = mkdtempSync(path.join(os.tmpdir(), 'contract-monitor-'));
  const summaryFile = path.join(dir, 'summary.md');
  const outputFile = path.join(dir, 'output.txt');
  writeFileSync(summaryFile, '');
  writeFileSync(outputFile, '');
  try {
    const args = [script, '--network', 'testnet', '--graphql-url', `${stub.url}/graphql`, ...extraArgs];
    if (withSite) args.push('--site', stub.url);
    const child = spawn(process.execPath, args, {
      env: {
        PATH: process.env.PATH ?? '',
        NODE_ENV: 'test',
        NJANGI_MONITOR_RETRY_DELAY_MS: '0',
        GITHUB_STEP_SUMMARY: summaryFile,
        GITHUB_OUTPUT: outputFile,
      },
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    const code = await new Promise<number | null>((resolve) => child.on('close', resolve));
    return { code, stdout, stderr, summary: readFileSync(summaryFile, 'utf8'), output: readFileSync(outputFile, 'utf8') };
  } finally {
    await stub.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

jest.setTimeout(30_000);

describe('contract-monitor.mjs', () => {
  it('exits 0 when the chain and the site match the approved list', async () => {
    const result = await runMonitor({ sitePackageId: latest.packageId }, [], true);
    expect(result.stderr).toBe('');
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('contract-monitor: ok');
    expect(result.stdout).toContain(`approved version ${latest.version}`);
    expect(result.stdout).not.toContain('CRITICAL');
    expect(result.output).toContain('outcome=ok');
  });

  it('exits 1 on a contract version the list does not name, and says which', async () => {
    const result = await runMonitor({ capVersion: latest.version + 1, capPackage: STRANGER });
    expect(result.code).toBe(1);
    expect(result.stdout).toContain('contract-monitor: critical');
    expect(result.stdout).toContain('CRITICAL UPGRADE_NOT_APPROVED');
    expect(result.stdout).toContain(STRANGER);
    expect(result.output).toContain('outcome=critical');
    expect(result.output).toMatch(/headline=UPGRADE_NOT_APPROVED: A new contract version was published on testnet/);
    expect(result.output).toContain('code=UPGRADE_NOT_APPROVED\n');
    expect(result.summary).toContain('Contract monitor: critical');
  });

  it('exits 1 when the upgrade key has moved to another address', async () => {
    const result = await runMonitor({ capHolder: STRANGER });
    expect(result.code).toBe(1);
    expect(result.stdout).toContain('CRITICAL UPGRADE_KEY_MOVED');
  });

  it('exits 1 when the live site calls a package that is not on the list', async () => {
    const result = await runMonitor({ sitePackageId: STRANGER }, [], true);
    expect(result.code).toBe(1);
    expect(result.stdout).toContain('CRITICAL SITE_UNAPPROVED_CONTRACT');
  });

  it('exits 0 with a warning when only the site cannot be read', async () => {
    const result = await runMonitor({}, [], true);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('WARNING  SITE_UNREADABLE');
  });

  it('exits 2, never 0, when the chain cannot be read', async () => {
    const result = await runMonitor({ failWith: 503 });
    expect(result.code).toBe(2);
    expect(result.stdout).toContain('contract-monitor: could-not-check');
    expect(result.stdout).toContain('HTTP 503');
    expect(result.output).toContain('outcome=could-not-check');
    expect(result.output).toContain('code=\n');
  });

  it('exits 3 on a malformed list without reading the chain', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'contract-monitor-list-'));
    try {
      const broken = JSON.parse(JSON.stringify(manifest)) as ApprovedContractsManifest;
      broken.networks.testnet!.versions[2].version = 7;
      const file = path.join(dir, 'list.json');
      writeFileSync(file, JSON.stringify(broken));
      const result = await runMonitor({ failWith: 500 }, ['--manifest', file]);
      expect(result.code).toBe(3);
      expect(result.stdout).toContain('contract-monitor: invalid-list');
      expect(result.output).toContain('code=APPROVED_LIST_MALFORMED\n');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('exits 2 on an option it does not know, rather than passing silently', async () => {
    const result = await runMonitor({}, ['--nope']);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain('unknown option --nope');
  });
});

describe('the workflow that runs it', () => {
  const workflow = readFileSync(path.join(repoRoot, '.github/workflows/contract-monitor.yml'), 'utf8');

  it('runs on a schedule, on demand, and whenever the approved list changes on main', () => {
    expect(workflow).toMatch(/schedule:\n\s+- cron: '\*\/10 \* \* \* \*'/);
    expect(workflow).toContain('workflow_dispatch:');
    expect(workflow).toMatch(/push:\n\s+branches: \[main\]\n\s+paths:\n\s+- 'src\/config\/approved-contracts\.json'/);
  });

  const job = (name: string, next: string) =>
    workflow.slice(workflow.indexOf(`\n  ${name}:\n`), next ? workflow.indexOf(`\n  ${next}:\n`) : undefined);

  it('checks the live site too, with no secret and a read-only token', () => {
    const monitor = job('monitor', 'alert');
    expect(monitor).toContain('node scripts/contract-monitor.mjs --site "$SITE_URL"');
    expect(monitor).not.toContain('secrets.');
    expect(monitor).not.toContain('github.token');
    expect(monitor).toContain('persist-credentials: false');
    expect(monitor).not.toContain('issues: write');
    expect(workflow).toMatch(/\npermissions:\n  contents: read\n/);
  });

  it('tries once more only when the chain could not be read, and keeps the exit code', () => {
    const monitor = job('monitor', 'alert');
    expect(monitor).toContain('if [ "$code" -eq 2 ]; then');
    expect(monitor).toContain('exit "$code"');
  });

  it('raises the alarm whenever the check fails: one open issue per alert code, plus the webhook', () => {
    const alert = job('alert', 'approved-list-changed');
    expect(alert).toContain("if: ${{ always() && needs.monitor.result == 'failure' }}");
    expect(alert).toContain('title="Contract monitor alert: ${CODE:-CHECK_FAILED}"');
    expect(alert).toContain('grep -Fxq -- "$title" <<<"$open_titles"');
    expect(alert).toContain('secrets.CONTRACT_ALERT_WEBHOOK || secrets.UPTIME_ALERT_WEBHOOK');
  });

  it('names nobody in the public issue it opens when the list changes', () => {
    const announce = job('approved-list-changed', '');
    expect(announce).toContain('gh issue create');
    const issueStep = announce.slice(0, announce.indexOf('- name: Alert webhook'));
    expect(issueStep).not.toContain('ACTOR');
  });

  it('does not swallow a failure', () => {
    expect(workflow).not.toContain('continue-on-error');
  });
});
