/**
 * One letter per member on every ring of a circle. The organizer's seat read
 * "S" on the manage page (their sign-in name) and "T" on the pay page ("The
 * organizer") for the same reader, the same day (2026-12-29).
 */
import { readFileSync } from 'fs';
import path from 'path';
import { seatName } from '@/lib/seat-name';

const ORGANIZER = `0x${'a'.repeat(64)}`;
const MEMBER = `0x${'b'.repeat(64)}`;
const UNNAMED = `0x${'c'.repeat(64)}`;
const memberNames = { [MEMBER]: 'Member One' };

const seat = (address: string, viewerAddress: string | null, viewerName?: string | null) =>
  seatName(address, { memberNames, organizerAddress: ORGANIZER, viewerAddress, viewerName });

describe('seatName', () => {
  it('names a member by their join request, for themselves and for others', () => {
    expect(seat(MEMBER, ORGANIZER, 'Sam')).toBe('Member One');
    expect(seat(MEMBER, MEMBER, 'Other Sign-in Name')).toBe('Member One');
  });

  it("puts the organizer's own name on their own seat, however the address is cased", () => {
    expect(seat(ORGANIZER, ORGANIZER, ' Sam ')).toBe('Sam');
    expect(seat(ORGANIZER, ORGANIZER.toUpperCase().replace('0X', '0x'), 'Sam')).toBe('Sam');
  });

  it('says Organizer to anyone else, and when the sign-in has no name', () => {
    expect(seat(ORGANIZER, MEMBER, 'Sam')).toBe('Organizer');
    expect(seat(ORGANIZER, ORGANIZER, null)).toBe('Organizer');
    expect(seat(ORGANIZER, null)).toBe('Organizer');
  });

  it('leaves a member with no name to their place number', () => {
    expect(seat(UNNAMED, ORGANIZER, 'Sam')).toBe('');
  });
});

describe('every ring of real members uses it', () => {
  it.each([
    ['src/components/CycleEscrowPanel.tsx', /labelFor: \(addr\) =>\s*seatName\(addr, \{[^}]*viewerName,/],
    ['src/pages/circle/[id]/index.tsx', /labelFor: \(address\) =>\s*seatName\(address, \{[^}]*viewerName: account\?\.name/],
    ['src/pages/circle/[id]/manage/index.tsx', /name: seatName\(member\.address, \{[^}]*viewerName: account\?\.name/],
  ])('%s', (file, pattern) => {
    expect(readFileSync(path.join(process.cwd(), file), 'utf8')).toMatch(pattern);
  });

  it.each(['contribute', 'manage'])('the %s page tells the round panel who is reading', (page) => {
    const source = readFileSync(path.join(process.cwd(), `src/pages/circle/[id]/${page}/index.tsx`), 'utf8');
    const panel = source.slice(source.indexOf('<CycleEscrowPanel'));
    expect(panel.slice(0, panel.indexOf('/>'))).toContain('viewerName={account?.name}');
  });
});
