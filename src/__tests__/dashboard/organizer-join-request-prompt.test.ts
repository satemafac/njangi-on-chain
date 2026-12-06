/**
 * NJA-4807 — the organizer's dashboard never says that anyone asked to join.
 *
 * The pending join-request queue (GET /api/join-requests/pending/[circleId])
 * is read only by the manage page's inline fetchPendingRequests
 * (src/pages/circle/[id]/manage/index.tsx) and by the navbar bell. Neither
 * dashboard surface the organizer looks at reads it: the circle card copy
 * (getCircleMobileSummary: "Waiting for N more members before the circle
 * fills.") is derived from member counts alone, and the round-prompt strip
 * (NjangiRoundAlerts) only knows share-due / your-turn / admin-open-round.
 * So a first-time organizer with two requests waiting is told to wait.
 *
 * Source-level, like src/lib/__tests__/coin-decimals-guards.test.ts: jest
 * runs in node with no .tsx rendering. Behaviour tests (count 2 shows the
 * prompt and the approvals link; none leaves the card unchanged; an
 * unreadable queue leaves the card unchanged and never says "0"; a
 * non-organizer sees nothing) belong on the extracted reader / prompt
 * helper the fix introduces, which does not exist on this commit.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');

/** Comments describe the old behaviour; they must not satisfy the guard. */
const code = (rel: string) =>
  read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');

// Either the route itself or a shared reader/prompt named after the queue.
const PENDING_QUEUE = /join-requests\/pending|pendingJoinRequests|PendingJoinRequests/;

describe('NJA-4807: the organizer dashboard surfaces pending join requests', () => {
  const dashboard = code('src/pages/dashboard.tsx');
  const alerts = code('src/components/NjangiRoundAlerts.tsx');
  const manage = code('src/pages/circle/[id]/manage/index.tsx');

  it('anchor: the manage page reads the queue today, and the card still says to wait', () => {
    expect(manage).toMatch(PENDING_QUEUE);
    expect(dashboard).toContain('before the circle fills.');
  });

  it("the organizer's circle card reads the pending join-request queue", () => {
    // Fails on this commit: dashboard.tsx never touches join requests, so the
    // card can only ever say "Waiting for N more members".
    expect(dashboard).toMatch(PENDING_QUEUE);
  });

  it('the round-prompt strip has a join-request prompt beside the other organizer prompts', () => {
    // Fails on this commit: NjangiRoundAlerts models share-due / your-turn /
    // admin-open-round only and its scan reads nothing but escrow state.
    expect(alerts).toMatch(/join/i);
  });
});
