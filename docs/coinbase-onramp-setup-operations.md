# Coinbase Onramp Setup and Operations Guide

Date: 2026-02-22  
Owner: Njangi engineering  
Scope: Coinbase hosted onramp integration for SUI and USDC on Sui with MoonPay fallback

## 1. Integration Summary

Two Coinbase checkouts exist, with separate switches:

- **Apple Pay checkout** (Add funds; `/api/onramp/coinbase/order`): on with
  `NEXT_PUBLIC_COINBASE_ONRAMP_ENABLED=true`, on a mainnet deployment.
- **Hosted checkout** (the "Buy crypto" picker; `/api/onramp/coinbase/session`,
  described below): needs `NEXT_PUBLIC_COINBASE_HOSTED_ONRAMP_ENABLED=true`
  as well. Default off, and keep it off: it sends Coinbase the wallet address,
  the IP address and the asset, and the privacy policy describes only the
  Apple Pay checkout. With it off, the session route answers 503
  `COINBASE_HOSTED_DISABLED`, the picker offers no Coinbase entry, and every
  buy button opens Add funds, where the Apple Pay checkout lives.

The Apple Pay order route also refuses a member who has not accepted the
current terms, privacy policy and risk disclosure (403
`LEGAL_ACCEPTANCE_REQUIRED`; 503 `LEGAL_CHECK_UNAVAILABLE` when the
acceptance record cannot be read). After a privacy policy version bump, every
member accepts the new version before their next order or quote.

All sensitive CDP credentials stay server-side.

The hosted checkout's flow:

1. `dashboard` buy click chooses provider (`auto`/`coinbase`/`moonpay`).
2. Coinbase path calls `GET /api/onramp/coinbase/options`.
3. If eligible, client calls `POST /api/onramp/coinbase/session`.
4. Hosted Coinbase checkout opens in a new window.
5. If unavailable/ineligible, fallback is MoonPay.

## 2. Required Environment Variables

### Server-only

| Variable | Required | Purpose |
|---|---|---|
| `CDP_API_KEY_ID` | Yes | Coinbase CDP API key identifier used to sign backend calls. |
| `CDP_API_KEY_SECRET` | Yes | Coinbase CDP private key/secret used for JWT signing. |
| `COINBASE_ONRAMP_ALLOWED_ORIGINS` | Yes | Comma-separated origin allowlist for onramp API routes. |
| `COINBASE_ONRAMP_WEBHOOK_SECRET` | Yes (if webhook enabled) | Signature verification secret for Coinbase webhook route. |
| `COINBASE_ONRAMP_EVENTS_SECRET` | Yes (Apple Pay checkout) | Secret of the CDP webhook subscription (`metadata.secret`) for `/api/onramp/coinbase/order-events`. Not interchangeable with `COINBASE_ONRAMP_WEBHOOK_SECRET`: CDP webhooks sign differently. |
| `COINBASE_ONRAMP_API_BASE_URL` | Optional | Defaults to `https://api.developer.coinbase.com`. |
| `COINBASE_ONRAMP_JWT_EXPIRES_IN_SECONDS` | Optional | JWT expiry tuning. Default is 120s. |
| `COINBASE_ONRAMP_REQUEST_TIMEOUT_MS` | Optional | Coinbase upstream timeout. Default is 10000ms. |

### Client-exposed

| Variable | Required | Purpose |
|---|---|---|
| `NEXT_PUBLIC_ONRAMP_PROVIDER` | Yes | `auto`, `coinbase`, or `moonpay`. |
| `NEXT_PUBLIC_COINBASE_ONRAMP_ENABLED` | Yes | Coinbase kill-switch (`true`/`false`). Alone, it turns on only the Apple Pay checkout. |
| `NEXT_PUBLIC_COINBASE_HOSTED_ONRAMP_ENABLED` | No | The older hosted checkout, on top of the flag above. Default `false`; keep it off (see §1). |
| `NEXT_PUBLIC_MOONPAY_API_KEY` | Yes | MoonPay fallback path. |

## 3. Coinbase Dashboard Setup

1. Create or select CDP project in Coinbase Developer Platform.
2. Generate API key and secret:
   - Store key ID as `CDP_API_KEY_ID`.
   - Store key secret as `CDP_API_KEY_SECRET`.
