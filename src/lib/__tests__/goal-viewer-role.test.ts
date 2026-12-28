import { goalViewerRole, openerLine, receiverName, shortAddress } from '../goal-viewer-role';

const A = '0x' + 'a'.repeat(64);
const B = '0x86b8' + 'b'.repeat(56) + '8722';
const C = '0x' + 'c'.repeat(64);

describe('goalViewerRole', () => {
  it('recognises the receiver, whatever the letter case', () => {
    const role = goalViewerRole(B.toUpperCase().replace('0X', '0x'), { admin: A, beneficiary: B });
    expect(role).toEqual({ isReceiver: true, isOpener: false, receiverOpenedIt: false });
  });

  it('recognises the opener', () => {
    expect(goalViewerRole(A, { admin: A, beneficiary: B })).toEqual({
      isReceiver: false,
      isOpener: true,
      receiverOpenedIt: false,
    });
  });

  it('one person can be both', () => {
    expect(goalViewerRole(A, { admin: A, beneficiary: A })).toEqual({
      isReceiver: true,
      isOpener: true,
      receiverOpenedIt: true,
    });
  });

  it('a signed-out viewer is nobody, even to a goal with an empty field', () => {
    expect(goalViewerRole(null, { admin: A, beneficiary: B })).toMatchObject({ isReceiver: false, isOpener: false });
    expect(goalViewerRole('', { admin: '', beneficiary: '' })).toEqual({
      isReceiver: false,
      isOpener: false,
      receiverOpenedIt: false,
    });
  });

  it('a third person is neither', () => {
    expect(goalViewerRole(C, { admin: A, beneficiary: B })).toMatchObject({ isReceiver: false, isOpener: false });
  });

  it('ignores a missing 0x and leading zeros, and nothing else', () => {
    expect(goalViewerRole('0x0abc', { admin: C, beneficiary: 'ABC' }).isReceiver).toBe(true);
    expect(goalViewerRole('0xabc0', { admin: C, beneficiary: '0xabc' }).isReceiver).toBe(false);
  });
});

describe('naming the receiver', () => {
  it('says "you" to the receiver and a short address to everyone else', () => {
    expect(receiverName(goalViewerRole(B, { admin: A, beneficiary: B }), B)).toBe('you');
    expect(receiverName(goalViewerRole(C, { admin: A, beneficiary: B }), B)).toBe('0x86b8…8722');
  });

  it('never prints the whole address', () => {
    expect(shortAddress(B)).toHaveLength(11);
    expect(shortAddress('0xabc')).toBe('0xabc');
  });
});

describe('openerLine', () => {
  it('tells the opener it is theirs', () => {
    expect(openerLine(goalViewerRole(A, { admin: A, beneficiary: B }))).toBe('You opened this goal.');
    expect(openerLine(goalViewerRole(A, { admin: A, beneficiary: A }))).toBe('You opened this goal.');
  });
  it('tells others when the receiver opened it', () => {
    expect(openerLine(goalViewerRole(C, { admin: A, beneficiary: A }))).toBe('The receiver opened this goal.');
  });
  it('adds nothing for a goal a third person opened', () => {
    expect(openerLine(goalViewerRole(C, { admin: A, beneficiary: B }))).toBeNull();
  });
});
