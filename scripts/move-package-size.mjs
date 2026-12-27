#!/usr/bin/env node
// Fails when the built Move package is too big to publish.
//
// Sui refuses a package object over `max_move_package_size` (102,400 bytes on
// testnet and mainnet), but `sui move build` and `sui move test` never check
// it. The object is the modules plus a table of every struct with its package
// id and a table of dependencies, so it is about 10% bigger than the .mv files.
//
// Run after `sui move build`: node scripts/move-package-size.mjs
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const MAX_PACKAGE_BYTES = 102_400;
// The estimate came out 34 bytes above a real publish; the dependency table can
// grow when a framework release adds a package. Leave room for both.
export const SAFETY_BYTES = 1_000;

const ID_BYTES = 32;
const VERSION_BYTES = 8;
const LINKAGE_ENTRY_BYTES = 2 * ID_BYTES + VERSION_BYTES;
// MoveStdlib, Sui, Pyth and Wormhole.
const LINKED_PACKAGES = 4;

const DATATYPE_HANDLES = 0x2;
const IDENTIFIERS = 0x7;

function uleb(bytes, at) {
  let value = 0;
  let shift = 0;
  for (;;) {
    const byte = bytes[at++];
    if (byte === undefined) throw new Error('truncated Move module');
    value += (byte & 0x7f) * 2 ** shift;
    shift += 7;
    if (byte < 0x80) return [value, at];
  }
}

/** Names of the structs and enums a compiled module defines. */
export function definedTypes(bytes) {
  if (bytes.readUInt32BE(0) !== 0xa11ceb0b) throw new Error('not a Move module');
  const tables = new Map();
  let at;
  let count;
  [count, at] = uleb(bytes, 8);
  for (let i = 0; i < count; i++) {
    const kind = bytes[at++];
    let offset;
    let length;
    [offset, at] = uleb(bytes, at);
    [length, at] = uleb(bytes, at);
    tables.set(kind, { offset, length });
  }
  const base = at;

  const names = [];
  const identifiers = tables.get(IDENTIFIERS) ?? { offset: 0, length: 0 };
  at = base + identifiers.offset;
  for (const end = at + identifiers.length; at < end; ) {
    let length;
    [length, at] = uleb(bytes, at);
    names.push(bytes.toString('utf8', at, at + length));
    at += length;
  }

  const types = [];
  const handles = tables.get(DATATYPE_HANDLES) ?? { offset: 0, length: 0 };
  at = base + handles.offset;
  for (const end = at + handles.length; at < end; ) {
    let moduleIndex;
    let nameIndex;
    let typeParameters;
    [moduleIndex, at] = uleb(bytes, at);
    [nameIndex, at] = uleb(bytes, at);
    at += 1; // abilities
    [typeParameters, at] = uleb(bytes, at);
    at += 2 * typeParameters; // constraints and phantom flag
    // Module handle 0 is the module itself.
    if (moduleIndex === 0) types.push(names[nameIndex]);
  }
  return types;
}

/** Size of the package object a publish of these modules would create. */
export function packageObjectSize(modules) {
  let size = VERSION_BYTES + LINKED_PACKAGES * LINKAGE_ENTRY_BYTES;
  for (const { name, bytes } of modules) {
    size += name.length + bytes.length;
    for (const type of definedTypes(bytes)) size += name.length + type.length + ID_BYTES;
  }
  return size;
}

function main() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const dir = join(root, 'move/build/njangi/bytecode_modules');
  const modules = readdirSync(dir)
    .filter((file) => file.endsWith('.mv'))
    .map((file) => ({ name: file.slice(0, -3), bytes: readFileSync(join(dir, file)) }));
  if (modules.length === 0) throw new Error(`no compiled modules in ${dir}; run sui move build first`);

  const size = packageObjectSize(modules);
  const spare = MAX_PACKAGE_BYTES - size;
  console.log(`[move-size] package object: about ${size} of ${MAX_PACKAGE_BYTES} bytes (${spare} spare)`);
  if (spare < SAFETY_BYTES) {
    console.error('[move-size] too big to publish. Remove code before merging: Sui would refuse this package.');
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
