/**
 * The contribute page's note for a circle that takes no shares used to say
 * "This circle is not active yet" with a deposit or share promise on every
 * inactive circle, a stopped or closed one included. A stopped or closed
 * circle (recovery_state STOPPED or REFUNDED) refuses security deposits
 * (post_security_deposit<T> aborts), so its note promises no payment: it
 * says only that the circle is no longer running.
 *
 * The stop state comes from the CircleConfig the page already loads for the
 * amounts; that read failing is a load error. A config with no readable
 * state is unknown, never "stopped": the note stays the one it was.
 *
 * Source-text assertions because jest runs `testEnvironment: 'node'` with
 * `testMatch: ['**\/__tests__\/**\/*.test.ts']`: no jsdom and `.tsx` is not
 * matched.
 */
import { readFileSync } from 'fs';
import path from 'path';
import { extractUserFacingText } from '../../../scripts/lib/copy-guard';
import { isRecoveryStopped, parseRecoveryStateValue } from '@/lib/circle-recovery-state';

const PAGE_PATH = path.resolve(__dirname, '../../pages/circle/[id]/contribute/index.tsx');
const page = readFileSync(PAGE_PATH, 'utf8');

/** The NotRunningNote component, from its signature to the page component. */
const note = (() => {
  const start = page.indexOf('function NotRunningNote(');
  const end = page.indexOf('export default function ContributeToCircle', start);
  return start >= 0 && end > start ? page.slice(start, end) : '';
})();

/** Its stopped branch: the `if` up to the first return's end. */
const stoppedBranch = (() => {
  const start = note.indexOf('if (circle.stopped === true && !circle.isActive)');
  const end = note.indexOf('}', note.indexOf('return', start));
  return start >= 0 && end > start ? note.slice(start, end) : '';
})();

describe('contribute page: the note for a circle that takes no shares', () => {
  it('finds the note and its stopped branch', () => {
    expect(note).not.toBe('');
    expect(stoppedBranch).not.toBe('');
  });

  it('a stopped or closed circle reads "no longer running", with no payment promised', () => {
    expect(stoppedBranch).toContain('This circle is no longer running');
    expect(stoppedBranch).not.toMatch(/\bpay\b|deposit|share|contribut|start/i);
  });

  it('every copy of the note on the page is this one', () => {
    const uses = page.match(/<NotRunningNote circle=\{circle\} depositPaid=\{userDepositPaid\} \/>/g) ?? [];
    expect(uses).toHaveLength(3);
    // No inline copy of the old note is left beside it.
    expect(page.split('You can still pay your security deposit before the circle starts').length - 1).toBe(1);
    expect(page.split('You can pay your share once the organizer starts the circle.').length - 1).toBe(1);
  });

  it('reads the stop state from the CircleConfig the page loads, with no read of its own', () => {
    expect(page).toMatch(/stopped: isRecoveryStopped\(parseRecoveryStateValue\(circleConfigFields\)\),/);
    expect(page).not.toMatch(/readCircleRecoveryStopped/);
    // That read failing is a load error, never a note that guesses.
    expect(page).toMatch(
      /logSuiReadError\('Contribute - Error fetching CircleConfig fields:', error\);\s*throw error;/,
    );
  });

  it('only a read STOPPED or REFUNDED state counts as stopped', () => {
    expect(isRecoveryStopped(parseRecoveryStateValue({ recovery_state: '2' }))).toBe(true);
    expect(isRecoveryStopped(parseRecoveryStateValue({ recovery_state: 3 }))).toBe(true);
    expect(isRecoveryStopped(parseRecoveryStateValue({ recovery_state: '0' }))).toBe(false);
    expect(isRecoveryStopped(parseRecoveryStateValue({ recovery_state: '1' }))).toBe(false);
    expect(isRecoveryStopped(parseRecoveryStateValue({}))).toBeNull();
    expect(isRecoveryStopped(parseRecoveryStateValue(null))).toBeNull();
  });

  it('the note never says "activate"', () => {
    const text = extractUserFacingText('contribute/index.tsx', note)
      .map((segment) => segment.text)
      .filter((segment) => /\s/.test(segment));
    expect(text).toContain('This circle is no longer running');
    for (const segment of text) expect(segment).not.toMatch(/activat/i);
  });
});
