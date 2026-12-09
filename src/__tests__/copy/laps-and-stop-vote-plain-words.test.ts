/**
 * Plain words between laps and in the stop vote.
 *
 * Between laps: the organizer's button is "Start the next lap", and the
 * manage, contribute and round panel copy says "lap" where it numbers laps
 * (`current_cycle` counts laps; see round-number.ts). In the stop vote: the
 * circle page's card and the manage page's abort messages say "stop vote"
 * and describe what the contract does, without onchain/custody/unwind words.
 *
 * Each surface is checked two ways: no banned word in its visible text, and
 * the Move rules the new sentences state still hold in the Move source.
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
const CONTRIBUTE = 'src/pages/circle/[id]/contribute/index.tsx';
const CIRCLE = 'src/pages/circle/[id]/index.tsx';
const PANEL = 'src/components/CycleEscrowPanel.tsx';

const manage = read(MANAGE);
const contribute = read(CONTRIBUTE);
const circle = read(CIRCLE);
const panel = read(PANEL);
const circlesMove = read('move/sources/njangi_circles.move');

const between = (text: string, from: string, to: string): string => {
  const start = text.indexOf(from);
  const end = text.indexOf(to, start + from.length);
  return start >= 0 && end > start ? text.slice(start, end) : '';
};

const visible = (file: string, source: string): string[] =>
  extractUserFacingText(file, source).map((segment) => segment.text);

const BANNED = /onchain|on-chain|custody|unwind|Resume Cycle/i;

/** The Move body of `fun <name>(`, up to the next top-level `fun`. */
const moveFn = (name: string): string => {
  const start = circlesMove.search(new RegExp(`fun ${name}(<[^>]*>)?\\(`));
  if (start < 0) return '';
  const rest = circlesMove.slice(start + 1);
  const next = rest.search(/\n    (?:public )?(?:entry )?fun /);
  return next < 0 ? circlesMove.slice(start) : circlesMove.slice(start, start + 1 + next);
};

// The changed regions of the two pages that keep other, unrelated copy.
const manageRegions = {
  abortMap: between(manage, "functionName === 'propose_emergency_stop'", '// Fallback for other known codes'),
  pausedBanner: between(manage, '{/* Add the paused status banner */}', 'onClick={() => void handleCompleteCircle()}'),
  resumeHandler: between(manage, 'const handleResumeCycle = async', '\n  };\n'),
  closeDialog: between(manage, "title: 'Close the circle',", 'onConfirm: async'),
  memberStatus: between(manage, 'if (currentRecipient === member.address) {', "label: member.depositPaid ? 'Out of rotation'"),
};
const contributeRegions = {
  note: between(contribute, 'function NotRunningNote(', 'export default function ContributeToCircle'),
  pausedPanel: between(contribute, '>Between laps</p>', '{/* Show message if user is current recipient'),
};

describe('no onchain/custody/unwind/Resume Cycle words on the changed surfaces', () => {
  it('finds every region', () => {
    for (const [name, region] of Object.entries({ ...manageRegions, ...contributeRegions })) {
      expect([name, region.length > 0]).toEqual([name, true]);
    }
  });

  const surfaces: Array<[string, string, string]> = [
    ['circle page (whole file)', CIRCLE, circle],
    ['round panel (whole file)', PANEL, panel],
    ...Object.entries(manageRegions).map(([name, region]): [string, string, string] => [`manage: ${name}`, MANAGE, region]),
    ...Object.entries(contributeRegions).map(([name, region]): [string, string, string] => [`contribute: ${name}`, CONTRIBUTE, region]),
  ];
  it.each(surfaces)('%s', (_name, file, source) => {
    const hits = visible(file, source).filter((text) => BANNED.test(text));
    expect(hits).toEqual([]);
  });

  it('the contribute toasts for a paused circle use the same words', () => {
    expect(contribute).toContain("toast.error(\"Shares can't be paid between laps. The organizer starts the next lap.\");");
    expect(contribute).toContain("toast.success('Paused between laps: everyone has been paid once.', { id: 'refresh-status' });");
    expect(contribute).not.toMatch(/resume the cycle|Paused After Cycle|paused after cycle completion/);
  });
});

