import {
  MEMBER_STATUS,
  addEventLeads,
  addReceiptLead,
  circleLeadKey,
  createProgressiveCircleReads,
  emptyCircleLeads,
  isDiscoverableMemberStatus,
  addsNewCircles,
  mergeCirclesById,
  oncePerKey,
  type CircleLead,
} from '../progressive-circle-load';

const created = (circleId: string, digest = `tx-${circleId}`, timestampMs = '1000') => ({
  type: '0xpkg::njangi_circles::CircleCreated',
  parsedJson: { circle_id: circleId, admin: '0xme' },
  timestampMs,
  id: { txDigest: digest, eventSeq: '0' },
});
const joined = (circleId: string, memberStatus?: number, digest = `join-${circleId}`) => ({
  type: '0xpkg::njangi_circles::MemberJoined',
  parsedJson: { circle_id: circleId, member: '0xme', ...(memberStatus === undefined ? {} : { member_status: memberStatus }) },
  timestampMs: '2000',
  id: { txDigest: digest, eventSeq: '1' },
});

/** A promise and the functions that settle it. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

describe('isDiscoverableMemberStatus', () => {
  it('shows an active or pending member, and an event with no status', () => {
    expect(isDiscoverableMemberStatus(MEMBER_STATUS.ACTIVE)).toBe(true);
    expect(isDiscoverableMemberStatus(MEMBER_STATUS.PENDING)).toBe(true);
    expect(isDiscoverableMemberStatus(undefined)).toBe(true);
    expect(isDiscoverableMemberStatus(null)).toBe(true);
  });

  it('hides a suspended or exited member', () => {
    expect(isDiscoverableMemberStatus(MEMBER_STATUS.SUSPENDED)).toBe(false);
    expect(isDiscoverableMemberStatus(MEMBER_STATUS.EXITED)).toBe(false);
  });
});

describe('addEventLeads', () => {
  it('makes a CircleCreated circle an admin lead with its time and digest', () => {
    const leads = addEventLeads(emptyCircleLeads(), [created('0xa', 'D1', '1234')]);
    expect(Array.from(leads.circleIds)).toEqual(['0xa']);
    expect(leads.leads.get('0xa')).toEqual({
      isAdmin: true,
      eventData: { circle_id: '0xa', admin: '0xme' },
      createdAt: 1234,
      transactionDigest: 'D1',
    });
  });

  it('lets a later CircleCreated replace an earlier lead, but never a join replace one', () => {
    const leads = addEventLeads(emptyCircleLeads(), [
      joined('0xa'),
      created('0xa', 'D-created'),
      joined('0xa', MEMBER_STATUS.ACTIVE, 'D-join-2'),
    ]);
    expect(leads.leads.get('0xa')?.isAdmin).toBe(true);
    expect(leads.leads.get('0xa')?.transactionDigest).toBe('D-created');
  });

  it("names an exited member's circle without showing it", () => {
    const leads = addEventLeads(emptyCircleLeads(), [joined('0xa', MEMBER_STATUS.EXITED)]);
    expect(leads.circleIds.has('0xa')).toBe(true);
    expect(leads.leads.has('0xa')).toBe(false);
  });

  it('ignores other events and events without a circle id', () => {
    const leads = addEventLeads(emptyCircleLeads(), [
      { type: '0xpkg::njangi_circles::CircleActivated', parsedJson: { circle_id: '0xa' } },
      { type: '0xpkg::njangi_circles::CircleCreated', parsedJson: { admin: '0xme' } },
      { type: '0xpkg::njangi_circles::CircleCreated', parsedJson: null },
      { parsedJson: { circle_id: '0xb' } },
    ]);
    expect(leads.circleIds.size).toBe(0);
  });

  it('leaves createdAt and the digest unset when the event has none', () => {
    const leads = addEventLeads(emptyCircleLeads(), [
      { type: '0xpkg::njangi_circles::CircleCreated', parsedJson: { circle_id: '0xa' } },
    ]);
    expect(leads.leads.get('0xa')).toEqual({
      isAdmin: true,
      eventData: { circle_id: '0xa' },
      createdAt: undefined,
      transactionDigest: undefined,
    });
  });
});

describe('addReceiptLead', () => {
  it('adds a member placeholder for a circle with no lead', () => {
    const leads = emptyCircleLeads();
    addReceiptLead(leads, '0xa');
    expect(leads.circleIds.has('0xa')).toBe(true);
    expect(leads.leads.get('0xa')).toEqual({ isAdmin: false, eventData: undefined });
  });

  it("keeps an event's lead", () => {
    const leads = addEventLeads(emptyCircleLeads(), [created('0xa')]);
    addReceiptLead(leads, '0xa');
    expect(leads.leads.get('0xa')?.isAdmin).toBe(true);
  });
});

describe('circleLeadKey', () => {
  it('tells apart the same circle read with leads from different events', () => {
    const a: CircleLead = { isAdmin: true, eventData: {}, transactionDigest: 'D1', createdAt: 1 };
    const b: CircleLead = { isAdmin: true, eventData: {}, transactionDigest: 'D2', createdAt: 1 };
    const receipt: CircleLead = { isAdmin: false, eventData: undefined };
    expect(circleLeadKey('0xa', a)).toBe(circleLeadKey('0xa', { ...a }));
    expect(circleLeadKey('0xa', a)).not.toBe(circleLeadKey('0xa', b));
    expect(circleLeadKey('0xa', a)).not.toBe(circleLeadKey('0xa', receipt));
    expect(circleLeadKey('0xa', a)).not.toBe(circleLeadKey('0xb', a));
  });
});

describe('oncePerKey', () => {
  it('runs once per key and hands the same promise to later calls', async () => {
    const run = jest.fn(async (id: string, n: number) => `${id}:${n}`);
    const once = oncePerKey((id: string, _n: number) => id, run);
    const first = once('a', 1);
    expect(once('a', 2)).toBe(first);
    await expect(first).resolves.toBe('a:1');
    await expect(once('b', 3)).resolves.toBe('b:3');
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('does not run again after a failure', async () => {
    const run = jest.fn(async () => {
      throw new Error('read failed');
    });
    const once = oncePerKey((id: string) => id, run);
    await expect(once('a')).rejects.toThrow('read failed');
    await expect(once('a')).rejects.toThrow('read failed');
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('turns a run that throws synchronously into a rejected promise', async () => {
    const once = oncePerKey(
      (id: string) => id,
      (): Promise<string> => {
        throw new Error('bad input');
      },
    );
    await expect(once('a')).rejects.toThrow('bad input');
  });
});

describe('createProgressiveCircleReads', () => {
  it('shows the first circle the moment it is read, then the rest of the offer together', async () => {
    const reads = new Map(['0xa', '0xb', '0xc'].map((id) => [id, deferred<{ id: string } | null>()]));
    const shown: string[][] = [];
    const progressive = createProgressiveCircleReads<CircleLead, { id: string }>({
      read: (circleId) => reads.get(circleId)!.promise,
      show: (circles) => shown.push(circles.map((circle) => circle.id)),
    });
    const lead: CircleLead = { isAdmin: false, eventData: undefined };
    const offered = progressive.offer([
      ['0xa', lead],
      ['0xb', lead],
      ['0xc', lead],
    ]);

    reads.get('0xb')!.resolve({ id: '0xb' });
    await flush();
    expect(shown).toEqual([['0xb']]);

    reads.get('0xa')!.resolve({ id: '0xa' });
    await flush();
    expect(shown).toEqual([['0xb']]);

    reads.get('0xc')!.resolve({ id: '0xc' });
    await offered;
    expect(shown).toEqual([['0xb'], ['0xa', '0xc']]);
    expect(progressive.shownCount).toBe(3);
  });

  it('reads a circle once, however many sources name it', async () => {
    const read = jest.fn(async (circleId: string) => ({ id: circleId }));
    const shown: string[] = [];
    const progressive = createProgressiveCircleReads<CircleLead, { id: string }>({
      read,
      show: (circles) => shown.push(...circles.map((circle) => circle.id)),
    });
    const lead: CircleLead = { isAdmin: false, eventData: undefined };
    await progressive.offer([['0xa', lead]]);
    await progressive.offer([
      ['0xa', lead],
      ['0xb', lead],
    ]);
    expect(read.mock.calls.map(([circleId]) => circleId)).toEqual(['0xa', '0xb']);
    expect(shown).toEqual(['0xa', '0xb']);
  });

  it('shows nothing for a circle that is gone, unreadable or whose read threw', async () => {
    const onReadError = jest.fn();
    const shown: string[] = [];
    const progressive = createProgressiveCircleReads<CircleLead, { id: string }>({
      read: async (circleId) => {
        if (circleId === '0xthrows') throw new Error('network');
        return circleId === '0xok' ? { id: circleId } : null;
      },
      show: (circles) => shown.push(...circles.map((circle) => circle.id)),
      onReadError,
    });
    const lead: CircleLead = { isAdmin: false, eventData: undefined };
    await expect(
      progressive.offer([
        ['0xgone', lead],
        ['0xthrows', lead],
        ['0xok', lead],
      ]),
    ).resolves.toBeUndefined();
    expect(shown).toEqual(['0xok']);
    expect(onReadError).toHaveBeenCalledWith('0xthrows', expect.any(Error));
  });

  it('shows nothing once closed, even for reads already running', async () => {
    const pending = deferred<{ id: string } | null>();
    const show = jest.fn();
    const progressive = createProgressiveCircleReads<CircleLead, { id: string }>({
      read: () => pending.promise,
      show,
    });
    const offered = progressive.offer([['0xa', { isAdmin: false, eventData: undefined }]]);
    progressive.close();
    pending.resolve({ id: '0xa' });
    await offered;
    await progressive.offer([['0xb', { isAdmin: false, eventData: undefined }]]);
    expect(show).not.toHaveBeenCalled();
    expect(progressive.closed).toBe(true);
    expect(progressive.shownCount).toBe(0);
  });

  it('shows nothing for an offer whose circles were all not found', async () => {
    const show = jest.fn();
    const progressive = createProgressiveCircleReads<CircleLead, { id: string }>({
      read: async () => null,
      show,
    });
    await progressive.offer([['0xa', { isAdmin: false, eventData: undefined }]]);
    await progressive.offer([]);
    expect(show).not.toHaveBeenCalled();
  });
});

describe('mergeCirclesById', () => {
  it('replaces a shown circle in place and adds new ones at the end', () => {
    const shown = [
      { id: '0xa', name: 'old a' },
      { id: '0xb', name: 'b' },
    ];
    expect(
      mergeCirclesById(shown, [
        { id: '0xc', name: 'c' },
        { id: '0xa', name: 'new a' },
      ]),
    ).toEqual([
      { id: '0xa', name: 'new a' },
      { id: '0xb', name: 'b' },
      { id: '0xc', name: 'c' },
    ]);
  });

  it('never removes a shown circle', () => {
    const shown = [{ id: '0xa' }, { id: '0xb' }];
    expect(mergeCirclesById(shown, [{ id: '0xb' }])).toEqual([{ id: '0xa' }, { id: '0xb' }]);
  });

  it('returns the shown list itself when nothing was found, so React keeps it', () => {
    const shown = [{ id: '0xa' }];
    expect(mergeCirclesById(shown, [])).toBe(shown);
  });
});

describe('addsNewCircles', () => {
  const a = { id: 'circle-a' };
  const b = { id: 'circle-b' };

  it('is true when an early card is a circle the list did not hold', () => {
    expect(addsNewCircles([], [a])).toBe(true);
    expect(addsNewCircles([a], [a, b])).toBe(true);
  });

  it('is false when the early cards only refresh circles already on screen, or there are none', () => {
    expect(addsNewCircles([a, b], [{ id: 'circle-b' }])).toBe(false);
    expect(addsNewCircles([a], [])).toBe(false);
  });
});
