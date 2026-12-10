/**
 * The round panel, read by the people in it:
 * - "Last transaction: 7frw…" printed a raw digest. Gone.
 * - At 0 of 2 paid, the recipient read "That's you — your payout is
 *   waiting." It shows only once the pot is full; before that the share
 *   tile says the pot comes once everyone has paid.
 * - "then click Collect payout": the button is "Collect my payout", and it
 *   is a tap.
 * - The organizer showed as "Circle admin" in the member list and in "The
 *   pot is full. Circle admin can collect…", while "Whose turn it is" said
 *   "The organizer". They have no stored name, so the panel says "The
 *   organizer", and the reader's own row says "You".
 * - Read by the organizer who had just collected: "Circle admin has
 *   collected the payout. The circle admin can open the next round…". It
 *   now says "You collected the payout. You can open the next round…".
 */
import { readFileSync } from 'fs';
import path from 'path';
import { DICTIONARIES, tIn } from '@/lib/i18n';
import type { NextRoundAction } from '@/lib/cycle-round-progression';
import { NEXT_STEP_KEYS, completedRoundSentence } from '@/lib/completed-round-sentence';

const read = (relative: string) => readFileSync(path.resolve(__dirname, '../..', relative), 'utf8');
const panel = read('components/CycleEscrowPanel.tsx');
const manage = read('pages/circle/[id]/manage/index.tsx');

const ACTIONS: NextRoundAction[] = ['open-next-round', 'resume-cycle', 'advance-rotation', 'unknown'];
const en = (key: string, vars?: Record<string, string | number>) => tIn('en', key, vars);
const fr = (key: string, vars?: Record<string, string | number>) => tIn('fr', key, vars);

describe('completedRoundSentence', () => {
  it('the organizer who collected reads "You", twice', () => {
    expect(
      completedRoundSentence(en, {
        action: 'open-next-round',
        roundNo: 2,
        recipientLabel: 'The organizer',
        viewerIsRecipient: true,
        viewerIsOrganizer: true,
      }),
    ).toBe('✓ Round 2 complete. You collected the payout. You can open the next round whenever everyone is ready.');
  });

  it('a member reads the organizer as "The organizer"', () => {
    expect(
      completedRoundSentence(en, {
        action: 'open-next-round',
        roundNo: 2,
        recipientLabel: 'The organizer',
        viewerIsRecipient: false,
        viewerIsOrganizer: false,
      }),
    ).toBe(
      '✓ Round 2 complete. The organizer has collected the payout. The organizer can open the next round whenever everyone is ready.',
    );
  });

  it('the end of a lap tells the organizer to start the next lap', () => {
    const forOrganizer = completedRoundSentence(en, {
      action: 'resume-cycle',
      roundNo: null,
      recipientLabel: 'Member Two',
      viewerIsRecipient: false,
      viewerIsOrganizer: true,
    });
    expect(forOrganizer.startsWith('✓ This round is complete. Member Two has collected the payout. ')).toBe(true);
    expect(forOrganizer).toContain('To continue, start the next lap, then open its first round.');
    expect(forOrganizer).not.toMatch(/resume the cycle/i);
  });

  it('French says "Vous" with the right verb', () => {
    expect(
      completedRoundSentence(fr, {
        action: 'open-next-round',
        roundNo: 2,
        recipientLabel: "L'organisateur",
        viewerIsRecipient: true,
        viewerIsOrganizer: true,
      }),
    ).toBe(
      '✓ Tour 2 terminé. Vous avez récupéré le versement. Vous pouvez ouvrir le prochain tour quand tout le monde est prêt.',
    );
  });

  it('never says "circle admin", in English or French, for any reader', () => {
    for (const translate of [en, fr]) {
      for (const action of ACTIONS) {
        for (const viewerIsRecipient of [true, false]) {
          for (const viewerIsOrganizer of [true, false]) {
            for (const roundNo of [3, null]) {
              const sentence = completedRoundSentence(translate, {
                action,
                roundNo,
                recipientLabel: 'Member One',
                viewerIsRecipient,
                viewerIsOrganizer,
              });
              expect(sentence).not.toMatch(/circle admin|administrateur/i);
              expect(sentence).not.toMatch(/\{\w+\}/);
            }
          }
        }
      }
    }
  });

  it('English and French carry every part', () => {
    const keys = [
      'escrow.done.round',
      'escrow.done.noNumber',
      'escrow.done.collected',
      'escrow.done.youCollected',
      ...ACTIONS.flatMap((action) => [NEXT_STEP_KEYS[action].member, NEXT_STEP_KEYS[action].organizer]),
    ];
    for (const locale of ['en', 'fr'] as const) {
      for (const key of keys) expect(DICTIONARIES[locale][key]).toEqual(expect.any(String));
    }
  });
});

describe('the round panel', () => {
  it('shows no raw transaction digest', () => {
    expect(panel).not.toContain('lastDigest');
    expect(panel).not.toContain('escrow.lastTx');
    for (const dictionary of Object.values(DICTIONARIES)) {
      expect(dictionary['escrow.lastTx']).toBeUndefined();
    }
  });

  it('says "your payout is waiting" only once the pot is full', () => {
    expect(panel).toContain("{isUserRecipient && stage === 'full-waiting-for-claim' ? (");
    expect(panel).not.toMatch(/stage === 'stalled' \|\| stage === 'full-waiting-for-claim'\) \? \(\s*<p className="mt-1 text-xs/);
  });

  it('names the button the recipient taps', () => {
    expect(panel).toContain("then tap{' '}");
    expect(panel).toContain("{t('escrow.action.collect')}</span>{' '}");
    expect(panel).not.toContain('Collect payout</span>');
  });

  it('calls the organizer "The organizer", and the reader "You"', () => {
    expect(panel).toContain("return t('escrow.whoseTurn.organizer');");
    expect(panel).not.toContain("t('escrow.member.circleAdmin')");
    expect(panel).toContain("label: statusViewer && lower === statusViewer ? t('escrow.whoseTurn.you') : nameFor(addr),");
  });

  it('builds the settled-round sentence for its reader where the language has the parts', () => {
    expect(panel).toContain('textLocaleFor(COMPLETED_PARTS_PROBE_KEY, locale) === locale');
    expect(panel).toContain('{completedSentence}');
  });
});

describe('manage', () => {
  it('the between-laps note uses lap words', () => {
    expect(manage).not.toContain('Security deposits stay in place between cycles. Resuming starts the next cycle');
    expect(manage).toContain('Security deposits stay in place between laps. Starting the next lap begins again from the top of');
  });

  it('the rotation warning does not say "Click"', () => {
    expect(manage).not.toContain('Click &quot;Edit Rotation Order&quot;');
    expect(manage).toContain('Use &quot;Edit Rotation Order&quot; to fix this.');
  });
});
