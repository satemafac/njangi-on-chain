import { fetchSuiGraphql, resetSuiGraphqlRequestModeForTests } from '../sui-graphql-request';

const URL = 'https://graphql.example.invalid/graphql';
const BODY = JSON.stringify({ query: '{ chainIdentifier }' });

describe('fetchSuiGraphql', () => {
  const realFetch = globalThis.fetch;
  let fetchMock: jest.Mock;

  beforeEach(() => {
    resetSuiGraphqlRequestModeForTests();
    fetchMock = jest.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  const headersOf = (call: number) => fetchMock.mock.calls[call][1].headers as Record<string, string>;

  it('posts as a CORS simple request: text/plain and Accept only, so no preflight', async () => {
    fetchMock.mockResolvedValue(new Response('{"data":{}}', { status: 200 }));
    const controller = new AbortController();
    const response = await fetchSuiGraphql(URL, { body: BODY, signal: controller.signal });
    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(URL);
    expect(init).toMatchObject({ method: 'POST', body: BODY, signal: controller.signal });
    expect(headersOf(0)).toEqual({ 'Content-Type': 'text/plain;charset=UTF-8', Accept: 'application/json' });
  });

  it('passes every other answer through as it came, a 429 included', async () => {
    fetchMock.mockResolvedValue(new Response('slow down', { status: 429 }));
    const response = await fetchSuiGraphql(URL, { body: BODY });
    expect(response.status).toBe(429);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('rejects as fetch rejects', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(fetchSuiGraphql(URL, { body: BODY })).rejects.toThrow('Failed to fetch');
  });

  it('sends JSON again, and from then on, if the service refuses text/plain (415)', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response('', { status: 415 }))
      .mockResolvedValue(new Response('{"data":{}}', { status: 200 }));
    const response = await fetchSuiGraphql(URL, { body: BODY });
    expect(response.status).toBe(200);
    expect(headersOf(0)['Content-Type']).toBe('text/plain;charset=UTF-8');
    expect(headersOf(1)['Content-Type']).toBe('application/json');

    await fetchSuiGraphql(URL, { body: BODY });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(headersOf(2)['Content-Type']).toBe('application/json');
  });
});
