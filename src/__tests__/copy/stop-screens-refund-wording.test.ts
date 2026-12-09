/**
 * What the stop screens say comes back.
 *
 * A stop (`execute_recovery<T>`) refunds every recorded security deposit in
 * the circle's one pinned coin. Shares paid into a round that was still open
 * are not part of the stop: they come back when that round is cancelled
 * (`cancel_unfinalized_escrow_for_recovery`). So no stop screen may promise
 * "tracked contributions" back, and the manage page's stop-vote dialogs and
 * card use the plain words of the circle page (no onchain/custody/unwind).
 *
 * Each claim is checked against the Move source as well as the page.
 *
 * Source-text assertions because jest runs `testEnvironment: 'node'` and
 * matches only `.test.ts`: no jsdom, and `.tsx` files are not tests.
 */
import { readFileSync } from 'fs';
import path from 'path';
import { extractUserFacingText } from '../../../scripts/lib/copy-guard';

const root = path.resolve(__dirname, '../../..');
const read = (rel: string) => readFileSync(path.join(root, rel), 'utf8');

const MANAGE = 'src/pages/circle/[id]/manage/index.tsx';

const manage = read(MANAGE);
const circlesMove = read('move/sources/njangi_circles.move');
const escrowMove = read('move/sources/njangi_cycle_escrow.move');

const between = (text: string, from: string, to: string): string => {
  const start = text.indexOf(from);
  const end = text.indexOf(to, start + from.length);
  return start >= 0 && end > start ? text.slice(start, end) : '';
};

const visible = (file: string, source: string): string[] =>
  extractUserFacingText(file, source).map((segment) => segment.text);

const BANNED = /tracked contributions|return every tracked|onchain|on-chain|custody|unwind/i;

/** The Move body of `fun <name>(`, up to the next top-level `fun`. */
const moveFn = (source: string, name: string): string => {
  const start = source.search(new RegExp(`fun ${name}(<[^>]*>)?\\(`));
  if (start < 0) return '';
  const rest = source.slice(start + 1);
  const next = rest.search(/\n    (?:public )?(?:entry )?fun /);
  return next < 0 ? source.slice(start) : source.slice(start, start + 1 + next);
};

const STOP_REFUND_LINE =
  'Security deposits go back to the members who paid them. Shares paid into a round that was still open come back when that round is cancelled, which anyone can do from the round panel.';

const manageRegions = {
  stopDialogs: between(manage, 'const handleProposeEmergencyStop = () => {', '// The planned close.'),
  recoveryCard: between(manage, "setManageSectionRef('recovery', element)", "setManageSectionRef('members', element)"),
};

describe('no stop screen overstates the refund or uses onchain/custody/unwind words', () => {
  it('finds every region', () => {
    for (const [name, region] of Object.entries(manageRegions)) {
      expect([name, region.length > 0]).toEqual([name, true]);
    }
  });

  it.each(Object.entries(manageRegions))('manage page, %s', (name, region) => {
    const hits = visible(MANAGE, region).filter((text) => BANNED.test(text));
    expect([name, hits]).toEqual([name, []]);
  });

  it('the old manage-page stop words are gone from the stop dialogs and card', () => {
    const stopScreens = manageRegions.stopDialogs + manageRegions.recoveryCard;
    for (const old of [
      'Propose Emergency Stop',
      'from the custody wallet',
      'recorded onchain',
      'Execute Emergency Stop',
      'This is irreversible',
      'terminal recovery',
      'submit their own onchain vote',
      'halt the circle',
      'custody wallet to resolve',
      'Execution finalized onchain',
      'unwind finishes',
      'return every tracked contribution',
      'the money it holds returned',
      'Emergency recovery executed.',
      'terminal recovery state',
      'Custody wallet information',
    ]) {
      expect([old, stopScreens.includes(old)]).toEqual([old, false]);
    }
  });
});

