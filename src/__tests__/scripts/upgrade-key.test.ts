/**
 * scripts/lib/upgrade-key.ts: the read-only logic behind
 * scripts/upgrade-key-check.mjs (docs/upgrade-key-multisig.md).
 *
 * The upgrade fixtures are real output of Sui CLI 1.86.0, captured on a
 * throwaway local network: `sui client upgrade --serialize-unsigned-transaction`
 * decoded with `sui keytool decode-or-verify-tx --json`, and the matching
 * `sui move build --dump-bytecode-as-base64`. Every address and object id in
 * them was then replaced with a made-up one; the structure and the code bytes
 * are the CLI's.
 *
 * The inspection is what a signer reads before signing, so the tests that
 * matter most are the ones where a transaction that is NOT a plain upgrade
 * must fail: an extra step that moves the upgrade key away, another key,
 * other code, another sender.
 */
import { readFileSync } from 'fs';
import path from 'path';

import approvedContractsJson from '@/config/approved-contracts.json';

import {
  formatSui,
  holderRow,
  inspectUpgradeTransaction,
  normalizeAddress,
  rolesOf,
  summarizeHolders,
  type HolderState,
  type LineageRoles,
  type UpgradeExpectation,
} from '../../../scripts/lib/upgrade-key';
import buildFixture from './fixtures/upgrade-key/unsigned-upgrade.build.json';
import decodedFixture from './fixtures/upgrade-key/unsigned-upgrade.decoded.json';

const MULTISIG = '0x' + 'a1'.repeat(32);
const CAP = '0x' + 'c0'.repeat(32);
const PACKAGE = '0x' + 'b2'.repeat(32);
const STRANGER = '0x' + 'ab'.repeat(32);

const expected: UpgradeExpectation = { sender: MULTISIG, upgradeCap: CAP, currentPackage: PACKAGE, policy: 0 };

