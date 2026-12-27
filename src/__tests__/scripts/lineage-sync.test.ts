/**
 * The publish path's file handling: scripts/lib/lineage-sync.ts, and move/build_and_test.sh run end to
 * end against a stand-in `sui` that never touches a network. The script used to patch circle-chain.ts
 * after the table had moved to package-lineage.ts, print a warning and carry on.
 */
import { spawnSync } from 'child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import os from 'os';
import path from 'path';

import { publishedValue } from '../../../scripts/lib/registry-bootstrap';
import { freshPublishBlockers, manifestAddress, lineageRecord, syncLineageSource } from '../../../scripts/lib/lineage-sync';

const repoRoot = path.resolve(__dirname, '../../..');
const read = (file: string) => readFileSync(path.join(repoRoot, file), 'utf8');
const SOURCE = read('src/lib/package-lineage.ts');
const NEW = `0x${'a1'.repeat(32)}`;
const UPGRADED = `0x${'b2'.repeat(32)}`;
const CAP = `0x${'c3'.repeat(32)}`;
const MARCH_CAP = '0xd8ca29501b1f1eaee88d37d509e9c80cd5ae45d29acc198137c525aa36e7117c';

const ENTRY =
  `\n[published.mainnet]\nchain-id = "35834a8a"\npublished-at = "${NEW}"\noriginal-id = "${NEW}"\nversion = 1\nupgrade-capability = "${CAP}"\n`;
const blockOf = (source: string, network: string) => {
  const start = source.indexOf(`\n  ${network}: {\n`);
  return source.slice(start, source.indexOf('\n  },', start));
};

describe('freshPublishBlockers', () => {
  const manifest = (pin: string) => `[addresses]\nnjangi = "0x0"\nnjangi_upgrade_cap = "${pin}"\n`;

  it('passes with no earlier entry and a 0x0 pin, which is how the repository ships for mainnet', () => {
    expect(freshPublishBlockers({ network: 'mainnet', publishedAt: undefined, manifest: manifest('0x0') })).toEqual([]);
  });

  it("refuses another lineage's upgrade key in the pin", () => {
    const [reason, ...rest] = freshPublishBlockers({ network: 'mainnet', publishedAt: undefined, manifest: manifest(MARCH_CAP) });
    expect(reason).toContain(MARCH_CAP);
    expect(rest).toEqual([]);
  });

  it('refuses an existing lineage, and a manifest without the pin', () => {
    expect(freshPublishBlockers({ network: 'mainnet', publishedAt: NEW, manifest: manifest('0x0') })).toHaveLength(1);
    expect(freshPublishBlockers({ network: 'mainnet', publishedAt: undefined, manifest: '' })).toHaveLength(1);
  });
});

describe('syncLineageSource', () => {
  it('names a fresh publish in all five fields and leaves testnet alone', () => {
    const out = syncLineageSource(SOURCE, 'mainnet', lineageRecord(NEW, NEW));
    expect(blockOf(out, 'mainnet').split(NEW)).toHaveLength(6);
    expect(blockOf(out, 'mainnet')).not.toContain('null');
    expect(blockOf(out, 'testnet')).toBe(blockOf(SOURCE, 'testnet'));
  });

  it('moves only publishedAt on an upgrade', () => {
    const fresh = syncLineageSource(SOURCE, 'mainnet', lineageRecord(NEW, NEW));
    const out = syncLineageSource(fresh, 'mainnet', lineageRecord(UPGRADED, NEW));
    expect(blockOf(out, 'mainnet')).toContain(`publishedAt: '${UPGRADED}'`);
    expect(blockOf(out, 'mainnet').split(NEW)).toHaveLength(5);
  });

  it('changes nothing for the lineage already recorded', () => {
    expect(syncLineageSource(SOURCE, 'testnet', lineageRecord(publishedValue(read('move/Published.toml'), 'testnet', 'published-at'), publishedValue(read('move/Published.toml'), 'testnet', 'original-id')))).toBe(SOURCE);
  });

  it('throws rather than guess', () => {
    expect(() => lineageRecord(undefined, NEW)).toThrow(/no complete/);
    expect(() => lineageRecord('0xyour_id', NEW)).toThrow(/no complete/);
    expect(() => syncLineageSource('export {}', 'mainnet', { publishedAt: NEW, originalId: NEW })).toThrow(/no mainnet entry/);
  });
});