3. Configure domain/origin allowlist in your environment:
   - Add production and staging origins to `COINBASE_ONRAMP_ALLOWED_ORIGINS`.
4. Configure webhook secret in Coinbase and store in `COINBASE_ONRAMP_WEBHOOK_SECRET`.
   For Apple Pay checkout orders, create a CDP webhook subscription instead
   (`cdp data webhooks subscriptions create`) for `onramp.transaction.created`,
   `.updated`, `.success` and `.failed`, with `target.url` set to
   `https://njangionchain.com/api/onramp/coinbase/order-events`. Use the apex
   host: `www` answers with a 308 redirect, and webhook senders do not
   reliably follow a redirect on POST.
   The secret exists only once the subscription is created: its
   `metadata.secret` goes into `COINBASE_ONRAMP_EVENTS_SECRET` in the Vercel
   production env straight away, followed by a redeploy. Until then every
   delivery is answered 503, and sustained failures make Coinbase disable the
   subscription. The route only records events from PROCESSING on in the
   server log; it moves no funds and notifies no one.
5. Keep secrets server-only. Never expose CDP secrets to client code.

## 4. API Route Reference

### `GET /api/onramp/coinbase/options`

Purpose: eligibility and supported intents (`SUI`, `USDC_ON_SUI`) for a wallet and region.

Query:
- `walletAddress` (required, Sui format)
- `country` (optional, defaults/inferred, currently US-only logic)
- `subdivision` (optional)

Success response keys:
- `eligible`
- `supportedIntents`
- `supportedAssets`
- `paymentMethods`
- `fallbackProvider`

Common errors:
- `VALIDATION_ERROR` (`400`)
- `RATE_LIMITED` (`429`)
- `CORS_FORBIDDEN` (`403`)
- `COINBASE_TIMEOUT`/other upstream errors (`5xx`)

### `POST /api/onramp/coinbase/session`

Purpose: create short-lived hosted checkout session token.

Sign-in: the request must carry the member's sign-in session (the HttpOnly
`session-id` cookie, sent by the browser on a same-origin call). The token is
only ever for the signed-in member's own wallet: `walletAddress` must be the
session's address, and the route screens, rate-limits and mints for the
session's address (`src/lib/session-auth.ts`). The MoonPay and Transak session
routes apply the same rule.

Location: card ramps require a server-detected US location. The route reads
the edge header `x-vercel-ip-country` (`src/lib/ramp-location.ts`); anything
but `US`, and a missing or malformed header, is refused with
`UNSUPPORTED_REGION` before the sign-in check, the wallet screen and the mint.
A sanctioned location is still answered `BLOCKED_REGION` first. The MoonPay and
Transak session routes apply the same check (403, `UNSUPPORTED_REGION`), and
the picker offers Coinbase alone, to a US member only.

Body:
- `walletAddress` (the account the page shows; must be the signed-in one)
- `preferredAssetIntent` (`SUI` or `USDC_ON_SUI`)
- `country` (must be `US`; there is no default, so a body without it is refused)
- optional `fiatAmount`, `fiatCurrency`, `subdivision`

Success response keys:
- `token`
- `channelId` (if provided by Coinbase)
- `assetIntent`

Common errors:
- `VALIDATION_ERROR` (`400`)
- `AUTH_REQUIRED` (`401`, with `requiresReauth: true`): no session, or it expired
- `SESSION_ADDRESS_MISMATCH` (`403`): signed in as another account than `walletAddress`
- `SESSION_UNVERIFIED` (`503`, retryable): the session store could not be read
- `UNSUPPORTED_REGION` (`400`)
- `RATE_LIMITED` (`429`)
- Coinbase upstream mapped errors (`5xx`)

### `GET /api/onramp/coinbase/callback`

Purpose: normalize return parameters from hosted flow and provide a clean callback payload for frontend state updates.

### `POST /api/onramp/coinbase/webhook`

Purpose: receive asynchronous Coinbase event updates with signature verification and idempotency handling.

## 5. Rate Limits and Abuse Controls

Current enforced limits:

