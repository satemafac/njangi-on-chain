/**
 * Read-only helpers for the upgrade-key multisig runbook
 * (docs/upgrade-key-multisig.md), shared by scripts/upgrade-key-check.mjs and
 * the jest tests.
 *
 * Two jobs. Neither signs anything, and neither touches a key:
 *
 *   1. Holders: say which address holds each privileged object of a lineage
 *      (the UpgradeCap and the objects the approved list watches), next to a
 *      multisig address and next to what the approved list expects.
 *
 *   2. Upgrade inspection: read an UNSIGNED upgrade transaction, in the form
 *      `sui keytool decode-or-verify-tx --json` prints, and say whether it is
 *      exactly "upgrade this package, with this upgrade key, to the code built
 *      from this folder" and nothing more. A signer who cannot read a
 *      transaction is not a second pair of eyes; this is what they read.
 *
 * Anything this file does not recognise is reported as a failed check, never
 * as a pass.
 *
 * Erasable TypeScript only and no imports: Node runs this file directly (type
 * stripping) and jest compiles it, and the two disagree about `.ts` import
 * specifiers. That is why the small id helper below repeats the rule in
 * scripts/lib/contract-guard.ts instead of importing it.
 */

const HEX_ID = /^0x[0-9a-f]{1,64}$/;

/** Lower-case, 0x-prefixed, zero-padded to 32 bytes; null for anything else. */
export function normalizeAddress(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().toLowerCase();
  if (!trimmed) return null;
  const prefixed = trimmed.startsWith('0x') ? trimmed : `0x${trimmed}`;
  if (!HEX_ID.test(prefixed)) return null;
  return `0x${prefixed.slice(2).padStart(64, '0')}`;
}

