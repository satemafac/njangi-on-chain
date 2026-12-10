/**
 * The contribute page on an ended circle (stopped or closed). The ended
 * card, chips and deposit status were right, but three generic lines still
 * read as if the circle ran:
 * - the intro: "Pay your security deposit and your shares here…";
 * - the wallet card: "Confirm available balance … before you submit a
 *   deposit or contribution.";
 * - the "Payment readiness" label over "Deposit returned".
 * A running circle keeps all three as they were.
 */
import { readFileSync } from 'fs';
import path from 'path';
import { DICTIONARIES } from '@/lib/i18n';

const page = readFileSync(path.resolve(__dirname, '../../pages/circle/[id]/contribute/index.tsx'), 'utf8');

describe('the contribute page on an ended circle', () => {
  it('the intro says the circle has ended, in English and French', () => {
    expect(DICTIONARIES.en['contribute.blurb.ended']).toBe('This circle has ended. Here’s what happened to your money.');
    expect(DICTIONARIES.fr['contribute.blurb.ended']).toBe('Ce cercle est terminé. Voici ce qu’est devenu votre argent.');
    expect(page).toContain("{circleEnded ? (\n                    <p className=\"mt-3 max-w-2xl text-sm leading-6 text-slate-600\" data-testid=\"contribute-blurb-ended\">\n                      {t('contribute.blurb.ended')}");
  });

  it('a running circle keeps its intro', () => {
    expect(page).toContain("{t('contribute.blurb')}");
  });

  it('the wallet card asks to confirm the balance only while the circle runs', () => {
    expect(page).toContain(
      '{!circleEnded ? (\n                        <p className="mt-2 text-sm leading-6 text-slate-500">\n                          Confirm available balance and the connected address before you submit a deposit or contribution.',
    );
  });

  it('the deposit tile is labelled "Your deposit" once the circle has ended', () => {
    expect(page).toContain("{endedCopy ? 'Your deposit' : 'Payment Readiness'}");
    expect(page).not.toContain('<p className={sectionEyebrowClass}>Payment Readiness</p>');
  });
});