describe('between laps: "Start the next lap"', () => {
  it('the button, its dialog and toasts say it', () => {
    expect(manageRegions.pausedBanner).toMatch(/<CheckCircle className="mr-2 h-4 w-4" \/>\s*Start the next lap\s*<\/button>/);
    expect(manageRegions.pausedBanner).toContain("title: 'Start the next lap',");
    expect(manageRegions.pausedBanner).toContain("confirmText: 'Start the next lap',");
    expect(manageRegions.pausedBanner).toContain('<p className="mb-2">Start the next lap now?</p>');
    expect(manageRegions.resumeHandler).toContain("toast.loading('Starting the next lap…', { id: toastId });");
    expect(manageRegions.resumeHandler).toContain("toast.success('The next lap has started.', { id: toastId });");
    expect(manageRegions.resumeHandler).toContain("toast.error(\"Couldn't start the next lap.\", { id: toastId });");
  });

  it('every pointer to the button uses its name', () => {
    expect(manageRegions.closeDialog).toContain('If the group wants another lap instead, choose Start the next lap.');
    expect(manage).toContain('After you finish editing, choose Start the next lap to begin it with the new order.');
    // The button sits in the paused banner, above the round panel.
    expect(panel).toMatch(/Use <span className="font-semibold">Start the next lap<\/span> above,\s*then open its first round here\./);
    expect(manage.indexOf('{/* Add the paused status banner */}')).toBeLessThan(manage.indexOf('{/* Round Controls'));
  });

  it('the dialog keeps its deposit sentences as they were', () => {
    expect(manageRegions.pausedBanner).toContain(
      'Security deposits stay in place, so members are not asked to pay them again; only members admitted while the circle was paused still owe theirs.',
    );
  });

  it('resume_cycle: organizer only, a running circle paused at the end of a lap; the pointer goes to the first seat and the lap count moves on', () => {
    const resume = moveFn('resume_cycle');
    expect(resume).toMatch(/assert!\(tx_context::sender\(ctx\) == circle\.admin, 7\);/);
    expect(resume).toMatch(/assert!\(circle\.is_active, 54\);/);
    expect(resume).toMatch(/assert!\(circle\.paused_after_cycle, 57\);/);
    expect(resume).toMatch(/circle\.current_position = 0;/);
    expect(resume).toMatch(/circle\.current_cycle = circle\.current_cycle \+ 1;/);
  });

  it('the paused banner and panel number the lap', () => {
    expect(manageRegions.pausedBanner).toContain(
      'Every member has collected once in lap {circle.currentCycle}, so the circle is paused. As the organizer, you can:',
    );
    expect(contributeRegions.pausedPanel).toContain(
      'Every member has collected once in lap {currentCycle}, so the circle is paused. Shares can&apos;t be paid until the organizer starts the next lap.',
    );
  });

  it('numbered labels on the manage page say "lap"', () => {
    expect(manageRegions.memberStatus).toContain('`Recipient this round, in lap ${contributionStatus.currentCycle}.`');
    expect(manageRegions.memberStatus).toContain('`Contribution recorded in lap ${contributionStatus.currentCycle}.`');
    expect(manageRegions.memberStatus).toContain('`Still expected to contribute in lap ${contributionStatus.currentCycle}.`');
    expect(manage).toContain('Contribution Progress (Lap {contributionStatus.currentCycle})');
    expect(manage).toContain('`Receiving payout (lap ${contributionStatus.currentCycle})`');
    expect(manage).toContain('`Contribution made in lap ${contributionStatus.currentCycle}`');
    expect(manage).toContain('`Contribution pending in lap ${contributionStatus.currentCycle}`');
    expect(manage).not.toMatch(/>\s*Cycle \{|\(Cycle \{|\(Cycle \$\{|for cycle \$\{|in cycle \$\{|Current cycle \$\{/);
  });

  it('the contribute note says what each branch is', () => {
    expect(contributeRegions.note).toContain(
      '{!circle.isActive ? "This circle hasn\'t started yet" : "Everyone has been paid once"}',
    );
    expect(contributeRegions.note).toContain('? "There\'s nothing to pay until the organizer starts the next lap."');
    expect(contributeRegions.note).not.toMatch(/not active yet|paused after cycle|resume the cycle/);
  });
});

describe('the stop vote', () => {
  it('the card and dialogs say "stop vote" and "Stop the circle"', () => {
    expect(circle).toContain("title: `Vote ${yesVote ? 'yes' : 'no'} in the stop vote?`,");
    expect(circle).toContain("message: `You're voting ${yesVote ? 'yes' : 'no'} on stopping this circle. You can't change your vote afterwards.`,");
    expect(circle).toContain("title: 'Stop the circle now?',");
    expect(circle).toContain("confirmText: 'Stop the circle',");
    expect(circle).toContain("{isExecutingRecovery ? 'Stopping…' : 'Stop the circle'}");
    expect(circle).toContain("? 'A stop vote is open in this circle. Each member who was active when it was called can vote yes or no, once.'");
    expect(circle).toContain("? 'The stop vote passed. Any member can now stop the circle and start the refunds.'");
    expect(circle).toContain("? 'The stop vote passed. Any member, not only the organizer, can stop the circle below.'");
    expect(circle).toContain("{recoveryExecutionCompleted ? 'Finished' : 'Still in progress'}");
    for (const old of [
      'emergency recovery path finished onchain',
      'unwind events emitted from custody',
      'stop-and-refund',
      'irreversible onchain vote',
      'halt and unwind funds',
      'custody wallet to resolve',
      'Execution finalized onchain',
      'Awaiting completion signal',
      'Execute emergency stop',
    ]) {
      expect([old, circle.includes(old)]).toEqual([old, false]);
    }
  });

  it('the return clauses promise the security deposits, and shares only where the full sentence fits', () => {
    expect(circle).toContain('message: "This stops the circle and sends every security deposit back to the member who paid it. It can\'t be undone.",');
    expect(circle).toContain("toast.success('The circle has stopped. Security deposits have been returned.', { id: toastId });");
    expect(circle).toContain("? 'The circle has stopped, and the security deposits were returned.'");
    expect(circle).toMatch(/It doesn&apos;t wait for the\s+organizer\. \{STOP_REFUND_LINE\}/);
  });

  it('only the organizer calls a stop vote (abort 7)', () => {
    expect(moveFn('propose_emergency_stop')).toMatch(/assert!\(sender == circle\.admin, ENotAdmin\);/);
    expect(circlesMove).toMatch(/const ENotAdmin: u64 = 7;/);
    expect(manageRegions.abortMap).toContain("case 7: return { code, message: 'Only the organizer can call a stop vote.' };");
  });

  it('voters are the members active when the vote was called; one vote each, never changed (63, 64)', () => {
    const propose = moveFn('propose_emergency_stop');
    expect(propose).toMatch(/let eligible_voters = snapshot_recovery_voters\(circle\);/);
    expect(moveFn('is_recovery_snapshot_eligible')).toMatch(
      /members::get_status\(member\) == core::member_status_active\(\)\s*&& option::is_none\(&members::get_suspension_end_time\(member\)\)/,
    );
    const vote = moveFn('vote_emergency_stop');
    expect(vote).toMatch(/assert!\(config::has_recovery_eligible_voter\(&circle\.id, sender\), ERecoveryVoteNotEligible\);/);
    expect(vote).toMatch(/assert!\(!config::has_recovery_vote_from\(&circle\.id, sender\), ERecoveryVoteAlreadyCast\);/);
    expect(circlesMove).toMatch(/const ERecoveryVoteNotEligible: u64 = 63;/);
    expect(circlesMove).toMatch(/const ERecoveryVoteAlreadyCast: u64 = 64;/);
    expect(manageRegions.abortMap).toContain(
      "case 63: return { code, message: \"This account can't vote in this stop vote. Only members who were active when it was called can vote.\" };",
    );
    expect(manageRegions.abortMap).toContain(
      "case 64: return { code, message: \"You've already voted in this stop vote, and a vote can't be changed.\" };",
    );
  });

  it('a vote passes with a majority of those voters, n/2 + 1', () => {
    expect(moveFn('recovery_majority_threshold')).toMatch(/\(member_count \/ 2\) \+ 1/);
  });

  it('once it passes, any member can stop the circle: stop_for_recovery checks no sender', () => {
    const stop = moveFn('stop_for_recovery');
    expect(stop).toMatch(/config::is_recovery_proposal_passed\(&circle\.id\)/);
    expect(stop).not.toMatch(/tx_context::sender|circle\.admin/);
  });

  it('an expired vote can be called again only by the organizer (65); a passed vote takes no more votes (66)', () => {
    const vote = moveFn('vote_emergency_stop');
    expect(vote).toMatch(/abort ERecoveryProposalExpired/);
    expect(vote).toMatch(/assert!\(!config::is_recovery_proposal_passed\(&circle\.id\), ERecoveryVotingClosed\);/);
    expect(circlesMove).toMatch(/const ERecoveryProposalExpired: u64 = 65;/);
    expect(circlesMove).toMatch(/const ERecoveryVotingClosed: u64 = 66;/);
    expect(manageRegions.abortMap).toContain("case 65: return { code, message: 'This stop vote ran out of time. The organizer can call a new one.' };");
    expect(manageRegions.abortMap).toContain("case 66: return { code, message: 'This stop vote has already passed, so voting is closed.' };");
  });
});
