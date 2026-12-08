import {
  SENT_JOIN_REQUEST_MAX_AGE_MS,
  SENT_JOIN_REQUESTS_KEPT,
  checkSentJoinRequest,
  forgetSentJoinRequests,
  readSentJoinRequests,
  rememberSentJoinRequest,
  sentJoinRequestText,
  sentJoinRequestsKey,
  unlistedSentJoinRequests,
} from '../sent-join-requests';

const ACCOUNT = `0x${'ab'.repeat(32)}`;
const CIRCLE_A = `0x${'0a'.repeat(32)}`;
const CIRCLE_B = `0x${'0b'.repeat(32)}`;

function memoryStorage() {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
}

function answer(status: number, body: unknown): typeof fetch {
  return (async () => ({ status, json: async () => body })) as unknown as typeof fetch;
}

describe('sent join requests (NJA-4877)', () => {
  it('remembers a request per account and network, keeping its first time and a known name', () => {
    const storage = memoryStorage();
    rememberSentJoinRequest(storage, 'testnet', ACCOUNT, { circleId: CIRCLE_A, circleName: 'Circle A' }, 1_000);
    rememberSentJoinRequest(storage, 'testnet', ACCOUNT, { circleId: CIRCLE_A, circleName: null }, 2_000);
    expect(readSentJoinRequests(storage, 'testnet', ACCOUNT, 3_000)).toEqual([
      { circleId: CIRCLE_A, circleName: 'Circle A', sentAt: 1_000 },
    ]);
    expect(readSentJoinRequests(storage, 'mainnet', ACCOUNT, 3_000)).toEqual([]);
    expect(storage.items.has(sentJoinRequestsKey('testnet', ACCOUNT.toUpperCase().replace('0X', '0x')))).toBe(true);
  });

  it('drops requests past their age, unreadable entries and anything over the cap', () => {
    const storage = memoryStorage();
    storage.setItem(
      sentJoinRequestsKey('testnet', ACCOUNT),
      JSON.stringify([
        { circleId: CIRCLE_A, circleName: null, sentAt: 0 },
        { circleId: CIRCLE_B, circleName: null, sentAt: SENT_JOIN_REQUEST_MAX_AGE_MS + 10 },
        { circleId: 42 },
        'not a request',
      ]),
    );
    expect(readSentJoinRequests(storage, 'testnet', ACCOUNT, SENT_JOIN_REQUEST_MAX_AGE_MS + 20).map((r) => r.circleId)).toEqual([
      CIRCLE_B,
    ]);

    storage.setItem(sentJoinRequestsKey('testnet', ACCOUNT), '{not json');
    expect(readSentJoinRequests(storage, 'testnet', ACCOUNT)).toEqual([]);

    for (let index = 0; index < SENT_JOIN_REQUESTS_KEPT + 3; index += 1) {
      rememberSentJoinRequest(storage, 'testnet', ACCOUNT, { circleId: `0x${index.toString(16).padStart(64, '0')}` }, 5_000 + index);
    }
    const kept = readSentJoinRequests(storage, 'testnet', ACCOUNT, 6_000);
    expect(kept).toHaveLength(SENT_JOIN_REQUESTS_KEPT);
    expect(kept[0].sentAt).toBe(5_000 + SENT_JOIN_REQUESTS_KEPT + 2);
  });

  it('forgets answered requests and keeps the rest; forgetting the last one clears the entry', () => {
    const storage = memoryStorage();
    rememberSentJoinRequest(storage, 'testnet', ACCOUNT, { circleId: CIRCLE_A }, 1_000);
    rememberSentJoinRequest(storage, 'testnet', ACCOUNT, { circleId: CIRCLE_B }, 1_000);
    forgetSentJoinRequests(storage, 'testnet', ACCOUNT, [CIRCLE_A.toUpperCase().replace('0X', '0x')], 2_000);
    expect(readSentJoinRequests(storage, 'testnet', ACCOUNT, 2_000).map((r) => r.circleId)).toEqual([CIRCLE_B]);
    forgetSentJoinRequests(storage, 'testnet', ACCOUNT, [CIRCLE_B], 2_000);
    expect(storage.items.size).toBe(0);
  });

  it('lists the requests whose circle the list does not show', () => {
    const requests = [
      { circleId: CIRCLE_A, circleName: null, sentAt: 1 },
      { circleId: CIRCLE_B, circleName: null, sentAt: 1 },
    ];
    expect(unlistedSentJoinRequests(requests, [CIRCLE_A]).map((r) => r.circleId)).toEqual([CIRCLE_B]);
    expect(unlistedSentJoinRequests(requests, [])).toHaveLength(2);
  });

  it('reads only a real answer: pending, answered, or unknown for anything else', async () => {
    await expect(checkSentJoinRequest(answer(200, { success: true, data: { hasPendingRequest: true } }), CIRCLE_A, ACCOUNT)).resolves.toBe('pending');
    await expect(checkSentJoinRequest(answer(200, { success: true, data: { hasPendingRequest: false } }), CIRCLE_A, ACCOUNT)).resolves.toBe('answered');
    await expect(checkSentJoinRequest(answer(401, { success: false }), CIRCLE_A, ACCOUNT)).resolves.toBe('unknown');
    await expect(checkSentJoinRequest(answer(503, { success: false }), CIRCLE_A, ACCOUNT)).resolves.toBe('unknown');
    await expect(checkSentJoinRequest(answer(200, { success: true, data: {} }), CIRCLE_A, ACCOUNT)).resolves.toBe('unknown');
    const offline = (async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    await expect(checkSentJoinRequest(offline, CIRCLE_A, ACCOUNT)).resolves.toBe('unknown');
  });

  it('asks the existing check route about this account only', async () => {
    const urls: string[] = [];
    const fetchImpl = (async (url: string) => {
      urls.push(url);
      return { status: 200, json: async () => ({ success: true, data: { hasPendingRequest: true } }) };
    }) as unknown as typeof fetch;
    await checkSentJoinRequest(fetchImpl, CIRCLE_A, ACCOUNT);
    expect(urls).toEqual([`/api/join-requests/check?circleId=${CIRCLE_A}&userAddress=${ACCOUNT}`]);
  });

  it('says the request is waiting for the organizer', () => {
    expect(sentJoinRequestText({ circleName: 'Circle A' })).toBe(
      'Request sent to join “Circle A”. Waiting for the organizer to approve it.',
    );
    expect(sentJoinRequestText({ circleName: null })).toBe(
      'Request sent to join a circle. Waiting for the organizer to approve it.',
    );
  });
});