/* eslint-disable @typescript-eslint/no-explicit-any */
function decoded(): any {
  return JSON.parse(JSON.stringify(decodedFixture));
}
function build(): any {
  return JSON.parse(JSON.stringify(buildFixture));
}
function ptb(tx: any): any {
  return tx.tx.V1.kind.ProgrammableTransaction;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

function failed(inspection: ReturnType<typeof inspectUpgradeTransaction>): string[] {
  return inspection.checks.filter((check) => !check.ok).map((check) => check.name);
}

describe('normalizeAddress', () => {
  it('pads, lower-cases and prefixes', () => {
    expect(normalizeAddress('0x2')).toBe('0x' + '0'.repeat(63) + '2');
    expect(normalizeAddress('AB'.repeat(32))).toBe(STRANGER);
  });

  it('is null for anything that is not an address', () => {
    for (const value of [null, undefined, 7, '', '0x', '0xyour_multisig', '0x' + 'a'.repeat(65)]) {
      expect(normalizeAddress(value)).toBeNull();
    }
  });
});

describe('holders', () => {
  const testnet = approvedContractsJson.networks.testnet as unknown as LineageRoles;
  const roles = rolesOf(testnet);

  it('lists the upgrade key first, then every watched object of the approved list', () => {
    expect(roles[0]).toMatchObject({ id: testnet.upgradeCap, check: 'owner', approved: testnet.upgradeAuthority });
    expect(roles.slice(1).map((role) => role.id)).toEqual(testnet.watched.map((entry) => entry.id));
    expect(roles).toHaveLength(testnet.watched.length + 1);
  });

  it('reads an owner and compares it with the multisig and with the list', () => {
    const state: HolderState = { exists: true, owner: { kind: 'address', address: MULTISIG }, fields: {} };
    const row = holderRow(roles[0], state, MULTISIG);
    expect(row).toMatchObject({ holder: MULTISIG, note: null, atMultisig: true, matchesApprovedList: false });
  });

  it('reads a field for a field role', () => {
    const fieldRole = roles.find((role) => role.check === 'field')!;
    const state: HolderState = {
      exists: true,
      owner: { kind: 'shared' },
      fields: { [fieldRole.field!]: fieldRole.approved.toUpperCase().replace('0X', '0x') },
    };
    const row = holderRow(fieldRole, state, MULTISIG);
    expect(row).toMatchObject({ holder: normalizeAddress(fieldRole.approved), atMultisig: false, matchesApprovedList: true });
  });

  it('never counts a missing object, a shared owner or an unreadable field as held', () => {
    const fieldRole = roles.find((role) => role.check === 'field')!;
    const cases: Array<[typeof roles[number], HolderState]> = [
      [roles[0], { exists: false }],
      [roles[0], { exists: true, owner: { kind: 'shared' }, fields: {} }],
      [roles[0], { exists: true, owner: { kind: 'other', typename: 'Immutable' }, fields: {} }],
      [fieldRole, { exists: true, owner: { kind: 'shared' }, fields: {} }],
      [fieldRole, { exists: true, owner: { kind: 'shared' }, fields: { [fieldRole.field!]: 42 } }],
    ];
    for (const [role, state] of cases) {
      const row = holderRow(role, state, MULTISIG);
      expect(row.holder).toBeNull();
      expect(row.note).toBeTruthy();
      expect(row.atMultisig).toBe(false);
      expect(row.matchesApprovedList).toBe(false);
    }
  });

  it('leaves the multisig column empty when no multisig was given', () => {
    const state: HolderState = { exists: true, owner: { kind: 'address', address: testnet.upgradeAuthority }, fields: {} };
    expect(holderRow(roles[0], state, null)).toMatchObject({ atMultisig: null, matchesApprovedList: true });
  });

  it('counts', () => {
    const at: HolderState = { exists: true, owner: { kind: 'address', address: MULTISIG }, fields: {} };
    const rows = [holderRow(roles[0], at, MULTISIG), holderRow(roles[0], { exists: false }, MULTISIG)];
    expect(summarizeHolders(rows)).toEqual({ total: 2, atMultisig: 1, matchApprovedList: 0 });
  });
});

describe('inspectUpgradeTransaction', () => {
  it('passes a real unsigned upgrade built from the same folder', () => {
    const inspection = inspectUpgradeTransaction(decoded(), build(), expected);
    expect(failed(inspection)).toEqual([]);
    expect(inspection.ok).toBe(true);
    expect(inspection.checks).toHaveLength(10);
    expect(inspection.gasBudgetMist).toBe('1014523363');
    expect(inspection.validity).toEqual({ minEpoch: 0, maxEpoch: 1 });
    expect(inspection.buildDigestHex).toBe('9a57b2d53c194418cbf29aca54950d43c947a106ddd138ca6c4e8d751d5e9a0b');
  });

  it('fails an upgrade with a fourth step that sends the upgrade key away', () => {
    const tx = decoded();
    ptb(tx).inputs.push({ Pure: Array.from({ length: 32 }, () => 0xab) });
    ptb(tx).commands.push({ TransferObjects: [[{ Input: 0 }], { Input: 3 }] });
    const inspection = inspectUpgradeTransaction(tx, build(), expected);
    expect(inspection.ok).toBe(false);
    expect(failed(inspection)).toEqual(['three steps and nothing else: authorize, upgrade, commit']);
    expect(inspection.checks.at(-1)!.detail).toContain('4 steps');
    expect(inspection.checks.at(-1)!.detail).toContain('TransferObjects');
  });

  it('fails when a step is another call that only looks similar', () => {
    const tx = decoded();
    ptb(tx).commands[0].MoveCall.package = STRANGER;
    expect(failed(inspectUpgradeTransaction(tx, build(), expected))).toEqual([
      'three steps and nothing else: authorize, upgrade, commit',
    ]);

    const other = decoded();
    ptb(other).commands[2].MoveCall.function = 'make_immutable';
    expect(inspectUpgradeTransaction(other, build(), expected).ok).toBe(false);
  });

  it('fails another sender, and gas paid by someone else', () => {
    const tx = decoded();
    tx.tx.V1.sender = STRANGER;
    expect(failed(inspectUpgradeTransaction(tx, build(), expected))).toEqual([
      'sent by the expected address',
      'gas is paid by the sender',
    ]);

    const sponsored = decoded();
    sponsored.tx.V1.gas_data.owner = STRANGER;
    expect(failed(inspectUpgradeTransaction(sponsored, build(), expected))).toEqual(['gas is paid by the sender']);
  });

  it('fails another upgrade key, another package and another policy', () => {
    expect(failed(inspectUpgradeTransaction(decoded(), build(), { ...expected, upgradeCap: STRANGER }))).toEqual([
      'uses the expected upgrade key',
    ]);
    expect(failed(inspectUpgradeTransaction(decoded(), build(), { ...expected, currentPackage: STRANGER }))).toEqual([
      'replaces the expected package',
    ]);
    expect(failed(inspectUpgradeTransaction(decoded(), build(), { ...expected, policy: 128 }))).toEqual([
      'upgrade policy is the expected one',
    ]);
  });

  it('fails code that is not the local build', () => {
    // One byte of the digest in the transaction.
    const tx = decoded();
    ptb(tx).inputs[2].Pure[5] ^= 1;
    expect(failed(inspectUpgradeTransaction(tx, build(), expected))).toEqual(['code digest equals the local build']);

    // One byte of a module in the transaction.
    const modules = decoded();
    ptb(modules).commands[1].Upgrade[0][0][20] ^= 1;
    expect(failed(inspectUpgradeTransaction(modules, build(), expected))).toEqual(['module bytes equal the local build']);

    // A dependency the local build does not have.
    const deps = decoded();
    ptb(deps).commands[1].Upgrade[1].push(STRANGER);
    expect(failed(inspectUpgradeTransaction(deps, build(), expected))).toEqual(['dependencies equal the local build']);

    // A different local build altogether.
    const otherBuild = build();
    otherBuild.digest[0] ^= 1;
    expect(inspectUpgradeTransaction(decoded(), otherBuild, expected).ok).toBe(false);
  });

  it('fails steps that are not wired to each other', () => {
    const tx = decoded();
    ptb(tx).commands[2].MoveCall.arguments[0] = { Input: 1 };
    expect(failed(inspectUpgradeTransaction(tx, build(), expected))).toEqual(['the three steps are wired to each other']);

    const ticket = decoded();
    ptb(ticket).commands[1].Upgrade[3] = { Input: 0 };
    expect(failed(inspectUpgradeTransaction(ticket, build(), expected))).toEqual([
      'the three steps are wired to each other',
    ]);
  });

  it('fails, and never passes, input it cannot read', () => {
    for (const bad of [null, {}, { tx: {} }, { tx: { V1: { kind: { MoveCall: {} } } } }, 'AAAD', []]) {
      const inspection = inspectUpgradeTransaction(bad, build(), expected);
      expect(inspection.ok).toBe(false);
      expect(failed(inspection)).toEqual(['transaction can be read']);
    }
    for (const bad of [null, {}, { modules: [], dependencies: [], digest: [] }, { ...build(), digest: [1, 2, 3] }, { ...build(), modules: ['***'] }]) {
      const inspection = inspectUpgradeTransaction(decoded(), bad, expected);
      expect(inspection.ok).toBe(false);
      expect(failed(inspection)).toEqual(['local build can be read']);
    }
  });

  it('reads the three forms of expiry', () => {
    const none = decoded();
    none.tx.V1.expiration = 'None';
    expect(inspectUpgradeTransaction(none, build(), expected).validity).toBe('none');

    const epoch = decoded();
    epoch.tx.V1.expiration = { Epoch: 12 };
    expect(inspectUpgradeTransaction(epoch, build(), expected).validity).toEqual({ minEpoch: null, maxEpoch: 12 });

    const odd = decoded();
    odd.tx.V1.expiration = 'soon';
    expect(inspectUpgradeTransaction(odd, build(), expected).validity).toBeNull();
  });
});

describe('formatSui', () => {
  it('prints MIST as SUI without floating point', () => {
    expect(formatSui('1014523363')).toBe('1.014523363');
    expect(formatSui('1000000000')).toBe('1');
    expect(formatSui('2988201')).toBe('0.002988201');
    expect(formatSui('0')).toBe('0');
    expect(formatSui('12345678901234567890')).toBe('12345678901.23456789');
    expect(formatSui(null)).toBeNull();
    expect(formatSui('1.5')).toBeNull();
  });
});

describe('docs/upgrade-key-multisig.md', () => {
  const repoRoot = path.resolve(__dirname, '../../..');
  const runbook = readFileSync(path.join(repoRoot, 'docs/upgrade-key-multisig.md'), 'utf8');
  const bashBlocks = [...runbook.matchAll(/```bash\n([\s\S]*?)```/g)].map((match) => match[1]);

  it('reads its object ids from the approved list by labels that exist there', () => {
    const labels = [...runbook.matchAll(/select\(\.label == "([^"]+)"\)/g)].map((match) => match[1]);
    expect(labels.length).toBeGreaterThanOrEqual(3);
    const known = approvedContractsJson.networks.testnet.watched.map((entry) => entry.label);
    for (const label of labels) expect(known).toContain(label);
  });

  it('names scripts and files that exist', () => {
    const packageJson = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
    expect(packageJson.scripts['registry:setup']).toBe('node scripts/registry-setup.mjs');
    expect(runbook).toContain('npm run registry:setup -- transfer-admin');
    expect(runbook).toContain('npm run registry:setup -- transfer-upgrade-cap');
    // Every repository path the runbook names in backticks or in a command.
    const named = [
      'scripts/upgrade-key-check.mjs',
      'scripts/contract-monitor.mjs',
      'src/config/approved-contracts.json',
      'src/__tests__/scripts/contract-guard.test.ts',
      'move/config/testnet.toml',
      'move/config/mainnet.toml',
      'move/Published.toml',
      'docs/contract-monitor.md',
      'docs/mainnet-publish-scope.md',
    ];
    for (const file of named) {
      expect(runbook).toContain(file);
      expect(() => readFileSync(path.join(repoRoot, file))).not.toThrow();
    }
    expect(runbook).toContain('move/rehearsal');
    expect(readFileSync(path.join(repoRoot, 'move/rehearsal/sources/rehearsal.move'), 'utf8')).toContain('{ 1 }');
  });

  it('keeps its commands pasteable: no comment lines (zsh rejects them) and no literal ids', () => {
    expect(bashBlocks.length).toBeGreaterThan(40);
    for (const block of bashBlocks) {
      for (const line of block.split('\n')) expect(line.trimStart().startsWith('#')).toBe(false);
    }
    expect(runbook).not.toMatch(/0x[0-9a-fA-F]{16,}/);
  });

  it('never shows a deployer-signed Njangi call without its dry run first', () => {
    const calls = bashBlocks.filter((block) => /^sui client call /.test(block) && !block.includes('--serialize-unsigned-transaction'));
    expect(calls.length).toBe(6);
    const dry = calls.filter((block) => block.includes(' --dry-run '));
    expect(dry.length).toBe(3);
    for (const block of dry) {
      expect(calls).toContain(block.replace(' --dry-run ', ' '));
      expect(bashBlocks.indexOf(block)).toBeLessThan(bashBlocks.indexOf(block.replace(' --dry-run ', ' ')));
    }
  });
});
