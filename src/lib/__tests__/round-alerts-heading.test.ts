/**
 * NJA-4877 — a deposit prompt no longer sits under "This round's pot".
 *
 * The phone re-walk found "Pay your security deposit" under the strip's
 * "This round's pot" heading for a circle with no round yet. The heading now
 * follows what the strip holds.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { DICTIONARIES } from '@/lib/i18n';
import { roundAlertsHeadingKey } from '@/lib/round-alerts-heading';

const none = { roundAlerts: 0, unreadableRounds: 0, depositPrompts: 0, joinRequestPrompts: 0 };

describe('roundAlertsHeadingKey', () => {
  it('a strip holding only deposit prompts is headed by the deposit, not the pot', () => {
    expect(roundAlertsHeadingKey({ ...none, depositPrompts: 1 })).toBe('escrow.alertsTitle.deposit');
    expect(roundAlertsHeadingKey({ ...none, depositPrompts: 2 })).toBe('escrow.alertsTitle.deposits');
  });

  it('round prompts alone keep "This round\'s pot", as does a strip still checking', () => {
    expect(roundAlertsHeadingKey({ ...none, roundAlerts: 2 })).toBe('escrow.sectionTitle');
    expect(roundAlertsHeadingKey({ ...none, unreadableRounds: 1 })).toBe('escrow.sectionTitle');
    expect(roundAlertsHeadingKey(none)).toBe('escrow.sectionTitle');
  });

  it('a mix, or join requests, read as next steps', () => {
    expect(roundAlertsHeadingKey({ ...none, roundAlerts: 1, depositPrompts: 1 })).toBe('escrow.alertsTitle.nextSteps');
    expect(roundAlertsHeadingKey({ ...none, unreadableRounds: 1, depositPrompts: 1 })).toBe('escrow.alertsTitle.nextSteps');
    expect(roundAlertsHeadingKey({ ...none, joinRequestPrompts: 1 })).toBe('escrow.alertsTitle.nextSteps');
    expect(roundAlertsHeadingKey({ ...none, depositPrompts: 1, joinRequestPrompts: 1 })).toBe('escrow.alertsTitle.nextSteps');
  });

  it('every heading it picks has EN and FR wording, and the deposit ones name the deposit', () => {
    const keys = [
      'escrow.alertsTitle.deposit',
      'escrow.alertsTitle.deposits',
      'escrow.alertsTitle.nextSteps',
    ];
    for (const key of keys) {
      expect(DICTIONARIES.en[key]).toBeTruthy();
      expect(DICTIONARIES.fr[key]).toBeTruthy();
    }
    expect(DICTIONARIES.en['escrow.alertsTitle.deposit']).toMatch(/security deposit/i);
    expect(DICTIONARIES.fr['escrow.alertsTitle.deposit']).toMatch(/dépôt de garantie/i);
  });

  it('the strip takes its heading from it', () => {
    const alerts = readFileSync(join(process.cwd(), 'src/components/NjangiRoundAlerts.tsx'), 'utf8');
    expect(alerts).toMatch(/t\(\s*roundAlertsHeadingKey\(\{/);
    expect(alerts).toMatch(/depositPrompts: depositPrompts\.length/);
    expect(alerts).not.toMatch(/<h2[^>]*>\s*\{t\('escrow\.sectionTitle'\)\}/);
  });
});