### Session endpoint
- IP per minute: 10
- IP per day: 400
- Wallet per minute: 20
- Wallet per day: 100

### Options endpoint
- IP per minute: 20
- IP per day: 800
- Wallet per minute: 40
- Wallet per day: 200

When exceeded:
- Status `429`
- `Retry-After` header returned
- `RATE_LIMITED` error payload

## 6. Logging, Correlation, and Redaction

All Coinbase onramp API routes emit structured JSON logs with:
- `correlationId`
- endpoint and request method/path
- event name
- redacted metadata

Headers:
- Incoming accepted: `X-Correlation-Id`, `X-Request-Id`
- Outgoing exposed: `X-Correlation-Id`

Redaction policy:
- Masks wallet addresses
- Redacts keys matching secret/token/signature/api-key patterns
- Truncates long string payloads (over 80 characters: first 8 and last 4 kept)

When Coinbase refuses a request, `order_failed` and `session_failed` also
carry what Coinbase said, in fields the truncation does not destroy:
- `upstreamStatus`: Coinbase's HTTP status
- `upstreamErrorType`: its `errorType` (for example `forbidden`)
- `upstreamCorrelationId`: the id Coinbase support asks for
- `upstreamErrorMessage`: its message, up to 240 characters, with anything
  that could be an address, a reference, an id, an IP, an email, a phone
  number or a key cut out first (`scrubFreeTextForLogs`)

None of this is ever sent to the member: the response keeps its generic
message.

## 7. Troubleshooting Playbook

### `MISSING_COINBASE_CREDENTIALS`
- Check `CDP_API_KEY_ID` and `CDP_API_KEY_SECRET`.
- Confirm values are available in server runtime (not client-only).

### `UNSUPPORTED_REGION`
- Confirm the server-detected country (`x-vercel-ip-country`) is `US`; a missing
  header is refused, so local requests without it are refused too.
- Confirm the body `country` is `US` (it has no default).

### `VALIDATION_ERROR`
- Verify wallet format (`0x` + hex, up to 64 chars).
- Check asset intent only uses `SUI` or `USDC_ON_SUI`.

### `RATE_LIMITED`
- Backoff and retry after `Retry-After`.
- Confirm no client-side retry storms.
- Check abuse logs using `correlationId`.

### `COINBASE_AUTH_FAILED`
Coinbase answered 401 or 403. Read `upstreamStatus` and
`upstreamErrorType` / `upstreamErrorMessage` on the log line:
- `401`: the key was rejected. Check `CDP_API_KEY_ID` and
  `CDP_API_KEY_SECRET` (a new key needs a redeploy).
- `403` `forbidden`, "not authorized to create onramp orders": the key is
  fine, but Coinbase has not opened the Apple Pay order API to the project.
  That happens when Coinbase approves the access application; until then
  every live quote and order is refused, while the sandbox keeps answering.
  Turn `NEXT_PUBLIC_COINBASE_ONRAMP_ENABLED` off and run the live check
  (section 8).

### `COINBASE_TIMEOUT` or `COINBASE_NETWORK_ERROR`
- Confirm outbound network from server is healthy.
- Consider raising `COINBASE_ONRAMP_REQUEST_TIMEOUT_MS` moderately.
- Verify Coinbase API status.

### Popup blocked in frontend
- Browser blocked new window.
- Prompt user to allow popups and retry.

## 8. Operational Guardrails

Before enabling Coinbase in production:
1. Keep `NEXT_PUBLIC_COINBASE_ONRAMP_ENABLED=false` until signoff, **and
   until the live check says OPEN**:

   ```bash
   npm run check:coinbase-live -- --key-file <key file> --destination <a Sui address you control> --domain <the site's host>
   ```

   It asks Coinbase for one price quote in the sandbox and one in live mode,
   through the app's own service class. A quote creates no order and moves no
   money. Exit 0 and "Live orders are OPEN" is the only pass. "CLOSED" means
   Coinbase has not opened live orders to the project yet (the portal's
   "test transactions while you wait" do not cover this API): with the switch
   on, every member who tapped Continue would only see "try again".
2. Validate API route responses from staging with real environment values.
3. Confirm logs include correlation IDs and no secrets.
4. Keep MoonPay fallback active.

