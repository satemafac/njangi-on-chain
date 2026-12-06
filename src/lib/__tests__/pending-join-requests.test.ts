/**
 * NJA-4807 — the organizer's "N people asked to join: review" prompt and the
 * pending join-request reader it is built from, which the manage page and the
 * dashboard share. Every test stubs the network: the reader is handed the
 * fetch it uses, so none of these reaches a server.
 */
import {
  joinRequestPromptFor,
  joinRequestPromptsFor,
  joinRequestPromptText,
  readPendingJoinRequests,
} from '../pending-join-requests';

const CIRCLE = '0xc1';
const APPROVALS = `/circle/${CIRCLE}/manage#approvals`;

/** A stubbed answer from GET /api/join-requests/pending/[circleId]. */
const answering = (status: number, body: unknown) =>
  jest.fn(async () => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  }));

const pendingQueue = (count: number) => ({
  success: true,
  data: Array.from({ length: count }, (_, i) => ({
    id: `req-${i + 1}`,
    circleId: CIRCLE,
    userAddress: `0xa${i + 1}`,
    status: 'pending',
  })),
});

/** Every way the queue can fail to be read. */
const failingReads = {
  'the store is unreadable (503)': () => answering(503, { success: false }),
  'the sign-in lapsed (401)': () => answering(401, { success: false }),
  'the body is malformed': () => answering(200, { success: true }),
  'the body does not parse': () =>
    jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => {
        throw new SyntaxError('Unexpected token < in JSON');
      },
    })),
  'the network failed': () =>
    jest.fn(async () => {
      throw new TypeError('Failed to fetch');
    }),
};

describe('readPendingJoinRequests (NJA-4807)', () => {
  it('reads the pending queue route and returns the requests it holds', async () => {
    const fetchImpl = answering(200, pendingQueue(2));
    const reading = await readPendingJoinRequests(CIRCLE, fetchImpl);
    expect(fetchImpl).toHaveBeenCalledWith(`/api/join-requests/pending/${CIRCLE}`);
    expect(reading).toEqual({ ok: true, requests: pendingQueue(2).data });
  });

  it('an empty queue that was read is an empty list', async () => {
    const reading = await readPendingJoinRequests(CIRCLE, answering(200, pendingQueue(0)));
    expect(reading).toEqual({ ok: true, requests: [] });
  });

  it.each([
    [401, 'signed-out'],
    [403, 'not-yours'],
    [404, 'not-yours'],
    [500, 'unreadable'],
    [503, 'unreadable'],
  ])('a %i answer is a failed read, never an empty queue', async (status, failure) => {
    const reading = await readPendingJoinRequests(
      CIRCLE,
      answering(Number(status), { success: false }),
    );
    expect(reading).toEqual({ ok: false, failure, status });
  });

  it.each([
    ['no success flag', { data: [] }],
    ['success: false', { success: false, data: [] }],
    ['no request list', { success: true }],
    ['a request list that is not an array', { success: true, data: { count: 2 } }],
    ['no body at all', null],
  ])('a 2xx with %s is a failed read, never an empty queue', async (_label, body) => {
    const reading = await readPendingJoinRequests(CIRCLE, answering(200, body));
    expect(reading).toEqual({ ok: false, failure: 'unreadable', status: null });
  });

  it('a body that does not parse is a failed read', async () => {
    const reading = await readPendingJoinRequests(CIRCLE, failingReads['the body does not parse']());
    expect(reading).toEqual({ ok: false, failure: 'unreadable', status: null });
  });

  it('a network error is a failed read, and the reader does not throw', async () => {
    const reading = await readPendingJoinRequests(CIRCLE, failingReads['the network failed']());
    expect(reading).toEqual({ ok: false, failure: 'unreadable', status: null });
  });
});

describe("the organizer's join-request prompt (NJA-4807)", () => {
  it('2 pending requests: the prompt says 2 and links to the circle approvals', async () => {
    const reading = await readPendingJoinRequests(CIRCLE, answering(200, pendingQueue(2)));
    expect(joinRequestPromptFor(CIRCLE, true, reading)).toEqual({ count: 2, href: APPROVALS });
    expect(joinRequestPromptText(2)).toBe('2 people asked to join: review');
  });

  it('one request reads as one person', () => {
    expect(joinRequestPromptText(1)).toBe('1 person asked to join: review');
  });

  it('no pending requests: no prompt, so the card is unchanged', async () => {
    const reading = await readPendingJoinRequests(CIRCLE, answering(200, pendingQueue(0)));
    expect(joinRequestPromptFor(CIRCLE, true, reading)).toBeNull();
  });

  it.each(Object.keys(failingReads))(
    'requests that cannot be read (%s): no prompt, never "0 requests"',
    async (label) => {
      const reading = await readPendingJoinRequests(
        CIRCLE,
        failingReads[label as keyof typeof failingReads](),
      );
      expect(reading.ok).toBe(false);
      expect(joinRequestPromptFor(CIRCLE, true, reading)).toBeNull();
      expect(
        joinRequestPromptsFor([{ id: CIRCLE, name: 'Alpha', isAdmin: true }], { [CIRCLE]: reading }),
      ).toEqual([]);
    },
  );

  it('no reading yet: no prompt', () => {
    expect(joinRequestPromptFor(CIRCLE, true, undefined)).toBeNull();
  });

  it('a member who is not the organizer sees no prompt', async () => {
    const reading = await readPendingJoinRequests(CIRCLE, answering(200, pendingQueue(2)));
    expect(joinRequestPromptFor(CIRCLE, false, reading)).toBeNull();
    expect(joinRequestPromptFor(CIRCLE, undefined, reading)).toBeNull();
    expect(
      joinRequestPromptsFor([{ id: CIRCLE, name: 'Alpha', isAdmin: false }], { [CIRCLE]: reading }),
    ).toEqual([]);
  });

  it('the round-prompt strip lists organizer circles whose queue was read and holds requests', async () => {
    const two = await readPendingJoinRequests('0xa', answering(200, pendingQueue(2)));
    const none = await readPendingJoinRequests('0xd', answering(200, pendingQueue(0)));
    const failed = await readPendingJoinRequests('0xc', answering(503, { success: false }));
    const prompts = joinRequestPromptsFor(
      [
        { id: '0xa', name: 'Alpha', isAdmin: true },
        { id: '0xb', name: 'Beta', isAdmin: false },
        { id: '0xc', name: 'Gamma', isAdmin: true },
        { id: '0xd', name: 'Delta', isAdmin: true },
        { id: '0xe', name: 'Epsilon', isAdmin: true },
      ],
      { '0xa': two, '0xb': two, '0xc': failed, '0xd': none },
    );
    expect(prompts).toEqual([
      { circleId: '0xa', circleName: 'Alpha', count: 2, href: '/circle/0xa/manage#approvals' },
    ]);
  });
});
