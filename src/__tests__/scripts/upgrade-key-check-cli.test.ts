/**
 * scripts/upgrade-key-check.mjs end to end: the real script, run by Node the
 * way the runbook (docs/upgrade-key-multisig.md) runs it, against a local
 * stand-in for Sui GraphQL.
 *
 * Two properties carry the weight:
 *   - it is read-only: neither the script nor its library may reach for a
 *     signer, a keystore or a child process;
 *   - a chain it cannot read exits 2 and a transaction that is not a plain
 *     upgrade exits 1. Neither may ever read as "fine".
 *
 * The script is spawned asynchronously: spawnSync would block the in-process
 * stub server it talks to.
 */
import { spawn } from 'child_process';
import { readFileSync } from 'fs';
import http from 'http';
import type { AddressInfo } from 'net';
import path from 'path';

import approvedContractsJson from '@/config/approved-contracts.json';
import {
  latestApprovedVersion,
  normalizeObjectId,
  type ApprovedContractsManifest,
  type NetworkManifest,
} from '../../../scripts/lib/contract-guard';

const repoRoot = path.resolve(__dirname, '../../..');
const script = path.join(repoRoot, 'scripts/upgrade-key-check.mjs');
const fixtures = path.join(__dirname, 'fixtures/upgrade-key');
const manifest = approvedContractsJson as unknown as ApprovedContractsManifest;
const testnet = manifest.networks.testnet as NetworkManifest;
const latest = latestApprovedVersion(testnet)!;

const MULTISIG = '0x' + 'a1'.repeat(32);
const FIXTURE_CAP = '0x' + 'c0'.repeat(32);
const FIXTURE_PACKAGE = '0x' + 'b2'.repeat(32);

interface ChainOptions {
  /** Object ids (normalized) whose holder is `movedTo` instead of the approved one. */
  moved?: string[];
  movedTo?: string;
  /** Answer every GraphQL request with this HTTP status. */
  failWith?: number;
}

function objectNode(id: string, options: ChainOptions): unknown {
  const holder = (approved: string): string =>
    options.moved?.includes(id) && options.movedTo ? options.movedTo : approved;
  if (id === normalizeObjectId(testnet.upgradeCap)) {
    return {
      address: id,
      owner: { __typename: 'AddressOwner', address: { address: holder(testnet.upgradeAuthority) } },
      previousTransaction: null,
      asMoveObject: {
        contents: {
          type: { repr: '0x2::package::UpgradeCap' },
          json: { id, package: latest.packageId, version: String(latest.version), policy: 0 },
        },
      },
    };
  }
  const watched = testnet.watched.filter((entry) => normalizeObjectId(entry.id) === id);
  if (watched.length === 0) return null;
  const fields: Record<string, unknown> = { id };
  for (const entry of watched) {
    if (entry.check === 'field') fields[entry.field!] = holder(entry.expected);
  }
  const owned = watched.find((entry) => entry.check === 'owner');
  return {
    address: id,
    owner: owned ? { __typename: 'AddressOwner', address: { address: holder(owned.expected) } } : { __typename: 'Shared' },
    previousTransaction: null,
    asMoveObject: { contents: { type: { repr: 'x::m::T' }, json: fields } },
  };
}

function startStub(options: ChainOptions): Promise<{ url: string; requests: () => number; close: () => Promise<void> }> {
  let requests = 0;
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => {
      requests += 1;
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
        url: `http://127.0.0.1:${port}/graphql`,
        requests: () => requests,
        close: () => new Promise<void>((done) => server.close(() => done())),
      });
    });
  });
}

interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

function run(args: string[]): Promise<RunResult> {
  const child = spawn(process.execPath, [script, ...args], {
    cwd: repoRoot,
    env: { PATH: process.env.PATH ?? '', NODE_ENV: 'test', NJANGI_MONITOR_RETRY_DELAY_MS: '0' },
  });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (chunk) => {
    stdout += chunk;
  });
  child.stderr.on('data', (chunk) => {
    stderr += chunk;
  });
  return new Promise((resolve) => child.on('close', (code) => resolve({ code, stdout, stderr })));
}

