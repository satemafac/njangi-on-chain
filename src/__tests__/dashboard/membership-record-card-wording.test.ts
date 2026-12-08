/**
 * NJA-4877 — the older-circles card says, in plain words, what pressing it does.
 *
 * The card shown to accounts whose circles predate membership receipts read
 * "Make these circles load reliably … Claim membership receipts": jargon to
 * a member on a phone, and silent about the fact that pressing it signs a
 * transaction the member pays the network fee for (claimMembership is not
 * sponsored). The behaviour is unchanged; the guards pin the wording.
 *
 * Source-level: jest runs in node without rendering .tsx.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const dashboard = readFileSync(join(process.cwd(), 'src/pages/dashboard.tsx'), 'utf8');

/** The card: from its render condition to the swap section that follows it. */
const card = (() => {
  const start = dashboard.indexOf('{circlesMissingReceipts.length > 0 && (');
  const end = dashboard.indexOf('Hidden when swaps are off', start);
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  return dashboard.slice(start, end);
})();

/** What the member reads: the card without its code comments. */
const visible = card.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

/** The words alone: the card's identifiers (circlesMissingReceipts, …) are code. */
const words = visible.replace(/\b(set)?[cC]irclesMissingReceipts\b|\bclaimMembership\b|\bclaimed\b|\bZkLoginClient\b/g, '');

describe('the older-circles card', () => {
  it('drops the jargon', () => {
    expect(words).not.toMatch(/load reliably/i);
    expect(words).not.toMatch(/receipt/i);
    expect(words).not.toMatch(/\bclaim/i);
    expect(words).not.toMatch(/zkLogin|escrow|custody|token|heartbeat/i);
  });

  it('says what pressing it does and what it costs, truly', () => {
    // One signed transaction, paid from the member's own wallet: the claim
    // goes through the plain signer, never the sponsor.
    expect(visible).toContain('Saving signs one transaction from your account');
    expect(visible).toContain('costs a small network');
    expect(visible).toContain('fee from your wallet');
    expect(visible).toContain('It only adds your own membership record');
  });

  it('keeps the behaviour: the button still mints the member\'s own records', () => {
    expect(visible).toContain('new ZkLoginClient().claimMembership(');
    expect(visible).toMatch(/'Save my membership record'/);
    expect(visible).toMatch(/'Save my membership records'/);
  });

  it('the claim it signs is not sponsored, so the fee sentence stays true', () => {
    const client = readFileSync(join(process.cwd(), 'src/services/zkLoginClient.ts'), 'utf8');
    const start = client.indexOf('async claimMembership(');
    const body = client.slice(start, client.indexOf('\n  async ', start + 1));
    expect(body).toContain('signer.signAndExecute({ transaction: tx })');
    expect(body).not.toMatch(/sponsor/i);
  });
});
