/**
 * scripts/coinbase-live-check.mjs as a command.
 *
 * No network here: every case exits before Coinbase would be called. What is
 * pinned:
 * - The script loads under plain node. It imports the app's own service
 *   class from src/ (Node strips the types), so that file has to stay
 *   loadable that way; `--help` fails here the day it stops being so.
 * - It can price, never order: quoteOrder only.
 * - Bad arguments and an unusable key exit 3, and a key file's contents are
 *   never echoed.
 */
import { spawn } from 'child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import os from 'os';
import path from 'path';

const repoRoot = path.resolve(__dirname, '../../..');
const script = path.join(repoRoot, 'scripts/coinbase-live-check.mjs');
const DESTINATION = '0x' + 'a1'.repeat(32);

interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

function run(args: string[], env: Record<string, string> = {}): Promise<RunResult> {
  const child = spawn(process.execPath, [script, ...args], {
    cwd: repoRoot,
    env: { PATH: process.env.PATH ?? '', NODE_ENV: 'test', ...env },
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

describe('coinbase-live-check.mjs', () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(path.join(os.tmpdir(), 'coinbase-live-check-'));
  });
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('loads under plain node and prints its usage', async () => {
    const result = await run(['--help']);
    expect(result.code).toBe(0);
    expect(result.stdout).toMatch(/Usage: npm run check:coinbase-live/);
    expect(result.stdout).toMatch(/Creates no order/);
  });

  it('can ask for a price and nothing else', () => {
    const source = readFileSync(script, 'utf8');
    expect(source).toMatch(/service\.quoteOrder\(/);
    expect(source).not.toMatch(/createOrder|createSessionToken/);
    // No network code of its own: Coinbase is reached only through the service.
    expect(source).not.toMatch(/\bfetch\(|https?\.request|child_process|writeFileSync|appendFileSync/);
    const imports = [...source.matchAll(/^(?:import .*|\}) from '([^']+)';$/gm)].map((match) => match[1]);
    expect(source).not.toMatch(/\bimport\(|\brequire\(/);
    expect(imports.sort()).toEqual(
      ['node:fs', 'node:crypto', './lib/coinbase-live-check.ts', '../src/services/coinbase-onramp-service.ts'].sort(),
    );
  });

  it('is wired to its npm command', () => {
    const packageJson = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
    expect(packageJson.scripts['check:coinbase-live']).toBe('node scripts/coinbase-live-check.mjs');
  });

  it.each([
    ['no arguments', []],
    ['an unknown argument', ['--destination', DESTINATION, '--domain', 'app.example.test', '--order']],
    ['a value left out', ['--destination']],
    ['a destination that is not a Sui address', ['--destination', '0x1234', '--domain', 'app.example.test']],
    ['a domain that is a URL', ['--destination', DESTINATION, '--domain', 'https://app.example.test']],
    ['no domain and no NEXT_PUBLIC_BASE_URL', ['--destination', DESTINATION]],
    ['no key at all', ['--destination', DESTINATION, '--domain', 'app.example.test']],
    ['a key file that does not exist', ['--destination', DESTINATION, '--domain', 'app.example.test', '--key-file', '/nonexistent/key.json']],
  ])('exits 3 on %s', async (_what, args) => {
    const result = await run(args as string[]);
    expect(result.code).toBe(3);
    expect(result.stderr).toMatch(/Usage: npm run check:coinbase-live/);
  });

  it('takes the domain from NEXT_PUBLIC_BASE_URL, then still needs a key', async () => {
    const result = await run(['--destination', DESTINATION], { NEXT_PUBLIC_BASE_URL: 'https://app.example.test' });
    expect(result.code).toBe(3);
    expect(result.stderr).toMatch(/No key: pass --key-file/);
  });

  it('refuses an unusable key file without echoing what is in it', async () => {
    const notJson = path.join(dir, 'not-json.txt');
    writeFileSync(notJson, 'PRIVATE-MATERIAL-THAT-MUST-NOT-BE-PRINTED');
    const wrongShape = path.join(dir, 'wrong-shape.json');
    writeFileSync(wrongShape, JSON.stringify({ name: 'x', secret: 'PRIVATE-MATERIAL-THAT-MUST-NOT-BE-PRINTED' }));

    for (const [file, reason] of [
      [notJson, /not readable as JSON/],
      [wrongShape, /expected "id" and "privateKey"/],
    ] as [string, RegExp][]) {
      const result = await run(['--destination', DESTINATION, '--domain', 'app.example.test', '--key-file', file]);
      expect(result.code).toBe(3);
      expect(result.stderr).toMatch(reason);
      expect(result.stdout + result.stderr).not.toMatch(/PRIVATE-MATERIAL/);
    }
  });
});
