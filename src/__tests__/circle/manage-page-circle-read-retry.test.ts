/**
 * Right after sign-in, the organizer's manage page sometimes said "Couldn't
 * load this circle just now", and "Try again" loaded it at once. The
 * dashboard's reads had just used up the connection's rate limit; in a
 * browser the refusals arrive without CORS headers, so the circle's type
 * layout read failed as "the Move layout of …::Circle could not be read".
 * The page read once and showed its error on the first refusal.
 *
 * It now runs each load attempt through withCircleReadRetries: a read no
 * source answered, rate limited or failed in transit is tried again after
 * 1 s, 3 s and 6 s (the invite page's rule, circle-read-retry.ts), and only
 * then does the page show the same honest error. Synthetic ids only.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { SuiReadError } from '@/lib/sui-read';
import { withCircleReadRetries } from '@/lib/circle-read-retry';

const manage = readFileSync(join(process.cwd(), 'src/pages/circle/[id]/manage/index.tsx'), 'utf8');

/** The failure seen after sign-in: the Circle layout read, refused in transit. */
const layoutRefused = () =>
  new SuiReadError('the Move layout of 0x1::njangi_circles::Circle could not be read', 'unavailable', {
    cause: new Error('[sui-graphql] https://graphql.example/graphql did not answer: Failed to fetch'),
  });

const recordSleeps = () => {
  const waits: number[] = [];
  return { waits, sleep: async (ms: number) => void waits.push(ms) };
};

describe('withCircleReadRetries', () => {
  it('waits out a refused layout read and returns the load', async () => {
    const { waits, sleep } = recordSleeps();
    const read = jest
      .fn()
      .mockRejectedValueOnce(layoutRefused())
      .mockRejectedValueOnce(layoutRefused())
      .mockResolvedValueOnce('loaded');
    await expect(withCircleReadRetries(read, { sleep })).resolves.toBe('loaded');
    expect(read).toHaveBeenCalledTimes(3);
    expect(waits).toEqual([1_000, 3_000]);
  });

  it('gives up after the 6 s wait and throws the last failure', async () => {
    const { waits, sleep } = recordSleeps();
    const last = layoutRefused();
    const read = jest
      .fn()
      .mockRejectedValueOnce(layoutRefused())
      .mockRejectedValueOnce(layoutRefused())
      .mockRejectedValueOnce(layoutRefused())
      .mockRejectedValueOnce(last);
    await expect(withCircleReadRetries(read, { sleep })).rejects.toBe(last);
    expect(read).toHaveBeenCalledTimes(4);
    expect(waits).toEqual([1_000, 3_000, 6_000]);
  });

  it('does not try again what asking again would repeat', async () => {
    for (const final of [
      new SuiReadError('0x2 is not a circle', 'unexpected-type'),
      new Error('The circle was read without its fields'),
    ]) {
      const { waits, sleep } = recordSleeps();
      const read = jest.fn().mockRejectedValue(final);
      await expect(withCircleReadRetries(read, { sleep })).rejects.toBe(final);
      expect(read).toHaveBeenCalledTimes(1);
      expect(waits).toEqual([]);
    }
  });

  it('stops once the page has moved on, without reading again', async () => {
    let current = true;
    const sleep = async () => {
      current = false;
    };
    const read = jest.fn().mockRejectedValue(layoutRefused());
    await expect(withCircleReadRetries(read, { sleep, keepTrying: () => current })).rejects.toBeInstanceOf(SuiReadError);
    expect(read).toHaveBeenCalledTimes(1);
  });
});

describe('manage page circle load', () => {
  it('runs each load attempt through the retries', () => {
    expect(manage).toContain("import { withCircleReadRetries } from '@/lib/circle-read-retry';");
    expect(manage).toContain('const readAndShowCircle = async (): Promise<void> => {');
    expect(manage).toMatch(
      /await withCircleReadRetries\(readAndShowCircle, \{\s*keepTrying: \(\) => generation === circleLoadGeneration\.current,\s*\}\);/,
    );
  });

  it('stops retrying when the page is left or shows another circle', () => {
    expect(manage).toMatch(/useEffect\(\(\) => \(\) => \{\s*circleLoadGeneration\.current \+= 1;\s*\}, \[id\]\);/);
    expect(manage).toMatch(/const generation = circleLoadGeneration\.current;/);
  });

  it('keeps the honest error, its toast and "Try again" after the last wait', () => {
    expect(manage).toMatch(
      /\} catch \(error\) \{\s*\/\/ The page moved on: this load's failure is not this page's\.\s*if \(generation !== circleLoadGeneration\.current\) return;[\s\S]{0,200}setLoadError\(true\);/,
    );
    expect(manage).toContain("toast.error('Could not load circle information');");
    expect(manage).toContain('Couldn&apos;t load this circle just now');
    expect(manage).toContain('The network did not answer when we read this circle.');
  });
});
