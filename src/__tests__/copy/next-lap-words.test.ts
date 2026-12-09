/**
 * Between laps, the organizer's button is "Start the next lap" (manage page).
 * Every line that tells someone what to do next names that button, never the
 * old "Resume the cycle".
 *
 * Source and behaviour assertions because jest runs `testEnvironment: 'node'`
 * and matches only `.test.ts`.
 */
import { readFileSync } from 'fs';
import path from 'path';
import { moveAbortUserMessage } from '@/lib/user-error-messages';
import { DICTIONARIES } from '@/lib/i18n';
import { completedRoundCopyKey } from '@/lib/cycle-round-progression';

const root = path.resolve(__dirname, '../../..');
const read = (rel: string) => readFileSync(path.join(root, rel), 'utf8');

const manage = read('src/pages/circle/[id]/manage/index.tsx');

/** A Move abort as the node reports it, at a synthetic package address. */
const abortIn = (moduleName: string, code: number) =>
  `MoveAbort(MoveLocation { module: ModuleId { address: 0x1, name: Identifier("${moduleName}") }, function: 1, instruction: 1, function_name: Some("open_round") }, ${code}) in command 0`;

describe('"Start the next lap", wherever the next step is named', () => {
  it('no English line tells anyone to resume the cycle', () => {
    for (const [key, sentence] of Object.entries(DICTIONARIES.en)) {
      expect([key, /resume the cycle/i.test(sentence)]).toEqual([key, false]);
    }
  });

  it('the organizer\'s button is called that', () => {
    expect(manage).toContain("confirmText: 'Start the next lap',");
  });

  it('opening a round while paused between laps (237) names the button', () => {
    expect(moveAbortUserMessage(abortIn('njangi_cycle_escrow', 237))).toBe(
      'This circle is paused between laps. Start the next lap, then open the next round.',
    );
  });

  it.each([
    ['escrow.completed.resumeCycle'],
    ['escrow.completed.resumeCycle.noNumber'],
  ])('the end-of-lap round notice (%s) names the button', (key) => {
    const sentence = DICTIONARIES.en[key];
    expect(sentence).toContain('To continue, the circle admin needs to start the next lap, then open its first round.');
    expect(sentence).not.toMatch(/resume the cycle/i);
  });

  it('the panel shows that notice when a lap ends', () => {
    expect(completedRoundCopyKey('resume-cycle')).toBe('escrow.completed.resumeCycle');
  });
});
