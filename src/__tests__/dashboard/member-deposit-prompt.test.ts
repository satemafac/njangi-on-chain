/**
 * NJA-4940 (re-filed as NJA-4950) — an approved member is never told to pay their security deposit.
 *
 * On this commit the dashboard's circle record (interface Circle,
 * src/pages/dashboard.tsx) carries the circle's deposit AMOUNTS
 * (securityDeposit / securityDepositUsd) but no reading of whether the
 * signed-in member has PAID: `deposit_paid` appears in dashboard.tsx only as a
 * field of the MemberJoinedEvent payload, which is never read into a Circle.
 * The card copy (getCircleMobileSummary) therefore falls through to "Circle is
 * inactive right now. Open details to manage or review it.", and the
 * round-prompt strip (NjangiRoundAlerts) models share-due / your-turn /
 * admin-open-round only and skips every inactive circle before its scan
 * starts. The member's deposit_paid reader lives inline in the contribute page
 * (readDynamicFieldObject on the members table, throwing on a failed read),
 * and the amount + coin that page shows for the deposit comes from
 * useCircleCoinTerms (depositLabel, `unknown` on a failed read).
 *
 * Source-level, like src/__tests__/dashboard/organizer-join-request-prompt.test.ts
 * (NJA-4807): jest runs in node with no .tsx rendering, and the extracted
 * reader / prompt helper the fix introduces does not exist yet. Nothing here
 * touches the network; these tests read files. Behaviour tests (an unpaid
 * member sees "Pay your 0.05 USDC security deposit" linking to
 * /circle/<id>/contribute; a paid member or the organizer sees nothing; an
 * unreadable deposit state or unreadable coin terms keep today's text and
 * never show a prompt built on zero) belong on that helper, with the
 * members-table and asset-policy reads stubbed.
 */
import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';

const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');

/** Comments describe the old behaviour; they must not satisfy the guards. */
const strip = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

const code = (rel: string) => strip(read(rel));

/** Every non-test .ts/.tsx source under a directory, comment-stripped. */
const codeUnder = (rel: string): string[] => {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) {
        if (entry !== '__tests__') walk(full);
      } else if (/\.tsx?$/.test(entry) && !/\.test\.tsx?$/.test(entry)) {
        out.push(strip(readFileSync(full, 'utf8')));
      }
    }
  };
  walk(join(process.cwd(), rel));
  return out;
};

// A reading of the signed-in member's own deposit state, or a prompt built
// from one. `deposit_paid?: boolean` on the MemberJoinedEvent interface is an
// event payload field, not a reading, and does not satisfy this.
const MEMBER_DEPOSIT_STATE =
  /[dD]epositPaid|[dD]epositDue|unpaidDeposit|[dD]epositPrompt|[dD]epositReading|deposit-prompt/;

// The step and the amount, as the request words it: "Pay your 0.05 USDC
// security deposit".
const PAY_DEPOSIT_WORDING = /pay your[^\n]*security deposit/i;

describe('NJA-4940: the dashboard tells an approved member to pay their security deposit', () => {
  const dashboard = code('src/pages/dashboard.tsx');
  const alerts = code('src/components/NjangiRoundAlerts.tsx');
  const contribute = code('src/pages/circle/[id]/contribute/index.tsx');
  const coinTerms = code('src/lib/circle-coin-terms.ts');

  it('anchor: the contribute page reads deposit_paid and the pinned deposit label today, and the card only says "inactive"', () => {
    expect(contribute).toMatch(/deposit_paid/);
    expect(contribute).toContain('useCircleCoinTerms(');
    expect(coinTerms).toContain('depositLabel');
    expect(dashboard).toContain(
      'Circle is inactive right now. Open details to manage or review it.',
    );
  });

  it("the member's circle card is built from a reading of their own deposit state", () => {
    // Fails on this commit: interface Circle holds the circle's deposit
    // amounts and nothing about whether this member paid, and
    // getCircleMobileSummary never consults a deposit before falling through
    // to the "inactive" sentence.
    expect(dashboard).toMatch(MEMBER_DEPOSIT_STATE);
  });

  it('the round-prompt strip has a deposit prompt beside "waiting on your share"', () => {
    // Fails on this commit: NjangiRoundAlerts models share-due / your-turn /
    // admin-open-round, and `if (active === false) continue;` leaves an
    // inactive circle, the only kind still waiting on deposits, unmentioned.
    expect(alerts).toMatch(/deposit/i);
  });

  it('the prompt names the step and the amount ("Pay your ... security deposit")', () => {
    // Fails on this commit: no dashboard-side copy asks for a deposit. The
    // wording may live in dashboard.tsx, NjangiRoundAlerts.tsx, i18n.ts or a
    // helper under src/lib, src/components or src/hooks. The contribute
    // page's own paused-circle sentence is not the dashboard's prompt and is
    // deliberately not scanned.
    const sources = [
      dashboard,
      alerts,
      ...codeUnder('src/lib'),
      ...codeUnder('src/components'),
      ...codeUnder('src/hooks'),
    ];
    expect(sources.some((source) => PAY_DEPOSIT_WORDING.test(source))).toBe(true);
  });
});

describe('NJA-4950: only never-started circles, and the circle\'s own coin reading', () => {
  const dashboard = code('src/pages/dashboard.tsx');
  const prompt = code('src/lib/member-deposit-prompt.ts');
  const coinTerms = code('src/lib/circle-coin-terms.ts');

  it('the deposit reader checks the started state on the circle it reads, with the readCircleStarted rule', () => {
    expect(prompt).toMatch(/circleStartedFromFields\(circleFields\)/);
    expect(prompt).toMatch(/started === 'started'\) return \{ status: 'started' \}/);
  });

  it("the prompt's amount and coin come from the cards' coin reading, read once per circle", () => {
    expect(dashboard).toMatch(
      /memberDepositPromptFor\(\s*circle\.id,\s*circle\.isAdmin,\s*memberDepositReadings\[circle\.id\],\s*coinTermsById\[circle\.id\],?\s*\)/,
    );
    expect(dashboard).toContain('memberDepositPromptsFor(circles, memberDepositReadings, coinTermsById)');
    expect(coinTerms).not.toMatch(/export async function readCircleCoinTerms/);
  });
});