describe('what the stop gives back', () => {
  it('the manage page says it once, in the founder\'s sentence, wherever a full explanation fits', () => {
    expect(manage).toContain(`const STOP_REFUND_LINE =\n  '${STOP_REFUND_LINE}';`);
    // The card intro, the stop card, and the call-vote and stop dialogs.
    expect(manage.match(/\{STOP_REFUND_LINE\}/g)).toHaveLength(4);
    expect(manageRegions.stopDialogs.match(/\{STOP_REFUND_LINE\}/g)).toHaveLength(2);
    expect(manageRegions.recoveryCard.match(/\{STOP_REFUND_LINE\}/g)).toHaveLength(2);
  });

  it('short spots promise deposits only', () => {
    expect(manage).toContain("success: 'The circle has stopped. Security deposits have been returned.',");
    expect(manage).toContain("? 'Every recorded security deposit has gone back to the member who paid it.'");
  });

  it('the stop refunds recorded deposits in the coin it is called with, in the same transaction', () => {
    const execute = moveFn(circlesMove, 'execute_recovery');
    expect(execute).toMatch(/stop_internal\(circle, false, RECOVERY_TRIGGER_ROLE_VOTE_EXECUTION, clock, ctx\);\s*refund_asset_internal<CoinType>\(circle, wallet, clock, ctx\);/);
    const refund = moveFn(circlesMove, 'refund_asset_internal');
    expect(refund).toMatch(/let depositors = depositors_of\(circle, asset\);/);
    expect(refund).toMatch(/let amount = refund_member_deposit<T>\(circle, wallet, member, clock, ctx\);/);
    // REFUNDED (rawState 3) only once every pinned coin's deposits are back.
    expect(refund).toMatch(/&& all_pinned_assets_refunded\(circle\)\s*\)\s*\{\s*config::mark_recovery_refunded/);
    expect(moveFn(circlesMove, 'all_pinned_assets_refunded')).toMatch(/if \(total_member_deposits\(circle, asset\) > 0\) \{\s*return false/);
  });

  it('a circle pins one coin, so the one-coin stop returns every deposit', () => {
    // Creating a circle and converting an older one both pin a one-entry
    // list, and nothing borrows the policy mutably to add to it.
    expect(moveFn(circlesMove, 'pin_asset_policy')).toMatch(/assets: vector\[terms\],/);
    expect(circlesMove.match(/\bpin_asset_policy\(/g)).toHaveLength(3);
    expect(moveFn(circlesMove, 'create_circle_with_asset')).toMatch(/pin_asset_policy\(&mut circle, terms,/);
    expect(moveFn(circlesMove, 'adopt_asset_policy')).toMatch(/pin_asset_policy\(circle, terms,/);
    expect(circlesMove).not.toMatch(/borrow_mut<AssetPolicyKey/);
    expect(circlesMove).not.toMatch(/vector::push_back\(&mut [a-z_.]*assets,/);
  });

  it('shares in a round still open come back through the round cancel, which takes no sender', () => {
    const cancel = moveFn(escrowMove, 'cancel_unfinalized_escrow_for_recovery');
    expect(cancel).toMatch(/state == config::recovery_state_stopped\(\)\s*\|\| state == config::recovery_state_refunded\(\)/);
    expect(cancel).toMatch(/cancel_internal\(escrow, clock::timestamp_ms\(clock\), ctx\);/);
    expect(cancel).not.toMatch(/tx_context::sender/);
    expect(moveFn(escrowMove, 'cancel_internal')).toMatch(/refund_recorded_contributors\(escrow, ctx\)/);
  });

  it('a passed vote lets anyone stop the circle at once (no sender check)', () => {
    const execute = moveFn(circlesMove, 'execute_recovery');
    expect(execute).not.toMatch(/tx_context::sender/);
    expect(execute).toMatch(/config::can_execute_recovery\(&circle\.id, clock\)\s*&& config::is_recovery_proposal_passed\(&circle\.id\)/);
  });
});