function sameAddress(a: unknown, b: unknown): boolean {
  const left = normalizeAddress(a);
  return left !== null && left === normalizeAddress(b);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

// ---------------------------------------------------------------------------
// 1. Holders
// ---------------------------------------------------------------------------

export interface RoleSpec {
  label: string;
  id: string;
  /** 'owner': the address that owns the object. 'field': a top-level field of its contents. */
  check: 'owner' | 'field';
  field?: string;
  /** The holder the approved list expects. */
  approved: string;
}

/** The part of a network's entry in the approved list that names privileged objects. */
export interface LineageRoles {
  upgradeCap: string;
  upgradeAuthority: string;
  watched: ReadonlyArray<{
    id: string;
    label: string;
    check: 'owner' | 'field';
    field?: string;
    expected: string;
  }>;
}

/** The upgrade key first, then every watched object, in the list's order. */
export function rolesOf(net: LineageRoles): RoleSpec[] {
  return [
    { label: 'Upgrade key (UpgradeCap)', id: net.upgradeCap, check: 'owner', approved: net.upgradeAuthority },
    ...net.watched.map((entry) => ({
      label: entry.label,
      id: entry.id,
      check: entry.check,
      field: entry.field,
      approved: entry.expected,
    })),
  ];
}

/** What the chain said about one object. Matches `ObjectRead` in contract-guard.ts. */
export type HolderState =
  | { exists: false }
  | {
      exists: true;
      owner: { kind: 'address'; address: string } | { kind: 'shared' } | { kind: 'other'; typename: string };
      fields: Record<string, unknown>;
    };

export interface HolderRow {
  label: string;
  id: string;
  /** The holding address, or null when there is none to name. */
  holder: string | null;
  /** Why there is no address, when there is none. */
  note: string | null;
  /** Null when no multisig address was given. */
  atMultisig: boolean | null;
  matchesApprovedList: boolean;
}

export function holderRow(role: RoleSpec, state: HolderState, multisig: string | null): HolderRow {
  let holder: string | null = null;
  let note: string | null = null;
  if (!state.exists) {
    note = 'the object no longer exists';
  } else if (role.check === 'owner') {
    if (state.owner.kind === 'address') holder = normalizeAddress(state.owner.address);
    else if (state.owner.kind === 'shared') note = 'a shared object, held by no address';
    else note = `owner kind ${state.owner.typename}`;
  } else {
    holder = normalizeAddress(state.fields[role.field ?? '']);
    if (!holder) note = `field "${role.field ?? ''}" is not an address`;
  }
  return {
    label: role.label,
    id: role.id,
    holder,
    note,
    atMultisig: multisig === null ? null : holder !== null && sameAddress(holder, multisig),
    matchesApprovedList: holder !== null && sameAddress(holder, role.approved),
  };
}

export interface HolderSummary {
  total: number;
  atMultisig: number;
  matchApprovedList: number;
}

export function summarizeHolders(rows: readonly HolderRow[]): HolderSummary {
  return {
    total: rows.length,
    atMultisig: rows.filter((row) => row.atMultisig === true).length,
    matchApprovedList: rows.filter((row) => row.matchesApprovedList).length,
  };
}

// ---------------------------------------------------------------------------
// 2. Upgrade inspection
// ---------------------------------------------------------------------------

export interface UpgradeExpectation {
  /** The address that must be sending: the multisig, or today's holder for a dry run. */
  sender: string;
  upgradeCap: string;
  /** The package the UpgradeCap points at now, which is the version being replaced. */
  currentPackage: string;
  /** sui::package policy byte: 0 compatible, 128 additive, 192 dependency-only. */
  policy: number;
}

export interface InspectionCheck {
  name: string;
  ok: boolean;
  detail: string;
}

export interface UpgradeInspection {
  /** True only when every check passed. */
  ok: boolean;
  checks: InspectionCheck[];
  gasBudgetMist: string | null;
  /** 'none' when the transaction never expires; null when it could not be read. */
  validity: { minEpoch: number | null; maxEpoch: number | null } | 'none' | null;
  buildDigestHex: string | null;
}

const FRAMEWORK = normalizeAddress('0x2') as string;

function isByteArray(value: unknown, length?: number): value is number[] {
  return (
    Array.isArray(value) &&
    (length === undefined || value.length === length) &&
    value.every((byte) => Number.isInteger(byte) && byte >= 0 && byte <= 255)
  );
}

function toHex(bytes: readonly number[]): string {
  let out = '';
  for (const byte of bytes) out += byte.toString(16).padStart(2, '0');
  return out;
}

function base64ToHex(value: unknown): string | null {
  if (typeof value !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)) return null;
  try {
    const binary = atob(value);
    let out = '';
    for (let index = 0; index < binary.length; index += 1) {
      out += binary.charCodeAt(index).toString(16).padStart(2, '0');
    }
    return out;
  } catch {
    return null;
  }
}

function inputIndex(argument: unknown): number | null {
  const record = asRecord(argument);
  if (!record || Object.keys(record).length !== 1) return null;
  return Number.isInteger(record.Input) ? (record.Input as number) : null;
}

function isResult(argument: unknown, index: number): boolean {
  const record = asRecord(argument);
  return !!record && Object.keys(record).length === 1 && record.Result === index;
}

/** `{ MoveCall: { package: 0x2, module: 'package', function, type_arguments: [], arguments } }`. */
function frameworkPackageCall(command: unknown, fn: string): unknown[] | null {
  const record = asRecord(command);
  if (!record || Object.keys(record).length !== 1) return null;
  const call = asRecord(record.MoveCall);
  if (!call) return null;
  if (normalizeAddress(call.package) !== FRAMEWORK) return null;
  if (call.module !== 'package' || call.function !== fn) return null;
  if (!Array.isArray(call.type_arguments) || call.type_arguments.length !== 0) return null;
  return Array.isArray(call.arguments) ? call.arguments : null;
}

function sortedEqual(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) return false;
  const a = [...left].sort();
  const b = [...right].sort();
  return a.every((value, index) => value === b[index]);
}

function readValidity(expiration: unknown): UpgradeInspection['validity'] {
  if (expiration === null || expiration === undefined || expiration === 'None') return 'none';
  const record = asRecord(expiration);
  if (!record) return null;
  if (Number.isInteger(record.Epoch)) return { minEpoch: null, maxEpoch: record.Epoch as number };
  const window = asRecord(record.Validity);
  if (!window) return null;
  const epoch = (value: unknown): number | null => (Number.isInteger(value) ? (value as number) : null);
  return { minEpoch: epoch(window.min_epoch), maxEpoch: epoch(window.max_epoch) };
}

