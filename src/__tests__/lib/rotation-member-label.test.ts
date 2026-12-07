/**
 * Payout-order editor: members by name, short address underneath (NJA-4813).
 *
 * Mom-test walk W10 (2026-12-05): the editor listed a short address while
 * the approvals list on the same page showed the member's name. The names
 * come from the circle's join requests (member-name-lookup.ts, keyed by
 * lowercase address); a member without one is shown by address alone, never
 * by a made-up name.
 */
import { readMemberName, rotationMemberLabel } from '@/lib/rotation-member-label';

// Synthetic addresses: an organizer with no join request, and two members.
const ORGANIZER = `0x${'a'.repeat(64)}`;
const MEMBER_ONE = `0x${'b'.repeat(60)}1111`;
const MEMBER_TWO = `0x${'c'.repeat(60)}2222`;

// The manage page's shortener (6 … 6).
const shorten = (address: string) => `${address.slice(0, 6)}...${address.slice(-6)}`;

describe('rotationMemberLabel', () => {
  it("shows the member's name with the short address underneath", () => {
    const names = { [MEMBER_ONE]: 'Member One', [MEMBER_TWO]: 'Member Two' };
    expect(rotationMemberLabel(MEMBER_ONE, names, shorten)).toEqual({
      primary: 'Member One',
      secondary: '0xbbbb...bb1111',
    });
    expect(rotationMemberLabel(MEMBER_TWO, names, shorten)).toEqual({
      primary: 'Member Two',
      secondary: '0xcccc...cc2222',
    });
  });

  it('shows the address alone for a member with no name on file (the organizer files no request)', () => {
    const names = { [MEMBER_ONE]: 'Member One' };
    expect(rotationMemberLabel(ORGANIZER, names, shorten)).toEqual({
      primary: '0xaaaa...aaaaaa',
      secondary: null,
    });
  });

  it('shows addresses alone when the names could not be read', () => {
    for (const names of [undefined, null, {}]) {
      expect(rotationMemberLabel(MEMBER_ONE, names, shorten)).toEqual({
        primary: '0xbbbb...bb1111',
        secondary: null,
      });
    }
  });

  it('matches a name keyed by lowercase address whatever the case of the address given', () => {
    const names = { [MEMBER_ONE]: 'Member One' };
    const upper = `0x${MEMBER_ONE.slice(2).toUpperCase()}`;
    expect(rotationMemberLabel(upper, names, shorten).primary).toBe('Member One');
  });

  it('never shows a blank or non-text name: the address stands instead', () => {
    for (const bad of ['', '   ', 42, true, {}, ['Member']]) {
      const names = { [MEMBER_TWO]: bad } as Record<string, unknown>;
      expect(rotationMemberLabel(MEMBER_TWO, names, shorten)).toEqual({
        primary: '0xcccc...cc2222',
        secondary: null,
      });
    }
  });

  it('trims a name', () => {
    expect(rotationMemberLabel(MEMBER_TWO, { [MEMBER_TWO]: '  Member Two ' }, shorten).primary).toBe(
      'Member Two',
    );
  });

  it("never gives one member another member's name", () => {
    const names = { [MEMBER_ONE]: 'Member One' };
    expect(rotationMemberLabel(MEMBER_TWO, names, shorten).primary).toBe('0xcccc...cc2222');
  });
});

describe('readMemberName', () => {
  it('is null for an empty address', () => {
    expect(readMemberName('', { '': 'Someone' })).toBeNull();
  });
});
