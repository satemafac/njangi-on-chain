/**
 * The organizer's button on the manage page says "Start circle", and every
 * word around it (the confirmation, the toasts, the reasons it is held and
 * the contract's refusals) says "start", never "activate". Code names such
 * as handleActivateCircle and activate_circle stay as they are; only the
 * words a person reads changed.
 *
 * The confirmation must stay true to the contract: once a circle runs, the
 * organizer can approve new members and change the payout order only while
 * it is paused between laps (abort 58), and abort 22 means fewer than three
 * members, not a missing deposit.
 *
 * No network; source text only.
 */
import { readFileSync } from 'fs';
import path from 'path';
import { extractUserFacingText } from '../../../scripts/lib/copy-guard';
import { getRecoveryDelegateCardCopy } from '@/lib/recovery-ui';

const repoRoot = path.resolve(__dirname, '../../..');
const read = (relative: string) => readFileSync(path.join(repoRoot, relative), 'utf8');

const PAGE = 'src/pages/circle/[id]/manage/index.tsx';
const page = read(PAGE);

/** The visible text of the page: JSX text and string literals, logs left out. */
const visible = extractUserFacingText(PAGE, page)
  .map((segment) => segment.text)
  // Toast ids and on-chain type paths are not words anyone reads.
  .filter((text) => /\s/.test(text.trim()) && !text.includes('::'));

describe('manage page: Start circle wording', () => {
  it('the organizer button reads "Start circle"', () => {
    const button = page.slice(page.indexOf('onClick={handleActivateCircle}'));
    const label = button.slice(button.indexOf('<Check'), button.indexOf('</button>'));
    expect(label).toContain('Start circle');
    expect(label).not.toMatch(/activate/i);
  });

  it('no visible text on the page says activate or activation', () => {
    const offenders = visible.filter((text) => /\bactivat\w*/i.test(text));
    expect(offenders).toEqual([]);
  });

  it('the confirmation names the action Start and keeps the lap rule true', () => {
    const handler = page.slice(page.indexOf('const handleActivateCircle'));
    const modal = handler.slice(handler.indexOf('setConfirmationModal({'), handler.indexOf('onConfirm:'));
    expect(modal).toContain("title: 'Start circle'");
    expect(modal).toContain("confirmText: 'Start circle'");
    expect(modal).toMatch(/New members can join only between laps/);
    expect(modal).toMatch(/payout order can change only between laps/);
  });

  it('the start toasts say start', () => {
    const handler = page.slice(page.indexOf('const handleActivateCircle'));
    expect(handler).toContain("toast.loading('Starting the circle…'");
    expect(handler).toContain('Circle started! Opening the first round now…');
  });

  it("the refusal for fewer than three members does not blame deposits", () => {
    const mapping = page.slice(page.indexOf("functionName === 'activate_circle'"));
    const case22 = mapping.slice(mapping.indexOf('case 22:'), mapping.indexOf('case 54:'));
    expect(case22).toMatch(/at least 3 members/);
    expect(case22).not.toMatch(/deposit/i);
    const handler = page.slice(page.indexOf('const handleActivateCircle'));
    expect(handler).not.toMatch(/errorDetail\.code === 22/);
  });

  it("the round panel's hint on the manage page names the Start circle button", () => {
    // Only the manage page passes showAdminOpenButton, so this hint sits in
    // the round controls, under the box that lists what the circle still needs.
    const PANEL = 'src/components/CycleEscrowPanel.tsx';
    const panel = read(PANEL);
    const hint = panel.slice(panel.indexOf('Start the circle first'));
    expect(hint.slice(0, hint.indexOf('</p>'))).toMatch(
      /<span className="font-semibold">Start circle<\/span> in\s+the Circle Management section below/,
    );
    const panelText = extractUserFacingText(PANEL, panel)
      .map((segment) => segment.text)
      .filter((text) => /\s/.test(text.trim()) && !text.includes('::'));
    expect(panelText.filter((text) => /\bactivat\w*/i.test(text))).toEqual([]);
  });

  it('the delegate picker hint says before you start', () => {
    const copy = getRecoveryDelegateCardCopy({
      circleIsActive: false,
      statusKnown: true,
      autoReleaseEnabled: true,
      delegateStatus: 'none',
      authorityMode: 'member_fallback',
    });
    expect(copy.formHint).toBe('Required before you start: choose a member, not yourself, as your delegate.');
  });
});