/**
 * Checks an unsigned upgrade against the local build.
 *
 * @param decoded the JSON `sui keytool decode-or-verify-tx --tx-bytes … --json` printed
 * @param build   the JSON `sui move build --dump-bytecode-as-base64` printed, from the folder being shipped
 */
export function inspectUpgradeTransaction(
  decoded: unknown,
  build: unknown,
  expected: UpgradeExpectation,
): UpgradeInspection {
  const checks: InspectionCheck[] = [];
  const add = (name: string, ok: boolean, detail: string): void => {
    checks.push({ name, ok, detail });
  };
  const result = (
    gasBudgetMist: string | null = null,
    validity: UpgradeInspection['validity'] = null,
    buildDigestHex: string | null = null,
  ): UpgradeInspection => ({
    ok: checks.length > 0 && checks.every((check) => check.ok),
    checks,
    gasBudgetMist,
    validity,
    buildDigestHex,
  });

  const tx = asRecord(asRecord(asRecord(decoded)?.tx)?.V1);
  const ptb = asRecord(asRecord(tx?.kind)?.ProgrammableTransaction);
  const inputs = ptb && Array.isArray(ptb.inputs) ? ptb.inputs : null;
  const commands = ptb && Array.isArray(ptb.commands) ? ptb.commands : null;
  if (!tx || !inputs || !commands) {
    add('transaction can be read', false, 'this is not the JSON that `sui keytool decode-or-verify-tx --json` prints for a transaction');
    return result();
  }

  const buildRecord = asRecord(build);
  const buildDigest = isByteArray(buildRecord?.digest, 32) ? (buildRecord?.digest as number[]) : null;
  const buildModules = Array.isArray(buildRecord?.modules)
    ? (buildRecord?.modules as unknown[]).map(base64ToHex)
    : null;
  const buildDeps = Array.isArray(buildRecord?.dependencies)
    ? (buildRecord?.dependencies as unknown[]).map(normalizeAddress)
    : null;
  if (!buildDigest || !buildModules || buildModules.length === 0 || buildModules.includes(null) || !buildDeps || buildDeps.includes(null)) {
    add('local build can be read', false, 'this is not the JSON that `sui move build --dump-bytecode-as-base64` prints');
    return result();
  }
  const buildDigestHex = toHex(buildDigest);

  const gas = asRecord(tx.gas_data);
  const gasBudgetMist =
    typeof gas?.budget === 'number' || typeof gas?.budget === 'string' ? String(gas.budget) : null;
  const validity = readValidity(tx.expiration);

  const sender = normalizeAddress(tx.sender);
  add(
    'sent by the expected address',
    sameAddress(sender, expected.sender),
    `sender is ${sender ?? 'unreadable'}; expected ${normalizeAddress(expected.sender) ?? expected.sender}`,
  );
  const gasOwner = normalizeAddress(gas?.owner);
  add(
    'gas is paid by the sender',
    gasOwner !== null && gasOwner === sender,
    `gas owner is ${gasOwner ?? 'unreadable'}`,
  );

  const authorize = commands.length === 3 ? frameworkPackageCall(commands[0], 'authorize_upgrade') : null;
  const upgradeRecord = commands.length === 3 ? asRecord(commands[1]) : null;
  const upgrade =
    upgradeRecord && Object.keys(upgradeRecord).length === 1 && Array.isArray(upgradeRecord.Upgrade)
      ? (upgradeRecord.Upgrade as unknown[])
      : null;
  const commit = commands.length === 3 ? frameworkPackageCall(commands[2], 'commit_upgrade') : null;
  const shapeOk =
    !!authorize && authorize.length === 3 && !!upgrade && upgrade.length === 4 && !!commit && commit.length === 2;
  add(
    'three steps and nothing else: authorize, upgrade, commit',
    shapeOk,
    shapeOk
      ? 'authorize_upgrade, Upgrade, commit_upgrade'
      : `${commands.length} step${commands.length === 1 ? '' : 's'}: ${commands
          .map((command) => {
            const record = asRecord(command);
            const kind = record ? Object.keys(record)[0] : 'unreadable';
            const call = kind === 'MoveCall' ? asRecord(record?.MoveCall) : null;
            return call ? `${String(call.module)}::${String(call.function)}` : kind;
          })
          .join(', ')}`,
  );
  if (!shapeOk || !authorize || !upgrade || !commit) {
    return result(gasBudgetMist, validity, buildDigestHex);
  }

  const capIndex = inputIndex(authorize[0]);
  const policyIndex = inputIndex(authorize[1]);
  const digestIndex = inputIndex(authorize[2]);
  const input = (index: number | null): Record<string, unknown> | null =>
    index === null ? null : asRecord(inputs[index]);

  const capObject = asRecord(input(capIndex)?.Object)?.ImmOrOwnedObject;
  const capId = Array.isArray(capObject) ? normalizeAddress(capObject[0]) : null;
  add(
    'uses the expected upgrade key',
    sameAddress(capId, expected.upgradeCap),
    `upgrade key in the transaction is ${capId ?? 'unreadable'}; expected ${normalizeAddress(expected.upgradeCap) ?? expected.upgradeCap}`,
  );

  const policy = input(policyIndex)?.Pure;
  add(
    'upgrade policy is the expected one',
    isByteArray(policy, 1) && policy[0] === expected.policy,
    `policy byte is ${isByteArray(policy, 1) ? policy[0] : 'unreadable'}; expected ${expected.policy}`,
  );

  // A `vector<u8>` argument is its length byte followed by the bytes.
  const digest = input(digestIndex)?.Pure;
  const txDigestHex = isByteArray(digest, 33) && digest[0] === 32 ? toHex(digest.slice(1)) : null;
  add(
    'code digest equals the local build',
    txDigestHex !== null && txDigestHex === buildDigestHex,
    `transaction ${txDigestHex ?? 'unreadable'}; local build ${buildDigestHex}`,
  );

  const txModules = Array.isArray(upgrade[0])
    ? (upgrade[0] as unknown[]).map((module) => (isByteArray(module) ? toHex(module) : null))
    : null;
  const modulesOk =
    !!txModules && !txModules.includes(null) && sortedEqual(txModules as string[], buildModules as string[]);
  add(
    'module bytes equal the local build',
    modulesOk,
    `${txModules ? txModules.length : 'unreadable'} in the transaction; ${buildModules.length} in the local build`,
  );

  const txDeps = Array.isArray(upgrade[1]) ? (upgrade[1] as unknown[]).map(normalizeAddress) : null;
  const depsOk = !!txDeps && !txDeps.includes(null) && sortedEqual(txDeps as string[], buildDeps as string[]);
  add(
    'dependencies equal the local build',
    depsOk,
    `${txDeps ? txDeps.length : 'unreadable'} in the transaction; ${buildDeps.length} in the local build`,
  );

  const target = normalizeAddress(upgrade[2]);
  add(
    'replaces the expected package',
    sameAddress(target, expected.currentPackage),
    `package being upgraded is ${target ?? 'unreadable'}; expected ${normalizeAddress(expected.currentPackage) ?? expected.currentPackage}`,
  );

  const wiringOk =
    isResult(upgrade[3], 0) && capIndex !== null && inputIndex(commit[0]) === capIndex && isResult(commit[1], 1);
  add(
    'the three steps are wired to each other',
    wiringOk,
    wiringOk
      ? 'the upgrade uses the authorization, and the commit uses the same key and that upgrade'
      : 'the steps do not hand their results to each other the way an upgrade does',
  );

  return result(gasBudgetMist, validity, buildDigestHex);
}

/** MIST (1e-9 SUI) as a decimal SUI string, without floating point. */
export function formatSui(mist: string | null): string | null {
  if (mist === null || !/^\d+$/.test(mist)) return null;
  const padded = mist.padStart(10, '0');
  const whole = padded.slice(0, -9).replace(/^0+(?=\d)/, '');
  const fraction = padded.slice(-9).replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole;
}
