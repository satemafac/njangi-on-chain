# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Compliance invariants (check EVERY money-touching PR)

The legal posture ("non-custodial coordination software" — see
`docs/compliance-roadmap-cex-dex-non-kyc.md` §0) rests on five invariants.
A PR that breaks one is a regulatory event, not a feature:

1. **No custody** — no operator/admin function may direct user funds.
2. **No fiat** — funding is CEX transfer or partner-hosted ramps only.
3. **No fees on fund flows** — revenue is the coordination SaaS
   subscription, never a cut/spread on contributions, payouts, or swaps.
4. **No yield/investment features** — the yield module was retired;
   "grow your pot" features require counsel review BEFORE design.
5. **Neutral DEX routing** — member-initiated swaps only, no routing fee.

Also: user-facing copy must pass `npm run check:copy` (no
interest/returns/yield vocabulary — enforced in preflight), and the OFAC
screen (`src/lib/sanctions.ts`, `docs/sanctions-program.md`) must stay
default-ON.

## Development Commands

### Move Smart Contracts
```bash
# Build contracts
cd move && sui move build

# Run tests
cd move && sui move test

# Build and publish (interactive script)
cd move && ./build_and_test.sh

# Build only (skip publishing)
cd move && ./build_and_test.sh --build-only
```

### Frontend Development
```bash
# Development server with Turbopack
npm run dev

# Production build
npm run build

# Start production server
npm start

# Linting
npm run lint
```

## Architecture Overview

### Core System Integration
This is a **non-custodial rotational savings coordinator** built on Sui blockchain.
Phase 1 ships three subsystems:

1. **zkLogin Authentication**: Social OAuth (Google/Facebook/Apple) → zkProofs → Sui addresses via Enoki service. Server holds no persistent ephemeral key material.
2. **Move Smart Contracts**: Per-circle escrow + permissionless `trigger_payout`/`claim_payout`. No admin discretionary fund movement; member-initiated recovery only.
3. **Partner-led fiat ramps**: Coinbase Onramp, MoonPay, and Transak hosted widgets. Njangi never settles fiat directly.

### Key Components

**Move Contracts (move/sources/)**:
- `njangi_core.move`: Time utilities, decimal scaling, currency conversion
- `njangi_circles.move`: Circle lifecycle, rotation logic, treasury management
- `njangi_cycle_escrow.move`: Per-round escrow: contributions, recipient-pull collection, refunds
- `njangi_custody.move`: Wallet primitives; only package-internal code can move funds
- `njangi_price_validator.move`: Exact-type AssetRegistry; no substring oracle matching
- `whatsapp_integration.move`: On-chain anchors for Walrus-encrypted PII (no plaintext)

