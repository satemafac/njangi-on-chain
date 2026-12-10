/**
 * Every page loads AuthContext and the signed-in-elsewhere banner's signer
 * hook. They only read, save and clear the tab's signer session, so they take
 * those helpers from a module that does not import `@mysten/sui/zklogin` (and
 * its Poseidon tables, about 440 kB compressed); the signing code loads when
 * something signs.
 */

import { readFileSync } from 'fs';
import { join } from 'path';

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

describe('signer session helpers', () => {
  it('live in a module that imports nothing from the Sui SDK', () => {
    const source = read('src/lib/zklogin-signer-session.ts');
    expect(source).not.toMatch(/from '@mysten\//);
    expect(source).not.toMatch(/from '\.\/zklogin-client-signer'/);
    // Types only from the zkLogin service (it imports the SDK's zklogin module).
    expect(source).toContain("import type { ZkLoginProofs, AccountData } from '../services/zkLoginService';");
  });

  it('reach AuthContext without the signer', () => {
    const auth = read('src/contexts/AuthContext.tsx');
    expect(auth).toMatch(/\} from '@\/lib\/zklogin-signer-session';/);
    expect(auth).not.toMatch(/\} from '@\/lib\/zklogin-client-signer';/);
    // The signer itself is still loaded on demand, when something signs.
    expect(auth).toContain("import('@/lib/zklogin-client-signer')");
  });

  it('reach the signer hook without the signer, which loads only to sign', () => {
    // The signed-in-elsewhere banner mounts this hook on every page.
    const hook = read('src/hooks/useZkLoginSigner.ts');
    expect(hook).toContain("import { loadSignerSession } from '@/lib/zklogin-signer-session';");
    expect(hook).not.toMatch(/^import \{[^}]*\} from '@\/lib\/zklogin-client-signer';/m);
    expect(hook).not.toMatch(/^import \{[^}]*\} from '@\/lib\/sponsored-first-signer';/m);
    expect(hook).toMatch(
      /const \{ signAndExecuteSponsoredFirst \} = await import\('@\/lib\/sponsored-first-signer'\);\s*return signAndExecuteSponsoredFirst\(current, client, input, overrides\?\.sponsor\);/,
    );
  });

  it('reach the sign-in badge without the signer', () => {
    // The navigation bar shows the badge on every page.
    const badge = read('src/components/SignInProvider.tsx');
    expect(badge).toContain("import { loadSignerSession } from '@/lib/zklogin-signer-session';");
    expect(badge).not.toMatch(/^import \{[^}]*\} from '@\/lib\/zklogin-client-signer';/m);
  });

  it('are re-exported by the signer, for its callers', () => {
    const signer = read('src/lib/zklogin-client-signer.ts');
    expect(signer).toMatch(
      /export \{\s*accountToSignerSession,\s*clearSignerSession,\s*loadSignerSession,\s*saveSignerSession,\s*\} from '\.\/zklogin-signer-session';/,
    );
    expect(signer).toContain("export type { ClientSignerSession } from './zklogin-signer-session';");
    // Defined once: the signer no longer has its own copies.
    expect(signer).not.toMatch(/export function (save|load|clear)SignerSession|export function accountToSignerSession/);
  });

  it('save, load and clear the tab session', () => {
    const store = new Map<string, string>();
    (globalThis as { window?: unknown }).window = {
      sessionStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => void store.set(key, value),
        removeItem: (key: string) => void store.delete(key),
      },
    };
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { saveSignerSession, loadSignerSession, clearSignerSession } = require('@/lib/zklogin-signer-session');
    const session = {
      ephemeralPrivateKey: 'synthetic-key',
      zkProofs: {},
      userSalt: '1',
      userAddress: '0x' + '11'.repeat(32),
      sub: 'synthetic-sub',
      aud: 'synthetic-aud',
      maxEpoch: 10,
      network: 'testnet',
    };
    saveSignerSession(session);
    expect(loadSignerSession()).toEqual(session);
    expect([...store.keys()]).toEqual(['njangi.zklogin.signer']);
    clearSignerSession();
    expect(loadSignerSession()).toBeNull();
    delete (globalThis as { window?: unknown }).window;
  });
});
