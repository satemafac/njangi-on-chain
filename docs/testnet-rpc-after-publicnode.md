# Testnet RPC after publicnode retired JSON-RPC

_Written 2026-10-17. Owner: founder (the provider decision below is yours).
Companions: [sui-rpc-outage-plan.md](sui-rpc-outage-plan.md) (call-site
inventory, ranked plan), [incident-playbook.md](incident-playbook.md)
(Scenario 6)._

## Status (2026-12-15)

Option C below shipped through stage 5. The app no longer needs testnet
JSON-RPC to sign in, read, or sign:
- **Signing** builds, simulates, submits and confirms through `@mysten/sui`
  2.x, on Sui gRPC and then GraphQL (#133).
- **Reads** go through the shared read layer (`src/lib/sui-read.ts`, gRPC then
  GraphQL, with events and transaction history from GraphQL):
  - the circle, pay, manage and join pages (#175, #176);
  - owned objects (#181);
  - the read methods of the pooled client itself (#185). That covers the
    round panel, the round alerts, the crons, the WhatsApp webhook and the
    sponsorship checks;
  - the client `withSuiRpcFailover` hands to its callbacks (#189);
  - transaction history (#195).
- **Wallet balances** read GraphQL first (#144).
- JSON-RPC is now only the last fallback behind each of these.

Checked live on 2026-12-15, no keyless testnet JSON-RPC answered:
- blockvision answered HTTP 502;
- publicnode and Sui's own fullnodes answered "deprecated".

Production still served real circle data, including the invite link's
server-rendered share card.

Left: stage 6 (remove 1.x). Option A is no longer needed. The sections below
are the 2026-10-17 analysis, kept as written. Only the staged order and the
owner actions were updated.

## What changed

| when | what |
|---|---|
| 2026-08 | Sui's own fullnodes stop serving JSON-RPC (`-32601 … JSON-RPC on public fullnodes has been deprecated`). |
| 2026-10-15 | Every testnet JSON-RPC provider fails for hours: publicnode 503 "no available nodes", blockvision `-32603` / 429. Sign-in moves to GraphQL (#128). |
| 2026-10-16 03:51Z | publicnode testnet answers every call with HTTP 200 and `-32000 Sui JSON-RPC endpoint has been deprecated. Please use the gRPC endpoint instead: https://sui-testnet-grpc.publicnode.com:443`. It is a retirement, not an outage. |
| 2026-10-17 03:58Z | Still retired. blockvision testnet: `-32603 Internal error`, or 429 on object reads. Mainnet publicnode and mainnet blockvision both still serve JSON-RPC. |
| 2026-12-15 | blockvision testnet answers HTTP 502. No keyless testnet JSON-RPC is left. The app reads and signs without it (see Status). |

publicnode was the app's testnet primary (the production
`NEXT_PUBLIC_TESTNET_RPC_URL`) and the first shared fallback. Blockvision is now
the **only keyless testnet JSON-RPC** left, and it is failing too. **Every
testnet read and transaction in the app is down.** Sign-in still works,
because it reads the epoch from GraphQL.

Until this branch, the failover made it worse: it recognised only two exact
deprecation phrasings, so publicnode's message counted as a terminal error and
no request ever reached blockvision. That is fixed on
`fix/jsonrpc-deprecation-failover`: a retired JSON-RPC surface now fails over
and is skipped for 10 minutes. With publicnode first, as in production, the
live result was:
- `main`: publicnode → stop.
- branch: publicnode → blockvision, and later requests go straight to
  blockvision.

That restores failover, not reads, because blockvision is failing too.

## What still works (live, 2026-10-17)

The same probe ran against each endpoint: the activation-test circle
`0x7beabc6c…`, its escrow `0x991287f5…`, and the testnet admin `0xe833…9de17d`
(balance 4331941081 MIST). It covered reads, building a transaction with that
escrow as an input, simulating it, and submitting it with a zero-filled
signature, which must be rejected. Nothing was signed or executed.

| endpoint | SDK 2.36 | SDK 1.45.2 |
|---|---|---|
| **Sui fullnode gRPC** `https://fullnode.testnet.sui.io:443` | reads ✓ (object, balance, owned objects, dynamic fields, gas price), build ✓, simulate ✓, execute ✓ (bad signature rejected). A 10-day-old transaction is **not found**: history is pruned | reads ✓; **can't build** ("Transaction resolution is not supported with the GRPC client") |
| **Sui GraphQL** `https://graphql.testnet.sui.io/graphql` | everything ✓, including the 10-day-old transaction and event history (back to 2026-07-04) | reads mostly ✓, `getBalance` broken against today's schema; **can't build** |
| **publicnode gRPC** `https://sui-testnet-grpc.publicnode.com:443` | ✗ every call: `invalid gRPC request content-type "application/grpc-web-text"`. It speaks native gRPC only, not gRPC-web, so **browsers can't use it** | ✗ same |
| **blockvision JSON-RPC** (testnet) | n/a | n/a. `-32603 Internal error` / 429 |
| the app's SDK, **1.30.1** | n/a | no gRPC client; its GraphQL client targets the old schema and fails every read |

Two more facts decide the migration's shape:

- **SDK 2.x returns parsed JSON** for object contents (`include: { json: true }`),
  not just BCS. Moving off JSON-RPC is therefore mechanical, a change of read
  shape: `content.fields.x` becomes `json.x`, nested structs lose their
  `{ type, fields }` wrapper, and a `UID` is a plain string.
- **That JSON is identical over gRPC and GraphQL.** Compared key by key for
  the circle and the escrow above: identical. So one migration gets fast gRPC
  for current state and execution, GraphQL for history, and failover between
  them, all with the same shapes.

Both Sui endpoints answer browser requests (`access-control-allow-origin: *`)
and need no key.

Dependency note: the current `@mysten/enoki` (1.3.0, used server-side for
gas sponsorship) requires `@mysten/sui` ^2.36, so the SDK and Enoki move
together. `@mysten/dapp-kit` (installed, unused) also requires 2.x and can
simply be removed, as can the unused `@mysten/sui.js` 0.54 code.

## Options

**A. A keyed JSON-RPC provider for testnet (bridge).** Put a paid or keyed
provider in `NEXT_PUBLIC_TESTNET_RPC_URL` (Vercel, all environments):
QuickNode, Shinami, Ankr, BlockPI or Chainstack. There's no code change, and
the app works again within hours.
- *Against:* it buys more of an API that is being retired. Sui's own nodes
  dropped it, and publicnode followed eight weeks later. Expect providers to
  keep narrowing it.
- *Against:* it costs money, and a key in a `NEXT_PUBLIC_*` variable is
  visible in the browser. Use a provider with origin allowlisting, or a
  key-restricted plan.
- *Your call* (see "Owner actions").

**B. A GraphQL adapter that rebuilds JSON-RPC shapes (plan item 4).** No
longer recommended. SDK 2.x now gives the JSON directly, so the adapter would
be throwaway work. It would also not restore transactions: SDK 1.30's
transaction builder still needs JSON-RPC (`dryRunTransactionBlock`,
`getNormalizedMoveFunction`).

**C. Migrate to `@mysten/sui` 2.x `core` on Sui's gRPC + GraphQL (plan item 6).**
- Free, Mysten-run, browser-callable, verified above for every operation the
  app performs.
- It is also where the ecosystem is going, so it ends this class of incident
  rather than moving it to the next provider.
- Size: about 200 JSON-RPC call lines plus 41 calls through `sui-read.ts`
  (inventory in the outage plan), the Enoki 1.x upgrade, and the 37
  `queryEvents` sites moving to GraphQL events (or, better, to object reads).
- It can be staged. Install 2.x under an npm alias (`"@mysten/sui-v2":
  "npm:@mysten/sui@^2.36"`) so both versions coexist, and move one flow at a
  time.

## Recommendation

**Start C now, and use A only as a bridge if the testnet pilot needs to
transact before C's first stage lands.**

C is the only option that doesn't depend on a JSON-RPC provider surviving.
The evidence above shows Sui's own endpoints already do everything the app
needs, with identical shapes on both transports. A buys time. B is now
strictly worse than C.

Staged order for C, by user impact, each stage independently shippable:
1. **Signing and execution. Done (#133, merged 2026-11-24).**
   `getSigningSuiClient` (`src/lib/signing-sui-client.ts`) builds, simulates,
   submits and confirms through 2.x (gRPC, then GraphQL), with JSON-RPC last.
   The payment builders' coin reads and the v11 asset-policy read go the same
   way. Results and abort errors keep the JSON-RPC shape and text, so callers
   and parsers are unchanged. Verified live on testnet with production's RPC
   config: builder reads, policy read, abort 234 classified, builds, a
   rejected bad signature, and the sponsor verifier accepting a 2.x kind.
   It reached users with stage 2. The legacy pre-v11 security-deposit
   builder's `getObject` left JSON-RPC with the pooled client's read methods
   (#185).
2. **The shared read layer and the pages members need. Done (#175, #176, merged 2026-11-24).**
   `sui-read.ts` reads through a 2.x source the pooled client carries
   (`v2-read-source.ts`): objects and dynamic-field lists with
   `core.getObjects({ include: { json: true } })` / `core.listDynamicFields`,
   gRPC first and GraphQL second; events from GraphQL `events(filter)`, read
   through every page. Answers keep the JSON-RPC shapes callers parse,
   converted exactly from each type's Move layout (GraphQL
   `type { layout }`, `move-json-rpc.ts`), so a `vector<u8>` stays bytes and
   nested structs keep `{ type, fields }`. A failed read throws; "gone" only
   when a source answered that the object does not exist; `readObject` can
   require a Move type. `getReadingSuiClient` (`reading-sui-client.ts`) gives
   read-only helpers the same reads behind the `SuiClient` interface. The pay
   (contribute), manage, join and circle pages and the WhatsApp status read
   this way. The round panel and round alerts (`cycle-escrow-discovery.ts`,
   `chain-clock.ts`) followed without code changes of their own: they read
   through `getPooledSuiClient`, which carries the same read methods since
   #185.
3. **Dashboard discovery. Done.**
   - Owned membership receipts: `getOwnedObjects` over gRPC, then GraphQL
     (`v2ListOwnedObjects`, #181).
   - The circle list, found from those receipts and from transaction history
     over GraphQL (#195). A refused read waits and retries instead of
     reading as empty (#208–#221).
   - Wallet balances from GraphQL first (#144).
4. **Join flow, WhatsApp crons and webhook, sponsorship eligibility. Done.**
   - The join page moved with stage 2 (#175, #218).
   - The crons, the webhook and the sponsorship check all read through
     `getPooledSuiClient` (#185).
   - So does the client `withSuiRpcFailover` hands to its callbacks (#189).
5. **Event and transaction history. Done.**
   - Events come from GraphQL `events(filter)`, read through every page
     (`queryEventsCached`, #175).
   - `getTransactionBlock` comes over 2.x, and `queryTransactionBlocks`
     over GraphQL `transactions` (#195).
6. **Open.** Remove 1.x, `@mysten/sui.js`, `@mysten/wallet-kit` and
   `dapp-kit`, and upgrade Enoki.
   - Builders still use the 1.x `Transaction`. Stage 1 converts it to 2.x
     at build time.
   - Two direct JSON-RPC calls remain, and nothing reaches either today:
     - `SimplifiedSwapUI`'s deposit, behind `ENABLE_SWAP_AND_DEPOSIT_FORM`;
     - `enokiZkLoginService.getTransactionStatus`, which has no callers.
   - Kept as fallbacks only: the epoch read (`sui-epoch.ts`, GraphQL
     first) and the dashboard's `getAllBalances` (after GraphQL).

## Owner actions

_Updated 2026-12-15. A is no longer needed, and C stage 1 shipped (#133)._

1. **A is not needed for the app.** Its pages and signing work without
   testnet JSON-RPC. A keyed provider would now serve only the last-resort
   fallbacks and the ops scripts below.
2. Optional, cosmetic: `NEXT_PUBLIC_TESTNET_RPC_URL` now matters only to
   those fallbacks. If production still points it at publicnode, each client
   wastes one request every 10 minutes before skipping it.

Ops scripts under `scripts/` still speak only JSON-RPC and default to
publicnode testnet, which no longer serves it. No keyless testnet JSON-RPC is
left, so on testnet these scripts need either a keyed provider in their
override or a move to the 2.x reads:
- `SUI_RPC_URL`: `cycle-finalized-notifier.mjs`, `assert-not-recipient.mjs`,
  `assert-recovery-guards.mjs`, `e2e-compliance-check.mjs`
- `NJANGI_BOOTSTRAP_RPC_URL`: `bootstrap-package.mjs`, which otherwise reads
  `NEXT_PUBLIC_<NET>_RPC_URL`

- `NEXT_PUBLIC_<NET>_RPC_URL`: `v11-convert-circles.mjs`, the one-off v11
  migration
