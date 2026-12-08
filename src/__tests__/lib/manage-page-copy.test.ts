/**
 * Manage page header and phone shortcut tiles in plain words (mom-test W7).
 *
 * On a brand-new, healthy circle the top of the manage page read
 * "RECOVERY · Active · Emergency stop controls" and "TOOLS · Token routing ·
 * Advanced admin setup", under a header promising "token routing". The safety
 * tile is now calm when nothing is happening, specific when a stop vote is
 * open or the circle was stopped, and never calm about a status it could not
 * read.
 */
import { readFileSync } from 'fs';
import path from 'path';
import {
  ADVANCED_TILE,
  MANAGE_PAGE_EYEBROW,
  MANAGE_PAGE_INTRO,
  safetyTile,
  type SafetyTileInput,
} from '@/lib/manage-page-copy';

const running: SafetyTileInput = { statusKnown: true, loadError: false, rawState: 0, proposal: null };
const JARGON = /token|routing|custody|escrow|heartbeat|liveness|cycle|admin setup/i;

describe('safetyTile', () => {
  it('is calm on a running circle with no vote', () => {
    expect(safetyTile(running)).toEqual({
      eyebrow: 'Safety',
      title: 'Nothing needs you',
      detail: 'Emergency stop, if ever needed',
    });
  });

  it('says it is checking while the status loads, never "nothing needs you"', () => {
    const tile = safetyTile({ ...running, statusKnown: false, rawState: null });
    expect(tile.title).toBe('Checking…');
  });

  it('says it could not check when the read failed', () => {
    const tile = safetyTile({ ...running, statusKnown: false, loadError: true, rawState: null });
    expect(tile.title).toBe('Couldn’t check');
    expect(tile.title).not.toMatch(/nothing/i);
  });

  it('shows an open stop vote with its tally', () => {
    const tile = safetyTile({
      ...running,
      rawState: 1,
      proposal: { yesVotes: 1, majorityThreshold: 2, phase: 'pending' },
    });
    expect(tile).toEqual({ eyebrow: 'Safety', title: 'Stop vote open', detail: '1 of 2 yes votes' });
  });

  it('shows a passed vote as passed', () => {
    const tile = safetyTile({
      ...running,
      rawState: 1,
      proposal: { yesVotes: 2, majorityThreshold: 2, phase: 'passed' },
    });
    expect(tile.title).toBe('Stop vote passed');
  });

  it('an open vote whose details were not read is still an open vote', () => {
    expect(safetyTile({ ...running, rawState: 1, proposal: null }).title).toBe('Stop vote open');
  });

  it('a failed vote on a running circle needs nothing', () => {
    const tile = safetyTile({
      ...running,
      proposal: { yesVotes: 0, majorityThreshold: 2, phase: 'failed' },
    });
    expect(tile.title).toBe('Nothing needs you');
  });

  it('reports a stopped or refunded circle', () => {
    expect(safetyTile({ ...running, rawState: 2 }).title).toBe('Circle stopped');
    expect(safetyTile({ ...running, rawState: 3 }).title).toBe('Circle stopped');
  });

  it('claims nothing about a state it does not know', () => {
    expect(safetyTile({ ...running, rawState: 9 }).title).not.toMatch(/nothing/i);
  });

  it('uses no jargon in any state', () => {
    const inputs: SafetyTileInput[] = [
      running,
      { ...running, statusKnown: false, rawState: null },
      { ...running, statusKnown: false, loadError: true, rawState: null },
      { ...running, rawState: 1, proposal: { yesVotes: 1, majorityThreshold: 3, phase: 'pending' } },
      { ...running, rawState: 1, proposal: null },
      { ...running, rawState: 2 },
      { ...running, rawState: 3 },
      { ...running, rawState: 7 },
    ];
    for (const input of inputs) {
      const tile = safetyTile(input);
      expect(`${tile.eyebrow} ${tile.title} ${tile.detail}`).not.toMatch(JARGON);
      expect(tile.eyebrow).not.toMatch(/recovery/i);
    }
  });
});

describe('header and advanced tile words', () => {
  it('are plain', () => {
    for (const text of [MANAGE_PAGE_INTRO, MANAGE_PAGE_EYEBROW, ...Object.values(ADVANCED_TILE)]) {
      expect(text).not.toMatch(JARGON);
    }
  });
});

describe('manage page uses them (source text)', () => {
  /** Comments explain the rule; they must not trip it. */
  const stripComments = (source: string): string =>
    source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
  const page = stripComments(
    readFileSync(path.resolve(__dirname, '../../pages/circle/[id]/manage/index.tsx'), 'utf8'),
  );

  it('drops the old header and tile words', () => {
    expect(page).not.toContain('payout flow, and token routing');
    expect(page).not.toContain('Emergency stop controls');
    expect(page).not.toContain('Advanced admin setup');
    expect(page).not.toMatch(/>\s*Token routing\s*</);
    expect(page).not.toContain('Admin Workspace');
  });

  it('renders the helpers', () => {
    expect(page).toMatch(/\{MANAGE_PAGE_INTRO\}/);
    expect(page).toMatch(/safetyTile\(\{/);
    expect(page).toMatch(/\{safetyTileCopy\.title\}/);
    expect(page).toMatch(/\{ADVANCED_TILE\.title\}/);
  });
});