describe('move/build_and_test.sh', () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(path.join(os.tmpdir(), 'njangi-publish-'));
    for (const dir of ['scripts/lib', 'move/scripts', 'move/config', 'move/sources', 'src/lib', 'home/.local/bin']) mkdirSync(path.join(root, dir), { recursive: true });
    for (const file of [
      'package.json', 'scripts/move-package-size.mjs', 'scripts/sync-package-lineage.mjs', 'scripts/lib/package.json', 'scripts/lib/lineage-sync.ts', 'scripts/lib/registry-bootstrap.ts',
      'move/build_and_test.sh', 'move/scripts/switch-network.sh', 'move/config/testnet.toml', 'move/config/mainnet.toml', 'move/Published.toml', 'src/lib/package-lineage.ts',
    ]) cpSync(path.join(repoRoot, file), path.join(root, file));
    cpSync(path.join(root, 'move/config/mainnet.toml'), path.join(root, 'move/Move.toml'));
    writeModule(100);
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  /** Stands in for the build: one compiled module with no tables, padded to `size` bytes. */
  const writeModule = (size: number) => {
    const dir = path.join(root, 'move/build/njangi/bytecode_modules');
    mkdirSync(dir, { recursive: true });
    const bytes = Buffer.alloc(size);
    bytes.writeUInt32BE(0xa11ceb0b, 0);
    writeFileSync(path.join(dir, 'njangi_core.mv'), bytes);
  };

  /** A `sui` that answers what the script asks, and records whether a publish was attempted. */
  const run = (answers: string[], options: { env?: string; publishFails?: boolean } = {}) => {
    const publish = options.publishFails
      ? 'echo "request timed out" >&2; exit 1'
      : `cat >> Published.toml <<'TOML'\n${ENTRY}TOML\necho "PackageID: ${NEW}"`;
    const stub = path.join(root, 'home/.local/bin/sui');
    writeFileSync(stub, `#!/bin/bash\ncase "$*" in\n  *--help*) ;;\n  "client active-env") echo "${options.env ?? 'mainnet'}" ;;\n  "client active-address") echo 0x1 ;;\n  "client gas --json") echo '[]' ;;\n  "client publish"*) touch published-was-called; ${publish}\n  ;;\nesac\n`);
    chmodSync(stub, 0o755);
    const result = spawnSync('bash', ['build_and_test.sh'], {
      cwd: path.join(root, 'move'), input: `${answers.join('\n')}\n`, encoding: 'utf8', env: { ...process.env, HOME: path.join(root, 'home') },
    });
    return { status: result.status, output: result.stdout + result.stderr, published: existsSync(path.join(root, 'move/published-was-called')) };
  };
  const lineage = () => readFileSync(path.join(root, 'src/lib/package-lineage.ts'), 'utf8');

  it('syncs package-lineage.ts after a mainnet publish, with no .env.local present', () => {
    const result = run(['all', 'y', 'publish to mainnet', '', 'n', 'n', 'n']);
    expect(result).toMatchObject({ status: 0, published: true });
    expect(blockOf(lineage(), 'mainnet').split(NEW)).toHaveLength(6);
    expect(result.output).toContain(CAP);
  });

  it('publishes nothing on mainnet without the typed confirmation', () => {
    expect(run(['all', 'y', 'y'])).toMatchObject({ status: 1, published: false });
  });

  it('publishes nothing while the manifest names the March upgrade key', () => {
    for (const file of ['move/config/mainnet.toml', 'move/Move.toml']) {
      const full = path.join(root, file);
      writeFileSync(full, readFileSync(full, 'utf8').replace('njangi_upgrade_cap = "0x0"', `njangi_upgrade_cap = "${MARCH_CAP}"`));
    }
    const result = run(['all', 'y', 'publish to mainnet']);
    expect(result).toMatchObject({ status: 1, published: false });
    expect(result.output).toContain(MARCH_CAP);
  });

  it('publishes nothing when Sui would refuse the package for its size', () => {
    writeModule(102_000);
    const result = run(['all', 'y', 'publish to mainnet']);
    expect(result).toMatchObject({ status: 1, published: false });
    expect(result.output).toContain('too big to publish');
  });

  it('publishes nothing when the CLI network cannot be read', () => {
    expect(run(['all', 'y', 'publish to mainnet'], { env: '' })).toMatchObject({ status: 1, published: false });
  });

  it('stops after a failed mainnet publish and never asks for another package id', () => {
    const result = run(['all', 'y', 'publish to mainnet', '', 'y', NEW], { publishFails: true });
    expect(result).toMatchObject({ status: 1, published: true });
    expect(lineage()).toBe(SOURCE);
  });

  it('ships a mainnet manifest that a fresh publish accepts', () => {
    expect(manifestAddress(read('move/config/mainnet.toml'), 'njangi_upgrade_cap')).toBe('0x0');
  });
});
