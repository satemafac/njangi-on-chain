# Contract monitor and the approved contract list

This document covers how Njangi guards against a contract change nobody
approved: what is checked, where, what each alert means, and what to do.

## The short version

- `src/config/approved-contracts.json` is the list of contracts we have
  approved, per network. It is what "approved" means everywhere below.
- A Vercel build **refuses** a package id that is not on the list.
- A scheduled monitor compares the chain and the live site with the list
  every 10 minutes and goes red when they disagree.
- Members can check for themselves at `/contract`, and are asked to confirm
  when the site moves to another version.

## What a "contract change" is on Sui

Package code never changes in place. An upgrade publishes a **new package id**,
and only the holder of the lineage's `UpgradeCap` can do it. The cap records
the newest package id and a version counter. Shared objects (circles, custody
wallets, escrows) keep their type from the original package, and **any
version of the package can act on them**.

Two consequences shape everything here:

1. One object read (the `UpgradeCap`) shows whether anything was published
   that the list does not name.
2. Whoever holds the `UpgradeCap` can publish code that acts on existing
   circles directly, without any member signing anything on our site. The
   monitor, the page and the confirmation **detect and expose** that. Only
   the custody of the upgrade key **prevents** it. See "What this does not
   stop".

## The layers

| # | Layer | Stops or detects | Where |
|---|---|---|---|
| 0 | Who holds the upgrade key | Stops a hostile upgrade | On chain. Testnet: one deployer key. Mainnet plan: `docs/mainnet-publish-scope.md` |
| 1 | Approved list | Defines "approved" | `src/config/approved-contracts.json` |
| 2 | Build gate | Stops the site shipping with an unlisted package id | `scripts/approved-contract-gate.cjs`, called from `next.config.js` |
| 3 | Scheduled monitor | Detects an unlisted upgrade, a moved key or admin, a site on an unlisted package | `scripts/contract-monitor.mjs`, `.github/workflows/contract-monitor.yml` |
| 4 | Member check page | Lets anyone verify the address against a public explorer | `/contract`, `/api/contract-status` |
| 5 | Confirmation | Makes every version change visible to signed-in members | `src/components/ContractChangeGate.tsx` |

The shared logic for layers 2 to 5 is one file,
`scripts/lib/contract-guard.ts`, so they cannot disagree about what matches.

### 1. The approved list

Per network: the original package id, the `UpgradeCap` id, the address
expected to hold it, the upgrade policy, every published version (package id,
publish time, publish transaction, one plain sentence in English and French),
and a `watched` list of other privileged objects (asset-registry admin,
compliance-config admin and expected issuer, attestor cap holder).

`mainnet` is `null` until the fresh mainnet lineage is published. While it is
`null`, a Vercel build on mainnet is refused whatever id it is given, so the
retired mainnet package can never be shipped by accident.

Tests hold the list to `move/Published.toml` and to
`src/lib/package-lineage.ts`
(`src/__tests__/scripts/contract-guard.test.ts`).

### 2. The build gate

Every transaction the site builds targets `NEXT_PUBLIC_<NET>_PACKAGE_ID`.
Vercel fixes a deployment's environment at build time, so the gate runs in
`next.config.js`: on Vercel (`VERCEL=1`) an id that is not on the list, or
any id on a network with nothing approved, **throws and fails the build**.
The previous deployment keeps serving.

- An older approved version passes with a warning (the site lags one deploy
  after an upgrade).
- Off Vercel it only warns, so a developer can run a package they have just
  published.
- There is no override variable, on purpose.

`npm run validate:env` gives the same answer as a warning.

### 3. The scheduled monitor

GitHub runs it from outside Vercel, about every 10 minutes once the ticker is
set up (`docs/monitoring-schedule.md`). Without the ticker, GitHub starts it
only every few hours. It needs no secret and installs nothing. Per network with an approved contract it reads the
`UpgradeCap` and each watched object over Sui GraphQL, then asks the live
site which package it calls (`/api/contract-status`).

Run it by hand at any time:

```bash
node scripts/contract-monitor.mjs --site https://njangionchain.com
```

Exit codes: `0` all clear, `1` critical finding, `2` could not read the
chain, `3` the list is malformed. `1`, `2` and `3` turn the run red.

A read that fails is retried, and the workflow runs the whole check once
more a minute later before it goes red, so a short outage of a public
endpoint does not raise a false alarm.

**How you hear about it.**

- A critical finding opens an issue titled `Contract monitor alert: <CODE>`.
  Everyone watching the repository is notified (email, and the GitHub mobile
  app if it is installed). There is one issue per code while it stays open;
  close it when the finding is resolved.
- To also post to Slack or Discord, add an Actions secret named
  `CONTRACT_ALERT_WEBHOOK` (it falls back to `UPTIME_ALERT_WEBHOOK`). The
  webhook fires on every red run, including "could not check".
- "Could not check" opens an issue too, `Contract monitor alert:
  CHECK_FAILED`. It closes by itself when a later check passes. A critical
  issue never closes by itself.
- GitHub emails nobody about a failed run that the ticker started, so make
  sure you are notified of new issues in this repository.

The repository is public, so the runs and these issues are public too. They
contain only what is already public on chain.

The site URL can be changed with an Actions variable named
`CONTRACT_MONITOR_SITE_URL`.

A push to `main` that edits the list also runs the monitor and opens an
issue titled "Approved contract list changed". Editing the list is how
someone with repository access would silence the monitor, so the change must
never land unseen. Close the issue when the change was yours.

### 4. The member check page

