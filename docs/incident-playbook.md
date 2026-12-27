# Incident Playbook (internal)

_Last updated: 2026-12-27. Owner: founder. Companions:
[sanctions-program.md](sanctions-program.md),
[compliance-roadmap-cex-dex-non-kyc.md](compliance-roadmap-cex-dex-non-kyc.md)._

Three scenarios, one discipline: **acknowledge, don't improvise, call
counsel, use the levers, document everything.** The single most important
fact to state early and accurately in any of these:

> **We cannot freeze, seize, move, or recover user funds. The protocol is
> non-custodial by design.** Our levers are service-level, not fund-level.

## Lever inventory

1. **Refuse/terminate service** — ToS right; enforce by refusing API
   actions for an address, and (if needed) blocking at middleware.
2. **Compliance gate** — `open_cycle_*_with_gate` can require KYC
   attestations per circle/corridor (tested end-to-end 2026-07-04).
3. **Geo-block** — extend `EMBARGOED_COUNTRIES` in `src/lib/embargo.ts`
   (ships in minutes).
4. **WhatsApp/notification suspension** — separable from on-chain access.
5. **Public pages stay up; app routes can be gated** — middleware.

## What members can do themselves (the stop vote)

Scenarios 3 and 4 send people here. Check which package is live first
(CLAUDE.md, "Testnet package versions").

**Through v13 a member CANNOT start a stop vote; only the organizer can.**
Members can only vote on one the organizer called. If the organizer is
unwilling or unreachable, their only other exit is the away period, and only
on circles created with it. Do not tell a member to "start the vote" on these
versions.

**From the release after v13** (`NEXT_PUBLIC_MEMBER_STOP_VOTE_ENABLED=true`):

- Any active member with a security deposit in the circle can call a stop
  vote from the circle page. It passes with a majority of the organizer and
  the members who have a deposit, within 7 days. Then anyone can stop the
  circle and return every deposit to the member who paid it.
- A member who has already had the pot this lap cannot call it; a member
  still waiting can. This lifts between laps, and after two payout periods
  with no round opened by the organizer.
- Each member can call one every 30 days. An unpassed vote just expires.
- Without a majority, the away period is the exit: it cannot be switched off
  on new circles, and only starting the circle, a new round or a new lap
  restarts it. When it runs out, the delegate, then any other member, can stop
  the circle alone. Circles created earlier with it off have only the vote.
- A stop returns security deposits, and lets anyone send back the shares in a
  round that is still collecting. It does not return shares from rounds
  already collected. Say so before a member calls a vote.

## Scenario 1 — Sanctions screen hit (blocked or retro-sweep row)

There are two kinds of hit, and they lead to different duties:

- **Live block**: a `blocked` row in any context except `retro_sweep`
  (sign-in, circle create or join, ramp session, gas sponsorship, WhatsApp
  link, client preflight). We refused a request from a listed address. That
  refusal is a rejected transaction, and OFAC must get a report within
  **10 business days** (31 CFR 501.604).
- **Retro-sweep hit**: a `retro_sweep`/`blocked` row. The address passed
  earlier and is listed now. Nothing was refused at the time, so there is no
  rejected-transaction report for the sweep row itself. The next request the
  address makes is refused, and that refusal is a live block.

Steps:

1. Confirm it's real: check `sanctions_screen_log` for the row; verify the
   address against the current `sanctioned_addresses` row (`list_version`).
2. Do NOT contact the user beyond the automatic neutral refusal. Do not
   say "sanctions". Do not tweet.
