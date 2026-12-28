/**
 * What the stop screens say comes back.
 *
 * A stop (`execute_recovery<T>`) refunds every recorded security deposit in
 * the circle's one pinned coin. Shares paid into a round that is partly paid
 * are not part of the stop: they come back when that round is cancelled
 * (`cancel_unfinalized_escrow_for_recovery`), which the round panel offers to
 * the members of that round on the contribute page. So no stop screen may
 * promise "tracked contributions" back, short spots promise deposits only,
 * and the manage page's stop-vote dialogs and card use the plain words of the
 * circle page (no onchain/custody/unwind).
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
const CIRCLE = 'src/pages/circle/[id]/index.tsx';
const CONTRIBUTE = 'src/pages/circle/[id]/contribute/index.tsx';

const manage = read(MANAGE);
const circle = read(CIRCLE);
const contribute = read(CONTRIBUTE);
const panel = read('src/components/CycleEscrowPanel.tsx');
const collect = read('src/lib/cycle-escrow-collect.ts');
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
  "Security deposits go back to the members who paid them. Shares in a round that was open but not yet full come back when that round is cancelled, which any member of that round can do from the circle's contribute page. A round that was already full can still be collected by its recipient.";
const STOP_REFUND_CONSTANT = `const STOP_REFUND_LINE =\n  ${JSON.stringify(STOP_REFUND_LINE)};`;

const manageRegions = {
  stopDialogs: between(manage, 'const handleProposeEmergencyStop = () => {', '// The planned close.'),
  // The safety section now sits below the member list: it ends where "More" begins.
  recoveryCard: between(manage, "setManageSectionRef('recovery', element)", '{/* More: details most organizers rarely need */}'),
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

  it('circle page (whole file)', () => {
    expect(visible(CIRCLE, circle).filter((text) => BANNED.test(text))).toEqual([]);
    for (const old of ['tracked funds', 'tracked balances', 'recorded owners', 'Tracked contributions']) {
      expect([old, circle.includes(old)]).toEqual([old, false]);
    }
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
  it('both pages say it in one sentence, wherever a full explanation fits', () => {
    expect(manage).toContain(STOP_REFUND_CONSTANT);
    expect(circle).toContain(STOP_REFUND_CONSTANT);
    // Manage: the card intro, the stop card, and the call-vote and stop dialogs.
    expect(manage.match(/\{STOP_REFUND_LINE\}/g)).toHaveLength(4);
    expect(manageRegions.stopDialogs.match(/\{STOP_REFUND_LINE\}/g)).toHaveLength(2);
    expect(manageRegions.recoveryCard.match(/\{STOP_REFUND_LINE\}/g)).toHaveLength(2);
    // Circle page: "What stopping means" above an open vote, the card that
    // lets any member stop a circle whose vote passed, and the dialog in
    // which a member calls one.
    expect(circle.match(/\{STOP_REFUND_LINE\}/g)).toHaveLength(3);
  });

  it('the sentence states its three facts: deposits back; a partly paid round\'s shares back on cancel, by its members, on the contribute page; a full round still collected by its recipient', () => {
    expect(STOP_REFUND_LINE).toMatch(/^Security deposits go back to the members who paid them\./);
    expect(STOP_REFUND_LINE).toContain('Shares in a round that was open but not yet full come back when that round is cancelled');
    expect(STOP_REFUND_LINE).toContain("which any member of that round can do from the circle's contribute page.");
    expect(STOP_REFUND_LINE).toMatch(/A round that was already full can still be collected by its recipient\.$/);
  });

  it('short spots promise deposits only', () => {
    expect(manage).toContain("success: 'The circle has stopped. Security deposits have been returned.',");
    expect(manage).toContain("? 'Every recorded security deposit has gone back to the member who paid it.'");
    expect(circle).toContain('message: "This stops the circle and sends every security deposit back to the member who paid it. It can\'t be undone.",');
    expect(circle).toContain("toast.success('The circle has stopped. Security deposits have been returned.', { id: toastId });");
    expect(circle).toContain("? 'The circle has stopped, and the security deposits were returned.'");
    for (const short of [
      'The circle has stopped. Security deposits have been returned.',
      'This stops the circle and sends every security deposit back to the member who paid it.',
      'The circle has stopped, and the security deposits were returned.',
      'Every recorded security deposit has gone back to the member who paid it.',
    ]) {
      expect([short, /share|contribution/i.test(short)]).toEqual([short, false]);
    }
  });

  it('the round panel offers that cancel only for a partly paid round, to the members of that round', () => {
    // Stage 'stalled': something paid, the pot not full, and the circle stopped
    // (or the cancel window open). A full pot waits for its recipient instead.
    expect(collect).toMatch(/if \(paidSoFar >= totalRequired && totalRequired > 0\) return 'full-waiting-for-claim';/);
    expect(collect).toMatch(/if \(paidSoFar > 0 && \(cancelWindowOpen\(state, chainNowMs\) === true \|\| circleStopped === true\)\) \{\s*return 'stalled';/);
    expect(collect).toMatch(/return circleStopped === true \? \{ kind: 'cancel-for-recovery' \} : \{ kind: 'cancel' \};/);
    // Offered to the organizer, a contributor, or a member of the round's snapshot.
    const access = between(collect, 'export function resolveExpiredClaimRefundAccess(', '\n}\n');
    expect(access).toMatch(/if \(isAdmin\) return 'offer';/);
    expect(access).toMatch(/if \(includesViewer\(contributors\)\) return 'offer';/);
    expect(access).toMatch(/return includesViewer\(members\) \? 'offer' : 'not-member';/);
    expect(panel).toMatch(/const refundAccess = useMemo\(\s*\(\) =>\s*resolveExpiredClaimRefundAccess\(\{/);
    const stalledCard = between(panel, "{stage === 'stalled' ? (", 'onClick={onCancelStalledRound}');
    expect(stalledCard).toContain("{refundAccess === 'offer' ? (");
    expect(panel).toMatch(/route\.kind === 'cancel-for-recovery'\s*\?\s*buildCancelUnfinalizedEscrowForRecoveryTx\(/);
  });

  it('a full round is never offered the cancel, and its Collect still works after a stop', () => {
    // The panel: a full pot is waiting for its recipient, checked before 'stalled'.
    const stage = between(collect, 'export function resolveEscrowStage(', '\n}\n');
    expect(stage.indexOf("return 'full-waiting-for-claim';")).toBeGreaterThan(0);
    expect(stage.indexOf("return 'full-waiting-for-claim';")).toBeLessThan(stage.indexOf("return 'stalled';"));
    // Collect is `finalize_and_redeem` (escrow only, no circle) chained with
    // `advance_circle_after_claim`, whose checks read the lap and the payout
    // pointer, never whether the circle is running or stopped.
    expect(escrowMove).toMatch(/public fun finalize_and_redeem<T>\(\s*escrow: &mut CycleEscrow<T>,\s*clock: &Clock,/);
    const redeem = moveFn(escrowMove, 'finalize_and_redeem_internal');
    expect(redeem).toMatch(/assert!\(sender == escrow\.snapshot\.recipient, E_NOT_RECIPIENT\);/);
    expect(redeem).not.toMatch(/circle|recovery/);
    const advance = moveFn(escrowMove, 'advance_circle_after_claim');
    expect(advance).toMatch(/assert!\(escrow\.snapshot\.cycle_no == circles::get_current_cycle\(circle\), E_ALREADY_ADVANCED\);/);
    expect(advance).not.toMatch(/is_circle_active|recovery_state|get_recovery_state/);
    // The stop leaves the lap and the payout pointer alone.
    const stop = moveFn(circlesMove, 'stop_internal');
    expect(stop).toMatch(/circle\.paused_after_cycle = false;/);
    expect(stop).not.toMatch(/current_cycle\s*=|current_position\s*=|rotation_order/);
  });

  it('the contribute page shows the round panel whether or not the circle is running', () => {
    expect(contribute).toMatch(/\{!loading && circle && typeof id === 'string' \? \(\s*<CycleEscrowPanel/);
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

  it('shares come back through the round cancel once the circle is stopped', () => {
    const cancel = moveFn(escrowMove, 'cancel_unfinalized_escrow_for_recovery');
    expect(cancel).toMatch(/state == config::recovery_state_stopped\(\)\s*\|\| state == config::recovery_state_refunded\(\)/);
    expect(cancel).toMatch(/cancel_internal\(escrow, clock::timestamp_ms\(clock\), ctx\);/);
    expect(moveFn(escrowMove, 'cancel_internal')).toMatch(/refund_recorded_contributors\(escrow, ctx\)/);
  });

  it('a passed vote lets anyone stop the circle at once (no sender check)', () => {
    const execute = moveFn(circlesMove, 'execute_recovery');
    expect(execute).not.toMatch(/tx_context::sender/);
    expect(execute).toMatch(/config::can_execute_recovery\(&circle\.id, clock\)\s*&& config::is_recovery_proposal_passed\(&circle\.id\)/);
  });
});
