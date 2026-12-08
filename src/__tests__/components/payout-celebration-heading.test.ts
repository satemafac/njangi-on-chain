/**
 * NJA-4877 — the payout card says the member has been paid.
 *
 * PayoutCelebration opens only after a successful collect (the round panel
 * sets it from the claim's digest), yet its heading read "It's your turn.",
 * which on a phone reads as a step still to take. Source-level: jest runs in
 * node without rendering .tsx.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');
const code = (rel: string) =>
  read(rel).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

describe('PayoutCelebration heading', () => {
  const card = code('src/components/PayoutCelebration.tsx');

  it('reads "You\'ve been paid." and no longer "It\'s your turn."', () => {
    expect(card).toMatch(/<Dialog\.Title[^>]*>\s*You&apos;ve been paid\.\s*<\/Dialog\.Title>/);
    expect(card).not.toMatch(/It&apos;s your turn\./);
  });

  it('the round panel opens it only after a collect succeeded', () => {
    const panel = code('src/components/CycleEscrowPanel.tsx');
    expect(panel).toMatch(/open=\{celebration !== null\}/);
    // Set in one place, after a successful claim, with the claim's digest.
    expect(panel.match(/setCelebration\(\{/g)).toHaveLength(1);
    expect(panel).toMatch(/if \(action === 'claim' && [^)]*\) \{\s*setCelebration\(\{\s*digest: result\.digest/);
  });
});
