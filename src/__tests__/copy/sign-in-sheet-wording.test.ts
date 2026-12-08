/**
 * NJA-4877 (R1) — the sign-in sheet speaks plainly and warns about the three wallets.
 *
 * The sheet read "Use Google, Facebook, or Apple with zkLogin. Wallet creation
 * happens in the background…": a protocol name a member does not need, and no
 * word that each sign-in option opens its OWN wallet. Google, Facebook and
 * Apple are separate identities, so the same person signing in with another
 * one lands in a different, empty wallet (CLAUDE.md, "Address-affecting
 * configuration"). The sheet now says so before anyone picks.
 *
 * It says the wallet "is set up when you sign in", never that Njangi sets it
 * up: the legal check on PR #230 found "We set up your wallet for you" cast
 * Njangi as the party that makes the member's wallet.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { DICTIONARIES } from '@/lib/i18n';

describe('the sign-in sheet', () => {
  const en = DICTIONARIES.en['landing.signInBody'];
  const fr = DICTIONARIES.fr['landing.signInBody'];

  it('names no protocol or crypto jargon', () => {
    for (const body of [en, fr]) {
      expect(body).not.toMatch(/zkLogin|crypto|onboarding|intégration|token|custody/i);
      expect(body).toMatch(/Google/);
      expect(body).toMatch(/Facebook/);
      expect(body).toMatch(/Apple/);
    }
  });

  it('says the wallet is set up at sign-in, and that each option opens its own', () => {
    expect(en).toContain('Your wallet is set up when you sign in.');
    expect(en).toContain('Always pick the same option: each one opens its own wallet.');
    expect(fr).toContain('Votre portefeuille est créé à la connexion.');
    expect(fr).toContain('chacune ouvre son propre portefeuille');
  });

  // Non-custodial posture: Njangi is coordination software, not the party
  // that makes or holds a member's wallet. "We set up your wallet for you"
  // read as a wallet provider acting for the member.
  it('never names Njangi as the one who makes the wallet', () => {
    expect(en).not.toMatch(/\bwe (set up|create|make|open|hold|keep)\b/i);
    expect(en).not.toMatch(/\bfor you\b/i);
    expect(fr).not.toMatch(/\bnous (créons|configurons|ouvrons|gardons|détenons)\b/i);
    expect(fr).not.toMatch(/\bpour vous\b/i);
  });

  it('is the text the landing page sign-in sheet shows', () => {
    const landing = readFileSync(join(process.cwd(), 'src/pages/index.tsx'), 'utf8');
    expect(landing).toMatch(/<Dialog\.Description[^>]*>\s*\{t\('landing\.signInBody'\)\}/);
  });
});
