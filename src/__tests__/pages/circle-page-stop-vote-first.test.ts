/**
 * A stop vote that is open, or passed with the circle not stopped yet, must
 * lead the circle page: a walkthrough found the stage saying "Nothing to do:
 * the organizer opens the next round" with the vote far down the page. And a
 * stopped circle must answer "is my security deposit back" first, with the
 * record of the stop under a disclosure.
 *
 * Source pins: the states cannot be produced in jest without the chain.
 */
import { readFileSync } from 'fs';
import path from 'path';
import { STOP_VOTE_ANCHOR } from '@/lib/dashboard-stop-vote';

const root = path.resolve(__dirname, '../..');
const circle = readFileSync(path.join(root, 'pages/circle/[id]/index.tsx'), 'utf8');
const contribute = readFileSync(path.join(root, 'pages/circle/[id]/contribute/index.tsx'), 'utf8');
const card = readFileSync(path.join(root, 'components/recovery/RecoveryProposalCard.tsx'), 'utf8');

describe('a live stop vote leads the circle page', () => {
  it('uses the anchor the home page links to', () => {
    expect(circle).toContain(`const STOP_VOTE_ANCHOR = '${STOP_VOTE_ANCHOR}';`);
    expect(circle).toContain('id={STOP_VOTE_ANCHOR}');
  });

  it('live means open and undecided, or passed and not stopped: never a vote that ran out', () => {
    expect(circle).toContain(
      "const stopVoteOpen = Boolean(recoveryProposal) && recoveryProposalUi?.phase === 'pending' && circleNotStoppedYet;",
    );
    expect(circle).toContain('const stopVotePassed = Boolean(recoveryProposal) && recoveryProposalPassed && circleNotStoppedYet;');
  });

  it('says it to each viewer in plain words', () => {
    expect(circle).toContain("sentence: 'A vote to stop this circle is open. Read what stopping means, then vote.',");
    expect(circle).toContain("? `You voted ${currentUserVote.approved ? 'yes' : 'no'}. ${yesVotesSoFar}`");
    expect(circle).toContain(
      "'The vote passed. Anyone in the circle can now stop it, and stopping sends every security deposit back to the member who paid it.',",
    );
  });

  it('a share that is due or a payout that is ready keeps first place, with the vote said second', () => {
    expect(circle).toMatch(
      /const moneyStepFirst =\s*circle\?\.isActive === true\s*&& !lapDone\s*&& \(viewerRoundStatus === 'due'\s*\|\| \(viewerRoundStatus === 'recipient' && roundStage === 'full-waiting-for-claim'\)\);/,
    );
    expect(circle).toContain(': { ...stopVoteStep, secondary: manageLink };');
  });

  it('the vote section comes before the payout order', () => {
    expect(circle.indexOf('{stopVoteLive ? (\n              <Section\n                id={STOP_VOTE_ANCHOR}')).toBeGreaterThan(-1);
    expect(circle.indexOf('id={STOP_VOTE_ANCHOR}')).toBeLessThan(circle.indexOf('title="Payout order"'));
  });

  it('the vote card no longer prints the internal result wording', () => {
    expect(card).not.toMatch(/resultBannerMessage|closedVoteMessage|deadlineSummary/);
    expect(circle).not.toMatch(/closedVoteMessage|deadlineSummary/);
    expect(card).not.toMatch(/\badmin\b/i);
  });
});

describe('a stopped circle answers the deposit question first', () => {
  it('your deposit, then what happened, then the payout order; the record sits under a disclosure', () => {
    const deposit = circle.indexOf('<Section id="your-deposit" title="Your security deposit">');
    const happened = circle.indexOf('<Section id="what-happened" title="What happened">');
    const order = circle.indexOf('title="Payout order"');
    const details = circle.indexOf('<More summary="Details of the stop">');
    expect(deposit).toBeGreaterThan(-1);
    expect(happened).toBeGreaterThan(deposit);
    expect(order).toBeGreaterThan(happened);
    expect(details).toBeGreaterThan(order);
  });

  it('the claim button keeps its handler; its rule lives in claim-own-refund-visible.ts', () => {
    expect(circle).toContain('const showClaimOwnRefund = claimOwnRefundVisible({');
    expect(circle).toContain('hasStopVote: Boolean(recoveryProposal),');
    expect(circle).toContain("deposit: endedDeposit?.kind ?? null,");
    expect(circle).toMatch(/onClick=\{\(\) => void handleClaimOwnRefund\(\)\}\s*disabled=\{isClaimingOwnRefund\}/);
    expect(circle).toContain("{isClaimingOwnRefund ? 'Sending...' : 'Get my security deposit back'}");
  });

  it('drops the internal words', () => {
    for (const gone of [
      'Members with non-zero refunds processed',
      'Total SUI refund',
      'events have been emitted',
      'RPC response',
      'Recovery completed',
      'Recovery execution in progress',
    ]) {
      expect(circle).not.toContain(gone);
    }
  });
});

describe('the pay page during a vote', () => {
  it('shows one notice that links to the vote, and not "Active"', () => {
    expect(contribute).toContain('stopVote: stopVoteFromConfig(circleConfigFields, userAddress),');
    expect(contribute).toContain('<ButtonLink href={stopVoteHref(id)} tone="quiet" size="sm">');
    expect(contribute).toContain("{liveStopVote.status === 'passed' ? 'Stop vote passed' : 'Stop vote open'}");
  });
});