3. Preserve evidence: note the log row ids, list version, timestamps in a
   dated internal memo (append to this file's log section below). Never
   delete any `sanctions_screen_log` row for this address: keep them at
   least 10 years (31 CFR 501.601).
4. **Live block: file the report.** Start the clock at the first refusal's
   `created_at`. File a rejected-transaction report through OFAC's online
   reporting system within 10 business days, using the memo from step 3
   (what was refused, when, the address, and the list entry it matched).
   Record the filing date and confirmation in the memo. The founder owns
   this deadline. Ask counsel if one is engaged for it, but the clock does
   not wait for an answer.
5. **Retro-sweep hit: check the window.** Find when the address was
   listed. Check what it did between that date and the sweep (sign-ins,
   join requests, circle membership and contributions on chain, sponsored
   gas) and record it. Anything we provided before the listing date was
   lawful. If we provided anything after it, the founder decides whether to
   make a voluntary self-disclosure to OFAC (31 CFR Part 501, Appendix A)
   and records the decision and the reason in the memo.
6. Keep refusing service (the screen already does).

## Scenario 2 — Regulator / law-enforcement contact

1. Acknowledge receipt in writing, briefly and politely; commit to a
   response date. Nothing substantive in the first reply.
2. Call counsel before any substantive response. Forward the request
   verbatim.
3. Facts to have ready (all true by design): non-custodial, no fiat, no
   fund-flow fees, no yield; data inventory =
   [records-of-processing.md](records-of-processing.md); sanctions program
   = [sanctions-program.md](sanctions-program.md); we can refuse service
   but cannot touch funds.
4. Preserve everything from the moment of contact (no log pruning, no
   schema cleanup that drops rows).
5. Document each interaction in the log section below.

## Scenario 3 — Complaint / takedown about a specific circle

(Fraud allegation, family dispute, scam report, court order about a member.)

1. Triage: is it (a) a member dispute inside a circle, (b) an alleged
   scam circle, (c) a legal demand? For (a): the protocol's answer is the
   stop vote — point them to it as described in "What members can do
   themselves" above; we don't adjudicate.
2. For (b)/(c): capture evidence (circle id, addresses, screenshots),
   check on-chain state, and apply proportionate levers: suspend WhatsApp
   suite for the circle, refuse further API service to the offending
   address(es). We cannot take the funds down — say so plainly and point
   to the exits in "What members can do themselves".
3. Legal demand → counsel before compliance or refusal.
4. Document in the log.

## Scenario 4 — Address drift (users signing in to a different account)

Signal: `[address-drift] DRIFT DETECTED` in logs, a Sentry event tagged
`feature: address-drift`, or a user reporting that their circles and money
"disappeared" after signing in normally.

**What it means.** A zkLogin address derives from `(iss, aud, sub, salt)`.
If any of those changes, the same social login resolves to a DIFFERENT Sui
address and the user's funds stay at the old one, unreachable. See
`CLAUDE.md` → "Address-affecting environment variables".

1. **Establish blast radius first.** One user is odd; several in an hour is
   a configuration incident that will hit everyone who signs in next. Query:
   `SELECT COUNT(*) FROM (SELECT sub FROM zklogin_address_bindings
   GROUP BY sub, COALESCE(iss, provider)
   HAVING COUNT(DISTINCT user_address) > 1) t;`
   (`countRecentDriftEvents()` in `src/lib/zklogin-address-bindings.ts`
   answers the same question windowed to the last hour.)
2. **Ask the only question that matters: what changed?** In order of
   likelihood — `NEXT_PUBLIC_{GOOGLE,FACEBOOK,APPLE}_CLIENT_ID`, or the
   Enoki APPLICATION being deleted/recreated (which resets salts). Note:
   rotating an Enoki API key within the same app does NOT move salts
   (CLAUDE.md, corrected 2026-08-02) — before suspecting salt drift at
   all, check whether the "same user" is actually a different PROVIDER
   identity (sub/aud formats identify it). Check the deploy/env change
   history around the first drift timestamp (`MIN(first_seen_at)` on the
   new bindings).
3. **If a change is identified, REVERT IT.** Restoring the previous salt
   source restores the original addresses for everyone who has not yet been
   onboarded under the new one. This is the only real fix and it gets
   harder every hour, because each new user onboarded under the new
   configuration is someone the revert will then strand. **Speed matters
   more than diagnosis here** — revert first, understand afterwards.
4. **Do not tell users their funds are "safe" or "recoverable" as a matter
   of course.** The funds are intact at the old address, but we hold no key
   for it and cannot move them. The modal already says this accurately;
   support must not improve on it.
5. Affected users can still claim payouts, request refunds and take part in
   recovery votes at their *current* address — the gate is deliberately
   fail-open on fund access. Joining, creating and contributing are blocked
   until resolved.
6. For a circle whose members are split across old and new addresses, the
   protocol's answer is the stop vote, same as Scenario 3(a): a majority can
   stop the circle, and deposits go back to the addresses that paid them,
   which for a drifted member is the OLD address. Point them to it; we cannot
   do it for them.
7. Record in the log below: first drift timestamp, count of affected
   identities, the suspected change, whether it was reverted, and the
   addresses involved.

**Prevention.** Key rotation is a plain credential refresh and is safe.
The address-affecting changes are client ids, provider entries, and the
Enoki application itself — treat THOSE as address migrations: never change
them once users exist, and record any change in the deploy log so step 2
has something to find.

## Scenario 5 — Two escrows for one round (duplicate open)

Signal: a member reports paying in but the round's pot still shows them as
pending; or the circle's `escrow_history` has two entries whose snapshots
carry the same `cycle_no` AND the same `recipient`, the older one open,
empty or part-funded, never finalized. First seen 2026-08-30 on circle
`0xa3fada…675ed`: two `open_cycle_stable_indexed` transactions 34 seconds
apart (`7WSGJFyerF…`, `8hpKgUeYg1…`), members paid into the second, the
first is a permanent orphan.

**What it means.** Until the package carrying the v1.2 duplicate-open guard
(`E_ROUND_ALREADY_OPEN`, 234) is published, the chain accepts a second
escrow for a round it already has one for, and the escrow panel used to
offer the second open the moment the first resolved. A page that read
history before the second open landed pays into the FIRST escrow; split
across two pots, neither can fill, and the contributions sit until a refund
path runs. Nobody can move those funds anywhere but back to the members who
paid them.

1. **Name the live escrow.** It is the LAST entry of the circle's
   `escrow_history` — discovery resolves newest-first by design, so every
   page that reloads converges on it. Do not "prefer the unfinalized one";
   that resurrects the orphan.
2. **Get the members onto it.** Anyone who paid into the older escrow pays
   again into the live one (their share is not lost — see step 3). The
   recipient collects from the live one as normal.
3. **Drain the orphan.** If it holds contributions: once its snapshot due
   date plus the 7-day grace has passed, anyone can call
   `cancel_unfinalized_escrow` and every recorded contributor gets exactly
   their contribution back. If it is empty there is nothing to do — it
   stays in `escrow_history` as an inert entry.
4. **After the guard is published**, a refunded (or empty, past-window)
   escrow still pins its round on chain: re-opening that round needs
   `release_open_round` chained ahead of the open. The panel does this
   when `NEXT_PUBLIC_ESCROW_ROUND_GUARD_ENABLED` is on; a re-open that
   aborts 234 on a refunded round means the flag was not flipped after the
   publish. A 235 means the release named an escrow that can still pay
   out — check whether it was actually refunded before assuming a bug.
5. Record in the log below: circle, both escrow ids, which one the members
   converged on, and whether the orphan held funds.

**Prevention.** Both layers are in the repo: the panel holds one in-flight
lock across every open control until discovery confirms the new escrow
(`src/lib/cycle-open-round-lock.ts`), and the Move guard refuses the second
open outright once published. Watching a round in an E2E run: poll the last
`escrow_history` entry, not an escrow id captured earlier.

## Scenario 6 — Sui RPC provider outage

Symptoms: "I can't sign in", pages that say they couldn't reach the
network, transactions failing with 503 / 429 / `Internal error`. Funds are
untouched: the chain is fine, the app just cannot talk to it.

1. Probe the endpoints directly (`sui_getLatestCheckpointSequenceNumber`
   against publicnode and blockvision; `{ epoch { epochId } }` against
   `graphql.testnet.sui.io/graphql`). If only the JSON-RPC providers fail,
   it is a provider outage, not ours.
2. Check `vercel logs --query zkLogin` for `beginLogin` errors. Sign-in
   should survive via GraphQL; if it does not, that is a regression.
3. Say plainly that balances and circles are safe on chain and the app is
   waiting on a network provider. Do not tell anyone to retry transactions
   in a loop.
4. The levers and what still breaks are in
   [sui-rpc-outage-plan.md](sui-rpc-outage-plan.md). The fastest lever is a
   keyed JSON-RPC provider in `NEXT_PUBLIC_TESTNET_RPC_ALT` (owner decision).

## Contact chain

- Counsel: {{COUNSEL_CONTACT}} (fill when the A6 engagement closes)
- Operator: founder (this repo's owner)
- Infra: Vercel support (hosting), Neon support (DB) — for evidence
  preservation requests.

## Incident log

_Append dated entries here._

- **2026-10-15 — testnet JSON-RPC outage (Scenario 6).** publicnode 503
  "no available nodes", blockvision `-32603` / 429, Sui fullnodes long since
  JSON-RPC-free. Nobody could sign in (`beginLogin` epoch read). Fixed
  sign-in via GraphQL (`fix/login-epoch-graphql-fallback`) and made signing
  fail over (`getSigningSuiClient`). Pages and transactions still depend on
  JSON-RPC: see [sui-rpc-outage-plan.md](sui-rpc-outage-plan.md).

## Reads that lie — the recurring bug family

Found six times in production on 2026-08-23/24, then twice more by audit.
Every instance renders as a confident falsehood about a person or their
money, and unit tests never catch any of it because tests mock the reads.

**The four shapes:**

1. **Swallowed error as absence.** `catch { return null | [] | false }`
   around an RPC read, where the caller cannot tell "failed" from
   "genuinely absent". Presents as: "you are not a member", "nobody has
   paid", "you have no circles", "deposit not paid".
2. **Wrong package id.** Move types anchor to the package version that
   DEFINED them. Types from the original publish need `originalId`; types
   added in an upgrade need that version's id (e.g.
   `timedEntriesPackageId`). Using published-at matches **zero** objects
   or events forever, with no error.
3. **Pinned / rationed client.** Reads that bypass `withSuiRpcFailover`,
   or whose failure lands in a swallow. Some endpoints serve object reads
   but refuse event history, and the rationed one is tried last.
4. **Silent field drop.** An accessor that rebuilds its return value from
   hand-listed fields, so a newly added field never reaches callers.

**The rules:**

- Distinguish absence from failure. `dynamicFieldNotFound` / `notExists`
  is an answer; anything else is an unknown. Use `boolean | null`,
  `string | null`, or an explicit `status: 'ok' | 'unavailable'`.
- **Never move money or run a destructive operation on a guessed read.**
  Refuse with a 503 and say nothing was done. Three shipped bugs did the
  opposite: routing a contribution as a second deposit, submitting a
  hardcoded contribution amount, and skipping the wallet check before
  deleting a circle.
- Never publish an invented figure. A "reasonable fallback for demo" on a
  public page is a fabricated statistic.
- Spread-first in accessors so a new field cannot be dropped.

**Reference implementations:** `src/lib/circle-record.ts` (absent `[]` vs
unknown `null`, via failover), `src/lib/circle-chain.ts`
(`resolveCircleLifecycleState`, spread-first accessor),
`src/pages/api/cron/cycle-finalized.ts` (refuses loudly on a package-id
mismatch), `src/components/CycleEscrowPanel.tsx` (`loadError` distinct
from "not open yet").
