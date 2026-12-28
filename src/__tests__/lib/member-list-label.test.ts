/**
 * Manage page member lists by name, the organizer included (R5).
 *
 * The 2026-12-08 phone walk found the Members roster and the "Members
 * missing security deposit" list showing addresses only, though the page
 * reads members' join-request names, and the organizer's own row in the
 * payout-order editor reading "0x… Admin". Synthetic addresses and names
 * only.
 */
import { readFileSync } from 'fs';
import path from 'path';
import {
  ORGANIZER_LABEL,
  ORGANIZER_SELF_LABEL,
  memberListLabel,
  memberListText,
  organizerRowLabel,
  organizerTagShown,
} from '@/lib/member-list-label';

const ORGANIZER = `0x${'a'.repeat(64)}`;
const MEMBER_ONE = `0x${'b'.repeat(60)}1111`;
const MEMBER_TWO = `0x${'c'.repeat(60)}2222`;
const shorten = (address: string) => `${address.slice(0, 6)}...${address.slice(-6)}`;
const names = { [MEMBER_ONE]: 'Member One' };

const label = (address: string, viewerAddress: string, viewerName?: string | null) =>
  memberListLabel(address, {
    memberNames: names,
    organizerAddress: ORGANIZER,
    viewerAddress,
    viewerName,
    shortenAddress: shorten,
  });

describe('memberListLabel', () => {
  it('names a member from their join request, short address underneath', () => {
    expect(label(MEMBER_ONE, ORGANIZER)).toEqual({ primary: 'Member One', secondary: '0xbbbb...bb1111' });
  });

  it('shows a member with no name on file by address alone', () => {
    expect(label(MEMBER_TWO, ORGANIZER)).toEqual({ primary: '0xcccc...cc2222', secondary: null });
  });

  it("shows the organizer their own name from sign-in, short address underneath", () => {
    expect(label(ORGANIZER, ORGANIZER, '  Test Organizer ')).toEqual({
      primary: 'Test Organizer',
      secondary: '0xaaaa...aaaaaa',
    });
  });

  it('says "You (organizer)" when the organizer has no name on file', () => {
    expect(label(ORGANIZER, ORGANIZER, null)).toEqual({
      primary: ORGANIZER_SELF_LABEL,
      secondary: '0xaaaa...aaaaaa',
    });
    expect(label(ORGANIZER, ORGANIZER, '   ').primary).toBe(ORGANIZER_SELF_LABEL);
  });

  it('says "Organizer" to anyone else, never the viewer’s own name', () => {
    expect(label(ORGANIZER, MEMBER_ONE, 'Member One')).toEqual({
      primary: ORGANIZER_LABEL,
      secondary: '0xaaaa...aaaaaa',
    });
  });

  it('matches the organizer address in any letter case', () => {
    expect(label(ORGANIZER.toUpperCase().replace('0X', '0x'), ORGANIZER, null).primary).toBe(ORGANIZER_SELF_LABEL);
  });

  it('keeps a name read for the organizer address', () => {
    const read = { label: { primary: 'Named Organizer', secondary: '0xaaaa...aaaaaa' } };
    expect(
      organizerRowLabel(read.label, { isOrganizer: true, viewerIsOrganizer: true, viewerName: 'Other' }),
    ).toEqual(read.label);
  });
});

describe('organizerTagShown and memberListText', () => {
  it('tags a named organizer, but not a label that already says organizer', () => {
    expect(organizerTagShown(true, { primary: 'Test Organizer', secondary: '0xaaaa...aaaaaa' })).toBe(true);
    expect(organizerTagShown(true, { primary: ORGANIZER_SELF_LABEL, secondary: '0xaaaa...aaaaaa' })).toBe(false);
    expect(organizerTagShown(true, { primary: ORGANIZER_LABEL, secondary: '0xaaaa...aaaaaa' })).toBe(false);
    expect(organizerTagShown(false, { primary: 'Member One', secondary: '0xbbbb...bb1111' })).toBe(false);
  });

  it('writes one line for plain lists', () => {
    expect(memberListText({ primary: 'Member One', secondary: '0xbbbb...bb1111' })).toBe('Member One · 0xbbbb...bb1111');
    expect(memberListText({ primary: '0xcccc...cc2222', secondary: null })).toBe('0xcccc...cc2222');
  });
});

describe('the manage page and the payout-order editor use the labels', () => {
  const stripComments = (source: string) =>
    source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
  const repoRoot = path.resolve(__dirname, '../../..');
  const page = stripComments(readFileSync(path.join(repoRoot, 'src/pages/circle/[id]/manage/index.tsx'), 'utf8'));
  const list = stripComments(readFileSync(path.join(repoRoot, 'src/components/RotationOrderList.tsx'), 'utf8'));

  it('lists members (missing deposit, no position, still to confirm, delegate choices) by name', () => {
    expect(page).not.toMatch(/<li key=\{[^}]+\}>\{shortenAddress\(/);
    const missing = page.slice(page.indexOf('Members missing security deposit:'));
    expect(missing.slice(0, 400)).toContain('{memberText(member.address)}');
    expect(page).toContain('{memberText(member.address)}\n                                    </option>');
  });

  it('labels the member list (one layout for every screen size) by name, with the short address beside it', () => {
    expect(page.match(/const label = memberLabel\(member\.address\);/g)).toHaveLength(1);
    expect(page.match(/\{label\.primary\}/g)?.length).toBeGreaterThanOrEqual(2);
    expect(page.match(/\{label\.secondary && \(/g)?.length).toBeGreaterThanOrEqual(1);
    // The member's sheet is titled by the same label, address underneath.
    expect(page).toContain('const sheetMemberLabel = sheetMember ? memberLabel(sheetMember.address) : null;');
    expect(page).not.toMatch(/>\s*Admin\s*</);
  });

  it("names the organizer's own row in the payout-order editor", () => {
    expect(list).toMatch(/organizerRowLabel\(\s*rotationMemberLabel\(member\.address, memberNames, shortenAddress\)/);
    expect(list).toContain('viewerIsOrganizer={isCurrentUserAdmin}');
    expect(list).not.toMatch(/>\s*Admin\s*</);
    const usage = /<RotationOrderList([\s\S]*?)\/>/.exec(page);
    expect(usage?.[1]).toContain('currentUserName={account?.name}');
  });
});