`/contract` shows the approved address, version and date, whether this site
uses it, and whether the network agrees (the server reads the `UpgradeCap`;
the answer is cached for a minute). It links to SuiVision, a public explorer
we do not run, for the package, the publish transaction, the upgrade key and
its holder. A chain read that fails shows "could not check", never a pass.

### 5. The confirmation

When a signed-in member arrives and the site calls a different approved
version than the one that device last confirmed, a dialog names the version,
the date and what changed, links to `/contract`, and asks them to continue.
Claim, refund and recovery pages are not covered, as with the legal gate.

The record is the package id in the browser's `localStorage`, per network and
address. Nothing is sent to a server. A member on a new device starts from
the version that device first sees.

If the site is ever set to a contract that is not approved, the dialog is a
stop notice with no way past it in a production build.

## Alerts and what to do

| Code | Meaning | First steps |
|---|---|---|
| `UPGRADE_NOT_APPROVED` | The chain has a newer version than the list names | If you just published: merge the upgrade pull request that lists it. If you did not: **incident**, below |
| `PACKAGE_MISMATCH` | Same version number, different package id | Incident, or the list has a typo. Compare with the explorer |
| `UPGRADE_KEY_MOVED` | The `UpgradeCap` is held by another address | If you moved it (for example to the multisig, `docs/upgrade-key-multisig.md`): update `upgradeAuthority` in the list. If not: incident |
| `UPGRADE_KEY_GONE` | The `UpgradeCap` no longer exists | The package was made immutable, or the list names the wrong object |
| `WATCHED_CHANGED` / `WATCHED_GONE` | A registry or compliance admin, or the attestor cap holder, changed | If you handed it over: update the list. If not: incident |
| `SITE_UNAPPROVED_CONTRACT` / `SITE_NO_APPROVED_CONTRACT` | The live site calls a package that is not approved | Incident. Roll back to the last good deployment in Vercel first |
| `SITE_BEHIND` (warning) | The site still calls the previous version | Set the new package id in Vercel and redeploy |
| `APPROVED_LIST_AHEAD` (warning) | The list names a version the chain does not have | The list was merged before the publish, or points at the wrong lineage |
| `UPGRADE_POLICY_CHANGED` (warning) | The cap's policy differs from the list | Update the list if you restricted the policy |
| `APPROVED_LIST_MALFORMED` | The list itself fails its checks (a gap in the versions, a bad id) | Fix the list; `npx jest contract-guard` says what is wrong |
| `could-not-check` | The chain could not be read | Usually a public endpoint outage. If it lasts, run the script by hand; set `NJANGI_MONITOR_TESTNET_GRAPHQL_URL` / `NJANGI_MONITOR_MAINNET_GRAPHQL_URL` to another endpoint |

### If it is an incident

An upgrade you did not make means someone else can use the upgrade key.

1. Confirm it on a public explorer: open the `UpgradeCap` and its last
   transaction.
2. Assume funds held by the contract are at risk. New code can act on
   existing circles without anyone using our site. Tell members at once, by
   every channel you have, to collect and withdraw what they can.
3. The site keeps calling the last approved version (the build gate), so do
   not deploy anything that changes the package id.
4. If you still control the key, moving the `UpgradeCap` to a fresh address
   or making the package immutable stops further upgrades. Both are
   irreversible decisions for the owner, made with the deployer key.
5. Follow `docs/incident-playbook.md` for the rest.

## Shipping an upgrade

An upgrade pull request now adds the new version to
`src/config/approved-contracts.json` together with the `move/Published.toml`
and `src/lib/package-lineage.ts` bumps (tests fail if the three disagree).

Order that keeps the site up and the monitor quiet for the shortest time:

1. Publish. Within ten minutes the monitor reports `UPGRADE_NOT_APPROVED`
   and opens an alert issue. That is correct, and a useful proof that the
   monitor is alive.
2. Merge the upgrade pull request. The list names the new version; the site
   still calls the previous one, which is allowed (`SITE_BEHIND`).
3. Set the new package id in the Vercel Production environment and redeploy.
   Signed-in members are asked to confirm the new version.
4. Close the two issues the upgrade opened: "Contract monitor alert:
   UPGRADE_NOT_APPROVED" and "Approved contract list changed".

Setting the Vercel id **before** the merge fails the next build. That is the
gate working, not a fault.

## Before mainnet

Fill `networks.mainnet` in the list in the pull request that points the app
at the fresh mainnet lineage: original id, `UpgradeCap`, the address that
holds it (the multisig, once the cap is handed over), version 1, and the
watched objects. Until then every mainnet build on Vercel is refused.

The hand-over itself (the order, how two of three signers sign, what each of
them checks, and a testnet rehearsal) is in `docs/upgrade-key-multisig.md`.
`node scripts/upgrade-key-check.mjs holders --multisig <address>` prints who
holds each of these objects right now, next to what the list expects.

## What this does not stop

- **A hostile upgrade by whoever holds the upgrade key.** They do not need
  our site. Detection here takes about 10 minutes when the ticker
  runs, hours without it; prevention is the custody of the key (layer 0).
- **A site whose own code was replaced.** Someone who controls the hosting
  account or can merge to `main` can change the page, the dialog and what
  `/api/contract-status` reports. The explorer links, the repository's
  protection rules, the issue opened on every list change and two-factor
  sign-in on those accounts are the defences there.
- **Older versions staying callable.** Every earlier version of the package
  remains on chain. That is how Sui works.
- **A monitor that was switched off.** Someone who can write to the
  repository can disable the workflow or edit the list (the second opens an
  issue; the first does not). GitHub also pauses scheduled workflows in a
  public repository after 60 days without a commit, and can run a schedule
  late when it is busy. Glance at the Actions tab now and then: the last
  `contract-monitor` run should be minutes old and green.
