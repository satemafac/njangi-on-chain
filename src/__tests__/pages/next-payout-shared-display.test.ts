/**
 * NJA-4811 — every place that shows "Next payout" printed the circle object's
 * next_payout_time, which the escrow-round model never advances, so active
 * circles read dates weeks in the past. Each one now shows nextPayoutView
 * (src/lib/next-payout.ts, run as behaviour in
 * src/__tests__/lib/next-payout.test.ts): the dashboard card, phone row and
 * phone sheet, the circle page, the manage page and the WhatsApp /status reply.
 *
 * Source-text assertions because jest runs `testEnvironment: 'node'` with
 * `testMatch: ['**\/__tests__\/**\/*.test.ts']`: no jsdom and `.tsx` is not
 * matched. Same technique as circle-page-own-coin-amounts.test.ts.
 */
import { readFileSync } from 'fs';
import path from 'path';

/** Comments explain the rule; they must not trip it. */
const stripComments = (source: string): string =>
  source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

const read = (rel: string) => stripComments(readFileSync(path.resolve(__dirname, '../..', rel), 'utf8'));

const dashboard = read('pages/dashboard.tsx');
const circlePage = read('pages/circle/[id]/index.tsx');
const managePage = read('pages/circle/[id]/manage/index.tsx');
const statusService = read('services/circle-status.service.ts');

describe('"Next payout" comes from one helper, never next_payout_time', () => {
  it('no page formats nextPayoutTime for display', () => {
    for (const source of [dashboard, circlePage, managePage]) {
      expect(source).not.toMatch(/format\w*\(\s*(?:circle|selectedMobileCircle)\.nextPayoutTime/);
    }
    expect(statusService).not.toMatch(/formatDate\(status\.nextPayoutTime\)/);
  });

  it('no page shows an estimate computed on the device in its place', () => {
    expect(circlePage).not.toMatch(/calculatePotentialNextPayoutDate|estimatedNextPayout/);
    expect(managePage).not.toMatch(/calculatePotentialNextPayoutDate/);
  });

  // The redesigned list has one row per circle and one details sheet: the
  // old desktop card, which printed `{nextPayoutFor(circle).headline}` in its
  // own grid cell, is gone. The row's status line and the sheet still take
  // the line from nextPayoutFor.
  it('the dashboard row and details sheet use nextPayoutView, with rounds read after paint', () => {
    expect(dashboard).toMatch(/useCurrentRounds\(/);
    expect(dashboard).toMatch(/nextPayoutView\(\{/);
    expect(dashboard).toMatch(/nextPayoutFor\(selectedMobileCircle\)\.headline/);
    expect(dashboard).toMatch(/return nextPayoutFor\(circle\)\.headline;/);
  });

  it('the circle page and the manage page use nextPayoutView', () => {
    for (const source of [circlePage, managePage]) {
      expect(source).toMatch(/useCurrentRounds\(/);
      expect(source).toMatch(/nextPayoutView\(\{/);
      expect(source).toMatch(/\{nextPayout\?\.headline\}/);
    }
  });

  it('the WhatsApp /status reply prints the same line', () => {
    expect(statusService).toMatch(/nextPayoutView\(\{/);
    expect(statusService).toMatch(/\$\{formatNextPayoutLine\(status\)\}/);
  });
});
