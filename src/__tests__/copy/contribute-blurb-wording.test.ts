/**
 * NJA-4877 — the contribute page's intro says what a member does there.
 *
 * It read "Review wallet readiness, circle requirements, and the current
 * cycle state before submitting your payment.": a dashboard manual, and
 * "cycle" for what members call a round. It now names the three things a
 * member does on that page, in words that stay true for the round's
 * recipient, who pays no share in their own round.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { DICTIONARIES } from '@/lib/i18n';

describe('contribute.blurb', () => {
  const en = DICTIONARIES.en['contribute.blurb'];
  const fr = DICTIONARIES.fr['contribute.blurb'];

  it('drops the jargon', () => {
    for (const blurb of [en, fr]) {
      expect(blurb).not.toMatch(/cycle|readiness|requirements|exigences|submit|soumettre|zkLogin|escrow|custody|token/i);
    }
  });

  it('names the deposit, the shares and collecting on your turn', () => {
    expect(en).toBe(
      "Pay your security deposit and your shares here, see who has paid this round, and collect the pot when it's your turn.",
    );
    expect(fr).toMatch(/dépôt de garantie/);
    expect(fr).toMatch(/vos parts/);
    expect(fr).toMatch(/récupérez la cagnotte quand c'est votre tour/);
  });

  it("never tells the recipient they owe this round's share", () => {
    // "your shares" (the ones you owe), not "your share for this round".
    expect(en).not.toMatch(/your share (?:for|this) (?:this )?round/i);
    expect(fr).not.toMatch(/votre part (?:de|pour) ce tour/i);
  });

  it('is the text under the contribute page heading', () => {
    const page = readFileSync(join(process.cwd(), 'src/pages/circle/[id]/contribute/index.tsx'), 'utf8');
    expect(page).toContain("{t('contribute.blurb')}");
  });
});
