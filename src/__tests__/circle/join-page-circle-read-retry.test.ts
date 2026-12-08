/**
 * NJA-4877 (re-walk finding R3): the invite page read the circle once, and
 * twice at mount (two effects), and showed "We couldn't load this circle"
 * on the first refusal; in a browser a shared connection's rate limit is
 * such a refusal. It now loads once per id/account/sign-in state, tries a
 * read that no source answered, was rate limited or failed in transit again
 * after 1 s, 3 s and 6 s, and only then shows the error and "Try again".
 *
 * The page is too large to mount here, so the wiring is checked in source;
 * the rule is unit-tested in src/lib/__tests__/circle-read-retry.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const page = readFileSync(join(process.cwd(), 'src/pages/circle/[id]/join/index.tsx'), 'utf8');

describe('join page circle read', () => {
  it('loads from one effect and from "Try again", not twice at mount', () => {
    expect(page.match(/(?<!void )\bfetchCircleDetails\(\);/g) ?? []).toHaveLength(1);
    expect(page).toMatch(/onClick=\{\(\) => \{\s*void fetchCircleDetails\(\);\s*\}\}/);
  });

  it('tries a retryable failure again after its wait, unless a newer load took over', () => {
    expect(page).toContain("import { CIRCLE_READ_RETRY_WAITS_MS, isRetryableCircleReadFailure } from '@/lib/circle-read-retry';");
    expect(page).toMatch(
      /if \(load !== circleLoad\.current\) return;\s*const wait = CIRCLE_READ_RETRY_WAITS_MS\[attempt\];\s*if \(wait !== undefined && isRetryableCircleReadFailure\(error\)\) \{[\s\S]{0,200}await new Promise\(\(resolve\) => setTimeout\(resolve, wait\)\);\s*if \(load !== circleLoad\.current\) return;\s*await fetchCircleDetails\(\{ attempt: attempt \+ 1, load \}\);\s*return;\s*\}/,
    );
  });

  it('stops a load once the page is left, and never sets state or redirects for a superseded one', () => {
    // Leaving the page supersedes the load, so a retry still waiting can't
    // read again and redirect the user from wherever they went.
    expect(page).toMatch(/useEffect\(\(\) => \(\) => \{\s*circleLoad\.current \+= 1;\s*\}, \[\]\);/);
    // After the circle read, before the membership state and its redirect,
    // and before the final state update.
    expect(page).toMatch(/\{ expectType: circleMoveTypes\(\) \},\s*\);\s*if \(load !== circleLoad\.current\) return;\s*if \(isGoneObjectResponse/);
    expect(page).toMatch(/if \(load !== circleLoad\.current\) return;\s*setIsMember\(isUserMember\);/);
    expect(page).toMatch(/if \(load !== circleLoad\.current\) return;\s*\/\/ --- Final State Update ---/);
  });

  it('keeps the honest error and its toast after the last wait', () => {
    expect(page).toContain("toast.error('Could not load circle information');");
    expect(page).toContain('We couldn&apos;t load this circle just now');
    expect(page).toMatch(/finally \{\s*if \(load === circleLoad\.current\) setLoading\(false\);\s*\}/);
  });
});
