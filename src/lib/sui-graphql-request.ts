// sui-graphql-request.ts — one POST to Sui GraphQL, sent as a CORS "simple"
// request (NJA-4877).
//
// A POST with `Content-Type: application/json` makes a browser send a
// preflight (OPTIONS) first, so every read costs two requests against Sui
// GraphQL's rate limit. `text/plain` with only safelisted headers needs no
// preflight, and Sui GraphQL reads the JSON body either way (checked
// 2026-12-08: same answer, `access-control-allow-origin: *`). Node never
// preflights, so server reads are unchanged.
//
// Should the service start refusing it (415 Unsupported Media Type), the
// request is sent again as JSON once, and every later one goes as JSON.

const SIMPLE_HEADERS = { 'Content-Type': 'text/plain;charset=UTF-8', Accept: 'application/json' } as const;
const JSON_HEADERS = { 'Content-Type': 'application/json', Accept: 'application/json' } as const;

let jsonOnly = false;

/** POSTs a GraphQL request body to `url`; rejects as fetch does. */
export async function fetchSuiGraphql(
  url: string,
  init: { body: string; signal?: AbortSignal },
): Promise<Response> {
  const send = (headers: Record<string, string>) =>
    fetch(url, { method: 'POST', headers, body: init.body, signal: init.signal });
  if (jsonOnly) return send(JSON_HEADERS);
  const response = await send(SIMPLE_HEADERS);
  if (response.status !== 415) return response;
  jsonOnly = true;
  return send(JSON_HEADERS);
}

/** Tests only: send simple requests again. */
export function resetSuiGraphqlRequestModeForTests(): void {
  jsonOnly = false;
}
