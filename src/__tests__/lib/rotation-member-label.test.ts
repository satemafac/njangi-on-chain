/**
 * Payout-order editor: members by name, short address underneath (NJA-4813).
 *
 * Mom-test walk W10 (2026-12-05): the editor listed "0x1f8d…ba897b" while the
 * approvals list on the same page showed "Njangi On-Chain" / "Anu Family".
 * The names come from the circle's join requests (member-name-lookup.ts,
 * keyed by lowercase address); a member without one is shown by address
 * alone, never by a made-up name.
 */
import { readMemberName, rotationMemberLabel } from '@/lib/rotation-member-label';

// Mom Test 1205's members, in their on-chain payout order.
const ORGANIZER = '0xe833deaa9c038ac2edd397323ed5dbde1e622aadfd0d526332a214a31f9de17d';
const MEMBER_1 = '0x1f8d4bdfa384503b0901c73c9925c5b29dad510766542a30dc3b6904ddba897b';
const MEMBER_2 = '0xdf98684462fb5b3e85dffcc34fda108b7c34e7da37ab88f0ae3a530ef804a97d';

// The manage page's shortener (6 … 6).
const shorten = (address: string) => `${address.slice(0, 6)}...${address.slice(-6)}`;

describe('rotationMemberLabel', () => {
  it("shows the member's name with the short address underneath", () => {
    const names = { [MEMBER_1]: 'Njangi On-Chain', [MEMBER_2]: 'Anu Family' };
    expect(rotationMemberLabel(MEMBER_1, names, shorten)).toEqual({
      primary: 'Njangi On-Chain',
      secondary: '0x1f8d...ba897b',
    });
    expect(rotationMemberLabel(MEMBER_2, names, shorten)).toEqual({
      primary: 'Anu Family',
      secondary: '0xdf98...04a97d',
    });
  });

  it('shows the address alone for a member with no name on file (the organizer files no request)', () => {
    const names = { [MEMBER_1]: 'Njangi On-Chain' };
    expect(rotationMemberLabel(ORGANIZER, names, shorten)).toEqual({
      primary: '0xe833...9de17d',
      secondary: null,
    });
  });

  it('shows addresses alone when the names could not be read', () => {
    for (const names of [undefined, null, {}]) {
      expect(rotationMemberLabel(MEMBER_1, names, shorten)).toEqual({
        primary: '0x1f8d...ba897b',
        secondary: null,
      });
    }
  });

  it('matches a name keyed by lowercase address whatever the case of the address given', () => {
    const names = { [MEMBER_1]: 'Njangi On-Chain' };
    const upper = `0x${MEMBER_1.slice(2).toUpperCase()}`;
    expect(rotationMemberLabel(upper, names, shorten).primary).toBe('Njangi On-Chain');
  });

  it('never shows a blank or non-text name: the address stands instead', () => {
    for (const bad of ['', '   ', 42, true, {}, ['Anu']]) {
      const names = { [MEMBER_2]: bad } as Record<string, unknown>;
      expect(rotationMemberLabel(MEMBER_2, names, shorten)).toEqual({
        primary: '0xdf98...04a97d',
        secondary: null,
      });
    }
  });

  it('trims a name', () => {
    expect(rotationMemberLabel(MEMBER_2, { [MEMBER_2]: '  Anu Family ' }, shorten).primary).toBe(
      'Anu Family',
    );
  });

  it("never gives one member another member's name", () => {
    const names = { [MEMBER_1]: 'Njangi On-Chain' };
    expect(rotationMemberLabel(MEMBER_2, names, shorten).primary).toBe('0xdf98...04a97d');
  });
});

describe('readMemberName', () => {
  it('is null for an empty address', () => {
    expect(readMemberName('', { '': 'Someone' })).toBeNull();
  });
});
