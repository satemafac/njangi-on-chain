/**
 * NJA-4877 — the recipient reads that they pay nothing and the pot is theirs.
 *
 * On a phone the recipient saw "Your share this round 0.1 USDC", "Whose turn
 * it is · Circle admin" and a "Recipient" payment tag beside the round's
 * amount, and read all three as a share still owed. The round panel's tiles
 * now say "Nothing to pay" with what happens to the pot, "Whose turn it is"
 * names the viewer as "You" and the unnamed organizer as "The organizer", and
 * the payment tag says "Your turn: nothing to pay".
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { DICTIONARIES } from '@/lib/i18n';
import { roundMemberStatusCopy } from '@/lib/round-member-status';
import { shareTileLabel, whoseTurnLabel } from '@/lib/round-panel-labels';

const RECIPIENT = '0xAbC1';
const ADMIN = '0xad01';
const OTHER = '0x0702';

describe('whoseTurnLabel', () => {
  it('names the viewer "You" when it is their turn, whatever the case of the address', () => {
    expect(whoseTurnLabel({ recipient: RECIPIENT, viewer: RECIPIENT.toLowerCase() })).toEqual({ kind: 'you' });
  });

  it('names the organizer in plain words when the app has no name for them', () => {
    expect(
      whoseTurnLabel({ recipient: ADMIN, viewer: OTHER, adminAddress: ADMIN.toUpperCase().replace('0X', '0x') }),
    ).toEqual({ kind: 'organizer' });
  });

  it("uses a member's name when the app has one, the organizer's included", () => {
    expect(
      whoseTurnLabel({ recipient: ADMIN, viewer: OTHER, adminAddress: ADMIN, memberNames: { [ADMIN]: 'Test Organizer' } }),
    ).toEqual({ kind: 'name', name: 'Test Organizer' });
    expect(
      whoseTurnLabel({ recipient: RECIPIENT, viewer: OTHER, memberNames: { [RECIPIENT.toLowerCase()]: 'Test Member' } }),
    ).toEqual({ kind: 'name', name: 'Test Member' });
  });

  it('falls back to the address for anyone else, and to unknown before the round is read', () => {
    expect(whoseTurnLabel({ recipient: RECIPIENT, viewer: OTHER, adminAddress: ADMIN })).toEqual({
      kind: 'address',
      address: RECIPIENT,
    });
    expect(whoseTurnLabel({ recipient: null, viewer: OTHER })).toEqual({ kind: 'unknown' });
  });
});

describe('shareTileLabel', () => {
  it('shows other members their share', () => {
    expect(shareTileLabel({ viewerIsRecipient: false, stage: 'in-progress' })).toEqual({ kind: 'share' });
  });

  it('tells the recipient there is nothing to pay, and what the pot does while it can still come to them', () => {
    expect(shareTileLabel({ viewerIsRecipient: true, stage: 'in-progress' })).toEqual({
      kind: 'nothing-to-pay',
      note: 'pot-once-everyone-pays',
    });
    expect(shareTileLabel({ viewerIsRecipient: true, stage: 'stalled' })).toEqual({
      kind: 'nothing-to-pay',
      note: 'pot-once-everyone-pays',
    });
    expect(shareTileLabel({ viewerIsRecipient: true, stage: 'full-waiting-for-claim' })).toEqual({
      kind: 'nothing-to-pay',
      note: 'pot-ready-to-collect',
    });
  });

  it('promises no pot once it was collected, sent back or left past its window', () => {
    for (const stage of ['completed', 'refunded', 'claim-expired'] as const) {
      expect(shareTileLabel({ viewerIsRecipient: true, stage })).toEqual({ kind: 'nothing-to-pay', note: null });
    }
  });
});

describe('the wording', () => {
  const keys = [
    'escrow.yourShare.nothingToPay',
    'escrow.yourShare.recipientNote.open',
    'escrow.yourShare.recipientNote.full',
    'escrow.whoseTurn.you',
    'escrow.whoseTurn.organizer',
  ];

  it('exists in EN and FR', () => {
    for (const key of keys) {
      expect(DICTIONARIES.en[key]).toBeTruthy();
      expect(DICTIONARIES.fr[key]).toBeTruthy();
    }
    expect(DICTIONARIES.en['escrow.yourShare.nothingToPay']).toBe('Nothing to pay');
    expect(DICTIONARIES.en['escrow.whoseTurn.organizer']).toBe('The organizer');
  });

  // The payout is never sent by itself: the recipient collects it, and an
  // uncollected pot goes back to the members after its window. So the
  // note says the pot is theirs to collect, never that it "comes to" them.
  it('says the recipient collects the pot, never that it comes to them by itself', () => {
    const open = {
      en: DICTIONARIES.en['escrow.yourShare.recipientNote.open'],
      fr: DICTIONARIES.fr['escrow.yourShare.recipientNote.open'],
    };
    expect(open.en).toBe('Once everyone has paid, the pot is yours to collect.');
    expect(open.fr).toBe('Une fois que tout le monde a payé, vous pourrez récupérer la cagnotte.');
    for (const key of ['escrow.yourShare.recipientNote.open', 'escrow.yourShare.recipientNote.full']) {
      expect(DICTIONARIES.en[key]).toMatch(/\bcollect\b/);
      expect(DICTIONARIES.fr[key]).toMatch(/récupérer/);
      expect(DICTIONARIES.en[key]).not.toMatch(/comes to you|sent to you|paid out to you|automatic/i);
      expect(DICTIONARIES.fr[key]).not.toMatch(/vous revient|vous est versée|automatique/i);
    }
  });

  it("the recipient's payment tag says there is nothing to pay", () => {
    const copy = roundMemberStatusCopy('recipient');
    expect(copy.label).not.toBe('Recipient');
    expect(copy.label).toMatch(/nothing to pay/i);
  });

  it('the round panel shows these tiles from the helpers', () => {
    const panel = readFileSync(join(process.cwd(), 'src/components/CycleEscrowPanel.tsx'), 'utf8');
    expect(panel).toMatch(/shareTile\.kind === 'share' \? friendlyAmount : t\('escrow\.yourShare\.nothingToPay'\)/);
    expect(panel).toMatch(/\{t\('escrow\.whoseTurn'\)\}\s*<\/p>\s*<p[^>]*>\s*\{whoseTurnText\}/);
  });
});