async function runHolders(options: ChainOptions, extraArgs: string[] = []): Promise<RunResult & { requests: number }> {
  const stub = await startStub(options);
  try {
    const result = await run(['holders', '--network', 'testnet', '--graphql-url', stub.url, ...extraArgs]);
    return { ...result, requests: stub.requests() };
  } finally {
    await stub.close();
  }
}

const upgradeArgs = [
  'upgrade-tx',
  '--decoded',
  path.join(fixtures, 'unsigned-upgrade.decoded.json'),
  '--build',
  path.join(fixtures, 'unsigned-upgrade.build.json'),
];

jest.setTimeout(30_000);

describe('upgrade-key-check.mjs is read-only', () => {
  it('imports no signer, keystore or child process, in the script or its library', () => {
    for (const file of ['scripts/upgrade-key-check.mjs', 'scripts/lib/upgrade-key.ts']) {
      const source = readFileSync(path.join(repoRoot, file), 'utf8');
      const imports = source.match(/^\s*import[\s\S]*?from\s+['"][^'"]+['"]/gm) ?? [];
      const specifiers = imports.map((statement) => statement.replace(/^[\s\S]*from\s+['"]([^'"]+)['"]$/, '$1'));
      for (const specifier of specifiers) {
        expect(['node:fs', 'node:path', 'node:url', './lib/contract-guard.ts', './lib/upgrade-key.ts']).toContain(specifier);
      }
      expect(source).not.toMatch(/require\(|import\(/);
      expect(source).not.toMatch(/@mysten|child_process|Keypair|sui\.keystore|execSync|spawn\(|writeFileSync|appendFileSync/);
    }
  });
});

describe('upgrade-key-check.mjs holders', () => {
  it('prints every holder and exits 0 while nothing has moved', async () => {
    const result = await runHolders({}, ['--multisig', MULTISIG]);
    expect(result.stderr).toBe('');
    expect(result.code).toBe(0);
    expect(result.requests).toBe(testnet.watched.length + 1);
    expect(result.stdout).toContain('Upgrade key (UpgradeCap)');
    for (const entry of testnet.watched) expect(result.stdout).toContain(entry.label);
    expect(result.stdout).toContain(`0 of ${testnet.watched.length + 1} are held by the multisig.`);
    expect(result.stdout).toContain('The approved list matches the chain for all of them.');
  });

  it('counts what has moved and says the approved list is now behind', async () => {
    const registry = normalizeObjectId(testnet.watched[0].id)!;
    const result = await runHolders({ moved: [registry], movedTo: MULTISIG }, ['--multisig', MULTISIG, '--json']);
    expect(result.code).toBe(0);
    const parsed = JSON.parse(result.stdout);
    expect(parsed.summary).toEqual({
      total: testnet.watched.length + 1,
      atMultisig: 1,
      matchApprovedList: testnet.watched.length,
    });
    expect(parsed.allAtMultisig).toBe(false);
    expect(parsed.rows[1]).toMatchObject({ holder: MULTISIG, atMultisig: true, matchesApprovedList: false });
  });

  it('--require-all exits 1 until everything is at the multisig, then 0', async () => {
    const everything = [testnet.upgradeCap, ...testnet.watched.map((entry) => entry.id)].map((id) => normalizeObjectId(id)!);
    const partly = await runHolders({ moved: everything.slice(1), movedTo: MULTISIG }, ['--multisig', MULTISIG, '--require-all']);
    expect(partly.code).toBe(1);
    expect(partly.stdout).toContain(`${testnet.watched.length} of ${testnet.watched.length + 1} are held by the multisig.`);

    const all = await runHolders({ moved: everything, movedTo: MULTISIG }, ['--multisig', MULTISIG, '--require-all']);
    expect(all.code).toBe(0);
    expect(all.stdout).toContain(`${testnet.watched.length + 1} of ${testnet.watched.length + 1} are held by the multisig.`);
    expect(all.stdout).toContain('Until the list is updated');
  });

  it('exits 2, not 0, when the chain cannot be read', async () => {
    const result = await runHolders({ failWith: 503 }, ['--multisig', MULTISIG]);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain('could not check');
    expect(result.stdout).toBe('');
  });

  it('exits 3 on arguments it cannot use, before reading anything', async () => {
    for (const args of [['--multisig', '0xyour_multisig'], ['--require-all'], ['--sender', MULTISIG], ['--network', 'devnet']]) {
      const result = await runHolders({}, args);
      expect(result.code).toBe(3);
      expect(result.requests).toBe(0);
      expect(result.stderr).toContain('upgrade-key-check:');
    }
    expect((await run([])).code).toBe(3);
    expect((await run(['sign'])).code).toBe(3);
  });

  it('exits 3 for a network the approved list has no contract for', async () => {
    const result = await run(['holders', '--network', 'mainnet']);
    if (manifest.networks.mainnet === null) {
      expect(result.code).toBe(3);
      expect(result.stderr).toContain('no contract for mainnet');
    } else {
      expect([0, 2]).toContain(result.code);
    }
  });
});

describe('upgrade-key-check.mjs upgrade-tx', () => {
  it('exits 0 on a real unsigned upgrade checked against its own key and package', async () => {
    const result = await run([...upgradeArgs, '--sender', MULTISIG, '--cap', FIXTURE_CAP, '--package', FIXTURE_PACKAGE]);
    expect(result.stderr).toBe('');
    expect(result.code).toBe(0);
    expect(result.stdout).not.toContain('FAIL');
    expect(result.stdout).toContain('Every check passed');
    expect(result.stdout).toContain('gas budget: up to 1.014523363 SUI');
    expect(result.stdout).toContain('until the end of epoch 1');
  });

  it('exits 1 and says not to sign when the sender is someone else', async () => {
    const result = await run([...upgradeArgs, '--sender', '0x' + 'ab'.repeat(32), '--cap', FIXTURE_CAP, '--package', FIXTURE_PACKAGE]);
    expect(result.code).toBe(1);
    expect(result.stdout).toContain('FAIL  sent by the expected address');
    expect(result.stdout).toContain('Do not sign this transaction.');
    expect(result.stdout).not.toContain('Every check passed');
  });

  it('defaults to the approved list, so an upgrade of another package fails', async () => {
    const result = await run([...upgradeArgs, '--sender', MULTISIG, '--json']);
    expect(result.code).toBe(1);
    const parsed = JSON.parse(result.stdout);
    expect(parsed.ok).toBe(false);
    expect(parsed.expected).toMatchObject({ upgradeCap: testnet.upgradeCap, currentPackage: latest.packageId, policy: testnet.upgradePolicy });
    const failedNames = parsed.checks.filter((check: { ok: boolean }) => !check.ok).map((check: { name: string }) => check.name);
    expect(failedNames).toEqual(['uses the expected upgrade key', 'replaces the expected package']);
  });

  it('exits 3 on missing or unreadable input', async () => {
    expect((await run(['upgrade-tx', '--sender', MULTISIG])).code).toBe(3);
    expect((await run([...upgradeArgs, '--sender', MULTISIG, '--cap', FIXTURE_CAP])).code).toBe(3);
    expect((await run([...upgradeArgs, '--sender', MULTISIG, '--policy', '0'])).code).toBe(3);
    const missing = await run(['upgrade-tx', '--decoded', path.join(fixtures, 'nope.json'), '--build', path.join(fixtures, 'unsigned-upgrade.build.json'), '--sender', MULTISIG]);
    expect(missing.code).toBe(3);
    expect(missing.stderr).toContain('could not read');
  });
});