**Frontend Services (src/services/)**:
- `enokiZkLoginService.ts`: zkLogin auth + zkProof-backed transaction signing
  (gas sponsorship is ON for the testnet pilot, behind
  `GAS_SPONSORSHIP_ENABLED`: Enoki pays the network fee for the USDC
  security deposit and, through the round panel's sponsor-first signer
  (`src/lib/sponsored-first-signer.ts`), for opening a round (SUI or USDC,
  including the re-open after a refunded round), paying a USDC share,
  collecting, advancing and expired-claim refunds, and for how deposits come
  back: the emergency stop (the proposal and the votes), the
  recovery it unlocks, the auto-release, and the admin's Return Deposit &
  Remove Member (`src/lib/recovery-sponsorship.ts`). A SUI share is never
  sponsored: it is split from the gas coin, which under sponsorship is the
  sponsor's. Every decline falls back to the member's own gas; verify
  with gas owner != sender. Which rule applies is read from the PTB's Move
  calls (`src/lib/sponsorship-class.ts`): money coming BACK to
  a member (collect, share refunds, deposit refunds, the planned close, and
  the stop, votes, recovery and auto-release that release deposits), and a
  shared goal's payout, refunds and cancels (`src/lib/goal-sponsorship.ts`,
  billed to the pool's id), is sponsored in every circle; everything else needs the circle admin's
  Premium, and a PTB mixing the two gets the Premium rule. Mainnet follows
  the same two rules (founder's decision, 2026-12-27); counsel should
  confirm before mainnet goes live.
  Everything else is paid by the user's own zkLogin account. The Enoki
  private key stays server-side: salt/zkProof behind `/api/zkLogin`,
  sponsorship behind `/api/sponsor/*`)
- `coinbase-onramp-service.ts`, `moonpay-service.ts`, `transak-service.ts`: Fiat ramp adapters
- `whatsapp-registry-service.ts`: Off-chain index for the on-chain Walrus pointers

**PII Storage**:
- `src/lib/walrus-pii.ts`: AES-256-GCM encrypts WhatsApp routing data and uploads
  to Sui Walrus. Only the resulting blob ID + opaque nonce are anchored on chain.

### Transaction Flow Pattern
```
Frontend → zkLogin API (/api/zkLogin) → Move Contract → Event Parsing → UI Updates
```

### Development Workflow Rules

**Move Contract Development**:
- Always `cd move` before building/testing contracts
- Use `./build_and_test.sh` for comprehensive build/publish/test cycle
- Package ID updates automatically sync to `.env.local` as `NEXT_PUBLIC_PACKAGE_ID`
- Never hand-edit `move/Move.toml` — it is a copy of `move/config/{testnet,mainnet}.toml`.
  Switch networks with `bash move/scripts/switch-network.sh {testnet|mainnet}` and
  verify the active manifest with `npm run validate:move-network` (CI guard).
- **Package lineage**: object TYPES stay pinned to the ORIGINAL package id
  (testnet `0x89cddf4d…`); CALLS and `devInspect` must target the LATEST
  version (`NEXT_PUBLIC_TESTNET_PACKAGE_ID`). The authoritative "what is live"
  is the UpgradeCap `0xc590f7b3…` (`package` / `version` fields), not
  `move/Published.toml` — a publish does not update that file by itself.
- **After ANY Move upgrade, six things must move together or chain and
  source drift**: merge the branch you published from, bump
  `move/Published.toml` (`published-at`, `version`), bump the in-code
  lineage table in `src/lib/package-lineage.ts`, re-exported by
  `src/lib/circle-chain.ts` (`publishedAt`; keep every
  version that DEFINED types/events reachable — `getPackageLookupIds` feeds
  event filters keyed by defining package), add the version to the approved
  list `src/config/approved-contracts.json` (tests fail if the three
  disagree), set the new id in `.env.local`
  AND the Vercel Production env (a Move publish never redeploys the web app —
  verify with a bundle fingerprint), then run any repair entrypoints the
  release introduced. Merge BEFORE setting the Vercel id: a Vercel build
  refuses a package id that is not on the approved list (see "Contract
  monitor and approved list" below). On 2026-09-06 v7 (`0x9250490b…`, PR #19)
  was published ~1h before the merge and the env flip; the gap is recorded in
  the `testnet-package-v7-drift` memory.
- Publish one PR per upgrade and merge it before the next one: building v8
  from a tree that never contained v7's code is how upgrades get lost.

**zkLogin Integration**:
- Salts and zkProofs both come from Enoki: `src/services/enokiZkLoginService.ts`
  calls `/v1/zklogin` (salt) and `/v1/zklogin/zkp` (proof). There is no local
  prover or salt service to run; every sign-in, local or deployed, needs the
  server-only `ENOKI_API_KEY_TESTNET`/`ENOKI_API_KEY_MAINNET` for the active
  network.
- zkLogin session state persists across OAuth flows
- Address generation is deterministic based on social identity

**Cetus Integration** (swap routing only):
- Used for non-custodial token swaps when a member needs to convert one
  asset into the circle's contribution currency. Not used for yield.

**Fiat ramps**:
- Partner-led; Coinbase + MoonPay + Transak. See `src/components/RampPicker.tsx`
  for geo-aware selection. The protocol contract is non-custodial; ramps run
  KYC and AML checks under their own licenses.

### Database Integration
- Primary: Sui blockchain (financial data, circle state)
- Secondary: SQLite/PostgreSQL (join requests, UI preferences)
- Session persistence via file-based zkLogin state

### Testing Strategy
- Move contracts: `sui move test` for unit tests
- Frontend: Uses real testnet integration for development
- zkLogin: there is no isolated auth stack; every sign-in, local or E2E, calls
  Enoki with the active network's key
- Live E2E on production testnet follows `docs/e2e-browser-runbook.md` with
  three Google-signed-in accounts (admin, MEMBER-1, MEMBER-2 on circle
  `0xa3fada18…`). Hard-won rules:
  - A healthy signature is ZERO `/api/zkLogin` POSTs; the signer lives in
    tab-scoped `sessionStorage['njangi.zklogin.signer']`. In the Browser pane
    the `navigate` tool re-creates the tab and wipes it — move between pages
    with `location.assign(...)` from `javascript_tool` instead. Google's
    account chooser only takes coordinate clicks at `preset: desktop`.
  - Open a round ONCE and wait. Since v8 the contract refuses a second open
    of the same round (abort 234 `E_ROUND_ALREADY_OPEN`, verified live) and
    the panel holds an in-flight lock, but the orphan escrow #4 from the
    pre-guard days is still in this circle's history. When polling, read the
    LAST entry of the circle's `escrow_history` dynamic field, never an
    escrow id captured earlier.
  - Admin round controls live on `/circle/<id>/manage` (the contribute page
    never passes `showAdminOpenButton`). The open button is gated on deposits
    HELD (`src/lib/deposit-status.ts`): before v7, `resume_cycle` cleared
    `deposit_paid` while balances stayed in custody and the contract refused a
    re-deposit (abort 21). v7 keeps the flags across laps and
    `reconcile_deposit_paid` repairs circles that resumed under v6;
    contributions and claims never check the flag.
  - `current_cycle` counts laps, not rounds; `current_position` is the
    recipient pointer; `paused_after_cycle` flips when the last member of a
    lap collects and the pointer stays on them. Admin flow at end of lap:
    Resume Cycle → Open the next round.
  - Assert contract behaviour without signing via
    `devInspectTransactionBlock` (abort codes: 21 deposit already paid,
    55 circle active, 58 not paused, 205/206 already finalized/claimed,
    207 not recipient, 221 already advanced, 222 not finalized, 223 claim
    not expired). Read chain state from publicnode (object reads only —
    `queryEvents` 429s/fails there and blockvision rate-limits the app).
  - The dashboard's round scanner (`NjangiRoundAlerts`) reads a circle's
    `is_active` first and skips discovery for inactive circles; only an
    explicit `false` skips — an unreadable flag still ends up reported as
    "we couldn't check N of your circles", never as "nothing due".
- **Shared URLs are judged by crawlers, not browsers.** A link card
  (WhatsApp, iMessage, Facebook) is built from the SERVER-rendered `<meta>`
  tags; anything a page sets after hydration is invisible to it. Any URL
  people share (`/circle/<id>/join` above all) must emit its `<Seo>` from
  `getServerSideProps` on EVERY render path, including loading and error
  branches (`src/lib/invite-preview.ts` is the pattern). Verify with
  `curl -s -A "facebookexternalhit/1.1" <url> | grep og:title` — and only
  on production: Vercel preview deployments are SSO-gated (302 to
  `vercel.com/sso-api`). Messaging apps cache cards per link, so a link
  pasted before a fix keeps its old card until shared fresh.

### Environment Configuration
Key environment variables:
- `NEXT_PUBLIC_PACKAGE_ID`: Auto-updated by build script
- `ZKLOGIN_SESSION_ENC_KEY`: encrypts zkLogin sessions at rest (AES-256, 32
  bytes, hex or base64; `npm run generate:secrets` fills it in, and
  `npm run validate:env` requires it once `DATABASE_URL` is set)
- `ENOKI_API_KEY_TESTNET`/`ENOKI_API_KEY_MAINNET`: Enoki key for zkLogin salts
  and zkProofs (server-only; the old `NEXT_PUBLIC_ENOKI*` names put it in the
  browser bundle, are no longer read, and fail `npm run validate:env`)
- Various API keys for Cetus, NAVI

## Claude Code Skills

Project-specific slash commands available in `.claude/skills/`:

- `/test-contracts` - Run Move contract test suite
- `/build-deploy` - Build and optionally deploy contracts
- `/verify-circle` - Check circle state on-chain
- `/check-env` - Validate environment configuration
- `/deploy-testnet` - Full testnet deployment workflow
- `/cinematic-reel` - iPhone-ad-quality 3D brand films / Reels (three.js on the GPU,
  Gemini TTS voice, Lyria score cued to picture); "Circles of the World" episodes

(The yield module and its skill were retired in the Phase 1 compliance redesign.
`/start-zklogin` went with the local Docker prover: Enoki serves salts and
zkProofs.)

## Troubleshooting Guide

### Move Contract Issues

**Build Failures**:
- Ensure you're in the `move/` directory
- Check Sui CLI version: `sui --version` (requires v1.0+)
- Verify dependencies in `Move.toml`
- Clear build cache: `rm -rf build/`

**Test Failures**:
- Time-related tests may fail due to clock synchronization
- Check test constants match contract parameters
- Verify test gas budget is sufficient
- Run individual tests: `sui move test --filter test_name`

**Deployment Issues**:
- Confirm wallet has sufficient SUI for gas
- Check network connectivity to Sui RPC
- Verify package dependencies are published
- Use `--skip-dependency-verification` only for testing

### Frontend Issues

**zkLogin Not Working**:
- There is no local service to restart; salt and proof come from Enoki.
  "Enoki API key is required" means the active network's
  `ENOKI_API_KEY_TESTNET`/`ENOKI_API_KEY_MAINNET` is unset
  (`npm run validate:env` checks it). "Enoki zklogin service error" (salt) and
  "Enoki zkp service error" (proof) carry Enoki's status and response body.
- Never "fix" a login by changing an OAuth client id or the Enoki application:
  either one moves users to new addresses (see "Address-affecting
  configuration" below).
- Clear zkLogin session state in browser
- Check `ZKLOGIN_SESSION_ENC_KEY` in .env.local: without it, sessions cannot be
  stored once `DATABASE_URL` is set

**Fiat Ramp Errors**:
- Verify provider is enabled: `NEXT_PUBLIC_COINBASE_ONRAMP_ENABLED`,
  `NEXT_PUBLIC_MOONPAY_ENABLED`, `NEXT_PUBLIC_TRANSAK_ENABLED`
- Check signed-URL secret keys are set server-side (`MOONPAY_SECRET_KEY`,
  `TRANSAK_API_SECRET`)
- Inspect webhook payload signatures via `pages/api/onramp/<provider>/webhook.ts`
- `COINBASE_AUTH_FAILED` is not always a bad key. Coinbase answers 403
  `forbidden` ("not authorized to create onramp orders") to every LIVE quote
  and order until it approves the project's access application, while the
  sandbox keeps working (seen 2026-12-20). The log line's `upstreamStatus`,
  `upstreamErrorType` and `upstreamErrorMessage` say which it is. Before
  `NEXT_PUBLIC_COINBASE_ONRAMP_ENABLED` goes on, `npm run check:coinbase-live`
  must say OPEN (`docs/coinbase-onramp-setup-operations.md`, section 8).

**Testnet SUI for new accounts (no in-app faucet)**:
- The dashboard's testnet banner links to `https://faucet.sui.io/?address=<addr>`.
  That is the only path: since 2026-09 Sui's public faucet gates every
  request on a browser-side proof-of-work challenge (a WASM miner in a web
  worker) plus Cloudflare's bot check, and the bare `/v2/gas` API answers
  429 with a moving `retry-after` from ANY IP — waiting it out never yields a
  token. The community faucets are captcha forms or paywalled.
- The in-app `POST /api/faucet/drip` + "Get test SUI" button (2026-06 →
  2026-09-23) were removed for that reason; do not reintroduce a drip that
  calls the public faucet, and do not automate its proof-of-work or Turnstile
  (that is anti-bot machinery). If one-click gas is wanted again, the options
  are a project-funded testnet drip from a server-held key, or Enoki gas
  sponsorship (built, behind `GAS_SPONSORSHIP_ENABLED`).
- Rule kept from that work, for any rate limit guarding a fallible upstream:
  `peekRateLimit` → do the work → `consumeRateLimit` on success
  (`src/lib/rate-limit.ts`). Never consume-then-do.

**RPC Connection Issues**:
- Use `sui-rpc-failover` service for reliability. Signing paths take
  `getSigningSuiClient(network)` (`src/lib/signing-sui-client.ts`), never
  `new SuiClient({ url })` (a test enforces it). It builds, submits and
  confirms through `@mysten/sui` 2.x (installed as the alias
  `@mysten/sui-v2`: Sui gRPC, then GraphQL) and only then JSON-RPC, and maps
  results and abort errors back to the JSON-RPC text the app parses
  (`src/lib/v2-tx-mapping.ts`). 2.x is ESM-only: import it ONLY from
  `src/lib/v2-sui-client.ts`, lazily, never in code Jest loads.
- Every testnet JSON-RPC endpoint can be down at once (2026-10-15). Sui's
  GraphQL (`graphql.testnet.sui.io`) and gRPC kept answering; what still
  breaks and the ranked fix list are in `docs/sui-rpc-outage-plan.md`.
- Check Sui testnet status: https://status.sui.io
- Verify RPC endpoints in configuration
- Implement retry logic for transient failures

### Operations

**⚠️ Address-affecting configuration (read before changing any)**:
A zkLogin address is derived from `(issuer, audience, sub, salt)`. Changing
any of these gives the same social login a DIFFERENT Sui address — silently,
with no error and no migration path:
- `NEXT_PUBLIC_{GOOGLE,FACEBOOK,APPLE}_CLIENT_ID` — becomes the JWT `aud`.
- The OAuth provider itself — Google, Facebook and Apple logins are three
  SEPARATE identities (different `iss`/`sub`) even for the same human, so
  each provider button resolves to its own wallet.
- The Enoki application — deleting/recreating the app resets its salts.

The old address keeps its circles, security deposits and funds, and no future
login reaches it. Recovery means restoring the previous salt source, which
re-orphans anyone onboarded since. **On mainnet this is permanent user fund
loss, not an inconvenience.**

**Rotating an Enoki API key does NOT change the salt.** Enoki derives the
salt per user per application, exactly as its docs say; keys within the same
app all resolve the same salt, so key rotation is a plain credential refresh.

An earlier version of this section claimed the opposite, from a 2026-08-02
misdiagnosis: circles created on rotation day (2026-07-04) belonged to
`…92b680` and everything after to `…9de17d`, which was read as the salt
moving with the key. The append-only `legal_acceptances` table later showed
those two addresses were NEVER the same identity — `…92b680` is the operator's
FACEBOOK login (15-digit numeric `sub`, Facebook `aud`) and `…9de17d` their
GOOGLE login; the rotation-day flip was a provider switch that coincided with
the new key's creation date. Cross-rotation stability is directly evidenced:
`…9de17d` was first recorded 2026-06-15 (old-key era) and resolves identically
today; `…92b680` has been continuously active since 2025-05-26 across the
rotation. When an unfamiliar address appears for "the same user", check the
provider first (sub/aud formats in `legal_acceptances` or
`zklogin_address_bindings` identify it) before suspecting salt drift.

Practical consequences:
1. A leaked key can be revoked without stranding anyone — rotation is safe.
   (The 2026-07-04 rotation of the leaked `9b2ce…` key stranded no addresses;
   that key can be deleted from the Enoki portal.)
2. Keep keys out of screenshots, bug reports, and support threads, and never
   put one in a `NEXT_PUBLIC_*` var — that inlines it into the browser bundle,
   which is exactly how `9b2ce…` leaked (fixed in `8165cd4`).
3. Address drift IS detected now: `src/lib/zklogin-address-bindings.ts`
   (shipped `8d8a149`) keeps an append-only (iss, sub) → address history
   and warns on login when a returning identity resolves to a new address
   (`AddressDriftGate`, a dismissible modal). Only requests that pass
   through the server can be refused, with 409 `ADDRESS_DRIFT_BLOCKED`:
   circle join requests, the three ramp sessions and WhatsApp circle
   linking. Circle creation and contributions are signed in the browser
   and go straight to the chain, so no server gate covers them; whether
   they need one is an open product decision. (`assertNoAddressDrift`
   exists, but nothing calls it: each route reads `getDriftStatusFor*`.)
   Claim, refund and recovery are never refused, and detection fails open
   when the bindings table cannot be read. It deliberately treats
   providers as distinct identities, so Facebook-you and Google-you never
   trip it.
4. What users still lack is a provider badge next to the signed-in address —
   without it, one human with two provider logins reads their own second
   wallet as a stranger's.

**Contract monitor and approved list** (`docs/contract-monitor.md`):
- `src/config/approved-contracts.json` is what "approved contract" means.
  Three things read it through `scripts/lib/contract-guard.ts`: the build
  gate (`scripts/approved-contract-gate.cjs`, called from `next.config.js`:
  a Vercel build THROWS on an unlisted package id for the active network, and
  on any id while that network's entry is `null`, as mainnet's is until the
  fresh lineage is listed), the scheduled monitor
  (`scripts/contract-monitor.mjs`, `.github/workflows/contract-monitor.yml`,
  started about every 10 minutes by `monitor-ticker.yml`, no secrets; GitHub's
  own cron runs hours late, see `docs/monitoring-schedule.md`) and the site
  (`/contract`, `/api/contract-status`, `ContractChangeGate`).
- The monitor reads the lineage's UpgradeCap (newest package, version,
  holder) and the watched admin objects over Sui GraphQL, plus the package
  the live site reports. Exit 1 = act now, exit 2 = could not read the chain
  (never treated as all clear). A critical finding opens a "Contract
  monitor alert: <CODE>" issue (one per code while open);
  `CONTRACT_ALERT_WEBHOOK` adds Slack/Discord on every red run. Right after
  a legitimate publish it reports `UPGRADE_NOT_APPROVED` until the upgrade
  PR merges: close that issue once it has.
- A push to main that edits the list opens an "Approved contract list
  changed" issue: close it when the change was yours.
- None of this stops whoever holds the UpgradeCap from publishing code that
  acts on existing circles; it detects it. Prevention is the custody of the
  cap (mainnet: the multisig in `docs/mainnet-publish-scope.md`). When the
  cap or a registry admin is handed over, update `upgradeAuthority` /
  `watched` in the list in the same change, or the monitor alerts.
- Handing the cap and the admin roles to a 2-of-3 multisig (not done on any
  network yet) follows `docs/upgrade-key-multisig.md`: other roles first,
  the UpgradeCap last, because its holder can repair every other role.
  `node scripts/upgrade-key-check.mjs holders --multisig <address>` prints
  who holds each role; `… upgrade-tx` is what a signer runs before signing
  an upgrade. A multisig-signed publish or upgrade does NOT rewrite
  `move/Published.toml` (checked on a local network, CLI 1.86.0): edit
  `published-at` and `version` by hand, or the next upgrade fails its dry
  run with `PackageIDDoesNotMatch`.

**Vercel deploy (web app)**:
The app is hosted on **Vercel**; production Postgres is **Neon**. The Move
publish runbook below is separate (it ships contracts, not the web app).
0. After ANY database migration or swap, run `npm run bootstrap:sanctions`
   (or the cron-secret curl in `docs/sanctions-program.md`). `migrate:postgres`
   creates the sanctions tables but does not populate them, and an empty list
   means screening CANNOT RUN — every fail-closed surface (circle join, ramp
   session) refuses with `SCREENING_UNAVAILABLE` until the list is loaded.
1. Provision a Neon Postgres database; set `DATABASE_URL` (Neon URLs include
   `?sslmode=require`). Run `npm run migrate:postgres` against it before the
   first deploy — idempotent; it also adds the `walrus_end_epoch` column to
   `whatsapp_phone_index` and creates `walrus_renewal_audit`.
2. Set env vars in the Vercel project (see `.env.example`). Server-only secrets
   (`ZKLOGIN_SESSION_ENC_KEY`, `WALRUS_PII_MASTER_KEY`, `INTERNAL_NOTIFY_SECRET`,
   `CRON_SECRET`, `ENOKI_API_KEY_TESTNET`/`ENOKI_API_KEY_MAINNET`, ramp secrets)
   must NOT carry the `NEXT_PUBLIC_` prefix so Next.js keeps them off the client
   bundle. `RENEWAL_THRESHOLD_EPOCHS` (default 2) is an optional knob for the
   Walrus renewal cron. Never replace `WALRUS_PII_MASTER_KEY` in place: every
   stored WhatsApp link opens only with the key that sealed it. Rotate it with
   `WALRUS_PII_PREVIOUS_MASTER_KEY` (`docs/environment.md`, "Rotating the
   WhatsApp PII keys"). `WALRUS_LOOKUP_SALT` has no rotation path at all.
3. Cron jobs are declared in `vercel.json` and run on Vercel's scheduler; each
   authenticates with `CRON_SECRET` via a timing-safe bearer check and uses the
   fenced-lease machinery in `src/lib/cycle-finalized-cron.ts`:
   - `/api/cron/cycle-finalized` (every 15 minutes, Sui-first probe gated by
     `src/lib/cron-event-probe.ts`) — the your-turn WhatsApp nudge, keyed to
     the `ContributionRecorded` that fills a round's pot and skipped once the
     escrow is claimed or refunded. Not `CycleFinalized`: the Collect button
     emits that in the same tx that pays the recipient.
   - `/api/cron/whatsapp-circle-events` (every 15 minutes, Sui-first probe
     gated) — circle lifecycle relays.
   - `/api/cron/walrus-renewal` (daily, `0 3 * * *`) — renews Walrus PII blobs
     before expiry (tracked via `walrus_end_epoch` in Postgres). End epochs are
     WALRUS epochs (a day on testnet, two weeks on mainnet), read from the
     Walrus System object by `src/lib/walrus-epoch.ts`; never compare them with
     the Sui epoch (`docs/environment.md`, "Walrus blob renewal").
4. Vercel runs `next build`; the active Sui network is `NEXT_PUBLIC_SUI_NETWORK`.

Heroku is retired: Vercel is the only deploy target. The `Procfile`,
`.slugignore`, root Dockerfiles and Heroku runbooks were deleted on
2026-10-01, and the Vercel crons above replaced the old worker dynos.

**Publish runbook (testnet)**:
1. `npm run validate:move-network` — Move.toml byte-equal to canonical
   testnet config.
2. `npm run preflight` — TypeScript + lint + Move build clean.
3. `npm run migrate:postgres` — creates the seven application tables.
   Idempotent; safe on a fresh DB or an existing one.
4. `npm run generate:secrets` — fills any missing
   `WALRUS_PII_MASTER_KEY`, `WALRUS_LOOKUP_SALT`,
   `COMPLIANCE_REF_HMAC_SALT`, `INTERNAL_NOTIFY_SECRET`,
   `COMPLIANCE_ISSUANCE_SECRET`, `LEGAL_ACCEPT_IP_SALT`,
   `RATE_LIMIT_KEY_SALT` in `.env.local`. Existing values are
   preserved.
5. `bash move/scripts/switch-network.sh testnet` if not already there.
6. `bash move/build_and_test.sh` — builds, publishes, captures the
   package id into `.env.local`, then prompts to run the post-publish
   bootstrap. Answer `y` so the script auto-calls
   `whatsapp_integration::init_registry`,
   `njangi_price_validator::init_registry`, and captures the
   `AttestorCap` object id minted by `njangi_compliance::init` and the
   `ComplianceConfig` id that `init` shared.
7. `npm run validate:env` — confirms every required active-network id is
   populated, including the new `NEXT_PUBLIC_TESTNET_NJANGI_ATTESTOR_CAP_ID`
   and `NEXT_PUBLIC_TESTNET_NJANGI_ASSET_REGISTRY_ID`.
8. Start the app (`npm run dev`) and run `npm run smoke:testnet` against
   it. Six steps; expect all PASS.
9. Manual UX walk-through: open `/admin/compliance`, confirm the queue
   + stale list + recent notifications render. Open
   `/circle/<id>/contribute`, confirm the "Link your WhatsApp" prompt
   shows when the circle has no link.
10. Re-run `npm run preflight` once more before pushing.

**Testnet package versions** (read the UpgradeCap `0xc590f7b3…` for truth):
| version | package id | contents / status |
|---|---|---|
| 1 | `0x89cddf4d…` (original; all object types) | published 2026-06-12, tx `4QJj9JMD…` |
| 2 | `0x5065df51…` | `njangi_goal_pool`; published 2026-06-15, tx `EeT4TtK8…`; superseded the same day |
| 3 | `0x5578b73b…` | goals by amount and date; published 2026-06-15, tx `AS55AtXX…`; superseded 2026-08-02 |
| 4 | `0x1a5fd487…` | rotation order locked mid-cycle; published 2026-08-02, tx `2YA7LLiG…`; superseded 2026-08-20 |
| 5 | `0x98896667…` | a running circle can join mid-rotation (migration ledger in a dynamic field); published 2026-08-20, tx `9qZkhw1H…`; superseded 2026-08-23 |
| 6 | `0x859e3add…` | Circle Record v1.1 timed entries (defines the types `timedEntriesPackageId` anchors); published 2026-08-23, tx `8i3i3H8s…`; superseded 2026-09-06 |
| 7 | `0x9250490b…` | PR #19 (`resume_cycle` keeps deposits, `reconcile_deposit_paid`); published 2026-09-06 19:14Z, tx `HXPdLZJB…`; superseded the same night |
| 8 | `0x401ed420…` | PR #20 (open-round marker, abort 234 `E_ROUND_ALREADY_OPEN`, `release_open_round`); published 2026-09-07 00:17Z (20:17 EDT on 09-06), tx `H87Dirpn…`; guard verified live in lap 5; `NEXT_PUBLIC_ESCROW_ROUND_GUARD_ENABLED=true`; superseded by v9 the same night |
| 9 | `0xf8afd3df…` | PR #14 (`create_circle` stores the real custody `wallet_id`; `create_custody_wallet_returning_id`); published 2026-09-06 with `sui` 1.79.0, tx `Ap9Xpvx2…`, from `main` 5864d5f; superseded by v10 |
| 10 | `0x1ee9995c…` | PR #83 (`finalize_and_redeem*` collects an already-finalized round: same guards as `redeem_claim`, a finalized round's stray `Claim` is void, 206); published 2026-10-03 with `sui` 1.81.0, tx `Ew6fu3Am…`, ~0.77 SUI; `NEXT_PUBLIC_ESCROW_FINALIZED_COLLECT_ENABLED=true`; defines no new types; superseded by v11 |
| 11 | `0x5f71b5c8…` | PR #109 (circles pin their coin and amounts, `create_circle_with_asset<T>`; security deposits are per-member records in the circle's custody wallet, `post_security_deposit<T>`; stop once, then `refund_asset<T>` per coin; `adopt_asset_policy<T>` converts older circles; opens need a running, unpaused circle, 236/237; retired entrypoints abort 89; AssetRegistry blessed by the UpgradeCap); published 2026-10-05 with `sui` 1.81.0, tx `36HdQaWL…`, ~0.77 SUI; registry setup tx `66SxWiGE…` (SUI roles 3; USDC registered, roles 7, Pyth USDC/USD feed, display-only); `NEXT_PUBLIC_V11_ENABLED=true` must flip together with the package id; defines new types and events (`assetTermsPackageId`); superseded by v12 |
| 12 | `0xa6817276…` | commit `1f3346ed` (a round's due date is floored at open time + 7 days, `MIN_ROUND_WINDOW_MS`, so a late-opened round is never born cancellable; one member, one seat, `E_DUPLICATE_ROTATION_SEAT` 94, and `set_rotation_position` moves a seated member; the planned close `complete_circle`: admin, paused at the end of a lap, no open round, 57 / 95 / 93, records a `CircleCompletion` dynamic field and emits `CircleCompleted`, then `refund_asset<T>` / `claim_own_refund<T>` return every deposit); published 2026-12-08 15:10Z with `sui` 1.85.2, tx `EX1z5CFe…`, ~1.94 SUI; `complete_circle` verified by devInspect (abort 57 on a running circle; v11 has no such function); no repair entrypoint; the app's "Close the circle" (chains `refund_asset<T>`) needs `NEXT_PUBLIC_CIRCLE_WIND_DOWN_ENABLED=true` set together with the package id; defines new types and an event (`circleCompletionPackageId`); superseded by v13 |
| 13 | `0x3ba09c3a…` | PR #238 (Start, `activate_circle`, requires an active recovery state, abort 96 `E_RECOVERY_NOT_ACTIVE`); published 2026-12-09 21:01Z with `sui` 1.86.0, tx `CNqkjwJc…`, ~1.94 SUI, gas paid from the deployer's address balance; abort 96 verified by devInspect; defines no new types or events; no repair entrypoint; superseded by v14 |
| 14 | `0x5aa5e1a0…` | PR #311 (each round is due a full week, 2 weeks or month after the last, whatever the member count, `njangi_core::next_round_time`; built from v13's source `d1f89fa9` plus `move/releases/testnet-v14/pacing.patch`, not from `main`); published 2026-12-29 21:13Z with `sui` 1.86.1 (protocol 147), tx `961nLMcK…`, ~1.94 SUI; defines no new types or events; no repair entrypoint; the create screen follows `isFullPeriodPace()` once the site's package id is v14; all references point here |

**Package size**: Sui refuses a package object over 102,400 bytes, and neither
`sui move build` nor the Move tests check it (main reached 106,450 on
2026-12-27). `npm run check:move-size` does, in preflight. An upgrade can never
remove a public function or a struct, so after a publish the only room left is
the spare it reports.

**`main` cannot upgrade the testnet lineage**: to fit, `move/` dropped the entry points
v11 retired (abort 89) and the events nothing emits, `njangi_payments` with
them. Sui refuses that as an upgrade of v13, so the code below reaches testnet
only as a fresh lineage. The one exception is v14, below.

**Never compare with `@njangi` on chain**: a publish leaves address constants at
the compiled 0x0. Use `njangi_core::runtime_package_id()`. Move tests cannot
catch this, because there the package really is 0x0.

**Waiting on a publish: launch limits** (`docs/launch-limits.md`): an invite
list and per-coin amount limits on the AssetRegistry, both failing closed
(aborts 113 to 117 in `njangi_price_validator`, 97 in `njangi_circles`), and
a round opens only when every seat holds a deposit (244). Shared goals
(`njangi_goal_pool`) read the same list and limits through `open_goal` and
`contribute_to_goal`; `open`, `open_with_gate`, `contribute` and
`contribute_with_attestation` are gone, and every goal ends within 366
days (523 to 525). Right after that
publish, before any client points at it, run `registry:setup -- set-limits`
and `invite` (or `open-access` on testnet), then set
`NEXT_PUBLIC_LAUNCH_LIMITS_ENABLED=true` with the package id: until the
limits are set nobody can create a circle.

**Also waiting on that publish: member stop votes**: members can call the stop
vote (`propose_emergency_stop`; cooldown abort 99, already paid this lap 101),
`create_circle_with_asset` requires the away protection (102) of at most 365
days (98), and only Start, a new lap and the first open of each round restart
the away period. No repair entrypoint. Set
`NEXT_PUBLIC_MEMBER_STOP_VOTE_ENABLED=true` together with the package id. On
the testnet lineage an organizer can still call v13's
`heartbeat_admin_liveness` directly (old versions stay callable), so there the
member vote is the reliable exit; the fresh mainnet lineage has no older
version.

**One round per period (Testnet v14, published 2026-12-29)**: each round is
due a full week, 2 weeks or calendar month after the last
(`njangi_core::next_round_time`), whatever the member count; v13 divides the
period by the member count. The fresh lineage has it from version 1. For the
testnet lineage it is v13's own source (`d1f89fa9`) plus
`move/releases/testnet-v14/pacing.patch`, published with
`scripts/upgrade-testnet-v14.sh` (dry run unless `--yes`); any later testnet
upgrade starts from there, never from `main`. The app follows
`isFullPeriodPace()` (`src/lib/circle-pace.ts`): true with
`NEXT_PUBLIC_LAUNCH_LIMITS_ENABLED`, or on testnet when the site's package is
an approved version 14 or later, so there is no flag to set. No repair
entrypoint.

For any upgrade use the
CLI: `suiup install sui@testnet -y` when it lags the network (v12 needed
1.85.2 for protocol 144; v13 used 1.86.0; v14 needed 1.86.1 for protocol
147), make sure the deployer that holds the UpgradeCap can pay (v12, v13 and
v14 each cost ~1.94 SUI; the `--dry-run` simulates with a stand-in gas coin,
so it passes even when the real balance cannot; the gas budget must fit in
the address balance OR in the coins, because the CLI does not add the two:
v14's first try failed gas selection with 2.05 + 0.70 SUI against a 2.5 SUI
budget, before signing), then `sui client
upgrade --upgrade-capability <cap from Published.toml>` from `move/` — the
CLI holds the deployer key and rewrites `Published.toml` itself.

**Mainnet (decided 2026-10-18)**: mainnet launches on a FRESH package
lineage; the order is `docs/mainnet-rehearsal.md` (background:
`docs/mainnet-publish-scope.md`). Never use the March 2026 v1 package
`0x7bf52748…`: it is out of `move/Published.toml` and the lineage tables on
purpose. `njangi_upgrade_cap` in `move/config/mainnet.toml` stays `0x0` until
the publish: any other cap named there would keep admin powers over the new
lineage for good (`fresh-check` in `scripts/sync-package-lineage.mjs`).
A compatible upgrade cannot remove public functions, so that lineage
would keep its retired entry points for good. The fresh lineage's
UpgradeCap and its AssetRegistry admin (`transfer_registry_admin`) both
go to the operator multisig before the app points at the package;
`npm run registry:setup -- <status|bless|register-usdc|set-limits|invite|uninvite|open-access|invite-only|transfer-admin|transfer-upgrade-cap>`
(`scripts/registry-setup.mjs`) does those steps dry-run first and signs
only with `--yes`. Any mainnet publish needs the owner's explicit go-ahead.

**Re-running the bootstrap manually**:
`node scripts/bootstrap-package.mjs <packageId>` — re-issues the registry
inits if the env file got out of sync. It keeps a registry env var only if
it points at a live shared registry of `<packageId>`'s lineage. The expected
type comes from the package's type origin table, so passing the latest
upgraded id keeps the live registries. A `0xyour_…` placeholder, an id
missing on that network, or a previous lineage's registry (the `link_circle`
TypeMismatch) gets a fresh `init_registry` and is overwritten. The
`ComplianceConfig` id is kept by the same rule, but anything else is
replaced by the lineage's EXISTING config (the one `init` shared at the
publish, or the one the first `ComplianceConfigCreated` event names), never
by a second one: gated escrows accept only the config they pinned. Only a
lineage with no config (it gained `njangi_compliance` through an upgrade,
where `init` never runs) gets `njangi_compliance::create_config`, signed
with the UpgradeCap from `NJANGI_BOOTSTRAP_UPGRADE_CAP_ID` or
`move/Published.toml`, which the active address must hold. Every check
runs before the first signed call; when a read fails, the script stops with
nothing signed or written. Reads go to Sui GraphQL
(`scripts/lib/graphql-rpc.ts`; a JSON-RPC endpoint can be named in
`NJANGI_BOOTSTRAP_RPC_URL`). `npm run validate:env` rejects placeholder ids
on the active network.

**Cycle-finalized WhatsApp notifier** (deprecated local-dev poller; production
runs the Vercel `/api/cron/cycle-finalized` job above, which no longer shares
its trigger):
- Script: `scripts/cycle-finalized-notifier.mjs`, run by hand against a dev
  server with `npm run notifier:cycle-finalized`; never deploy it as a
  worker. Polls `CycleFinalized` events every `POLL_INTERVAL_MS`
  (default 60s), persists its cursor (Postgres when `DATABASE_URL` is set,
  else the git-ignored `.cycle-finalized-cursor.json`), and POSTs to
  `/api/whatsapp/notify/your-turn` for each new recipient. CycleFinalized
  fires when the recipient collects, so its nudges arrive after the payout
  is gone; use it only to exercise the notify route.
- Required env: `PACKAGE_ID`, `NOTIFY_ENDPOINT` (full URL of the notify
  route), `INTERNAL_NOTIFY_SECRET` (must match the app's),
  `NETWORK` (`testnet`/`mainnet`), `SUI_RPC_URL` (optional override),
  `COIN_DECIMALS`, `COIN_SYMBOL`.

**Compliance attestor console**:
- Page: `/admin/compliance`. Uses the Phase 2 client-side signer, so the
  operator never posts their ephemeral key to the server.
- Required env:
  `COMPLIANCE_REF_HMAC_SALT` (server),
  `COMPLIANCE_ISSUANCE_SECRET` (server, sent by the console as
  `x-internal-auth`; the old `INTERNAL_NOTIFY_SECRET` fallback was removed
  2026-07 — the two secrets are separate concerns now),
  `NJANGI_ATTESTOR_CAP_ID` (ops-side reference of the AttestorCap object),
  `NEXT_PUBLIC_NJANGI_ATTESTATION_ISSUER` (browser-visible issuer pin).
- Flow: enter AttestorCap id + subject + provider case id + TTL → the page
  calls `/api/compliance/prepare-issuance` to hash the policy server-side,
  then signs `njangi_compliance::issue(cap, subject, policy_hash,
  ref_hash, ttl, clock)` locally.

**Build Errors**:
- Clear Next.js cache: `rm -rf .next/`
- Reinstall dependencies: `rm -rf node_modules && npm install`
- Check TypeScript errors: `npm run type-check`
- Verify environment variables are loaded

### Common Patterns

**Adding a New Circle Function**:
1. Update Move contract in `move/sources/njangi_circles.move`
2. Add tests in contract file
3. Run `sui move test` to verify
4. Deploy with `./build_and_test.sh`
5. Update frontend service in `src/services/circle-service.ts`
6. Add UI component in `src/pages/circle/[id]/`
7. Test end-to-end flow

**Adding a Fiat Ramp Provider**:
1. Add `<provider>-service.ts` under `src/services/` with a signed-URL builder
2. Add `pages/api/onramp/<provider>/session.ts` and `webhook.ts`
3. Add `<provider>Launcher.tsx` under `src/components/`
4. Wire into `RampPicker.tsx` (geo-aware ordering)
5. Update `.env.example` with public + secret keys

**Debugging On-Chain State**:
1. Use Sui Explorer: https://suiexplorer.com
2. Query objects: `sui client object <OBJECT_ID>`
3. Check events: `sui client events --package <PACKAGE_ID>`
4. Use `/verify-circle` skill for quick checks

## Quick Reference

### File Locations

**Contracts**: `move/sources/`
- Core utilities: `njangi_core.move`
- Circle logic: `njangi_circles.move`
- Contributions + payouts: `njangi_cycle_escrow.move`
- Custody primitives: `njangi_custody.move`
- Asset registry / oracle gating: `njangi_price_validator.move`
- WhatsApp link anchors (Walrus-backed PII): `whatsapp_integration.move`

**Services**: `src/services/`
- Circle operations: `circle-service.ts`
- zkLogin: `enokiZkLoginService.ts`
- Fiat ramps: `coinbase-onramp-service.ts`, `moonpay-service.ts`, `transak-service.ts`
- RPC failover: `sui-rpc-failover.ts`

**Libraries**: `src/lib/`
- Walrus PII encryption: `walrus-pii.ts`
- Recovery liveness: `recovery-liveness.ts`

**Components**: `src/components/`
- Ramp launchers: `CoinbaseOnrampLauncher.tsx`, `MoonPayLauncher.tsx`, `TransakLauncher.tsx`, `RampPicker.tsx`
- Circle pages: `src/pages/circle/[id]/`

**Tests**:
- Move: In source files with `#[test]`
- Frontend: `src/**/__tests__/`

### Development Workflow

**Daily Development**:
1. Pull latest: `git pull`
2. Run dev server: `npm run dev`
3. Check environment: `/check-env`
4. Run tests before committing

**Making Changes**:
1. Create feature branch
2. Make incremental changes
3. Run relevant tests frequently
4. Use `/test-contracts` for Move changes
5. Commit with descriptive messages
6. Create PR when ready

**Pre-Deployment Checklist**:
- [ ] All tests passing (`/test-contracts`)
- [ ] Linting passes (`npm run lint`)
- [ ] TypeScript compiles (`npm run build`)
- [ ] Manual testing completed
- [ ] Environment variables updated
- [ ] Deployment gas budget confirmed
- [ ] Backup of current package ID

## Best Practices

### Smart Contract Development
- Always test time-dependent logic thoroughly
- Use decimal scaling (1e9) for currency values
- Validate inputs at entry points
- Emit events for all state changes
- Document complex yield calculations
- Test edge cases (zero deposits, max members, etc.)

### Frontend Development
- Use TypeScript strictly
- Handle loading states for blockchain queries
- Implement error boundaries
- Cache RPC responses when appropriate
- Validate user inputs before transactions
- Show clear transaction feedback

### Security Considerations
- Never commit private keys or secrets
- Validate all on-chain data before using
- Implement proper access controls
- Test recovery/upgrade scenarios
- Monitor for unusual activity
- Keep dependencies updated

### Performance Tips
- Batch RPC calls when possible
- Use dynamic fields efficiently
- Implement pagination for large datasets
- Cache static data (pool addresses, etc.)
- Minimize re-renders in React components
- Profile transaction gas costs

## Resources

- Sui Documentation: https://docs.sui.io
- Cetus Protocol: https://cetus.zone
- NAVI Protocol: https://naviprotocol.io
- zkLogin Guide: https://docs.sui.io/build/zk_login
- Sui Explorer: https://suiexplorer.com
- Project Issues: Use GitHub Issues for tracking