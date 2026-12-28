# Mainnet publish and key handover: the rehearsal

**Status: the owner approved Parts A and B (testnet) on 2026-12-27. Part C is not approved.
Nothing here has been run.** No package has been
published, no key moved and no transaction sent, on any network, to write it.

**Who runs it:** the owner and the multisig signers, at their own terminals. No script holds a key,
and nobody should ever ask you for one.

This is the exact order for launch day, practised first on testnet with a **throwaway copy** of the
contracts. The live testnet contracts and their keys are never touched. It joins two older documents:
`docs/mainnet-publish-scope.md` (why, and the app settings) and `docs/upgrade-key-multisig.md` (how a
2-of-3 multisig signs). Where they differ on order, this document wins.

| Part | Network | Spends | Can it be undone? |
|---|---|---|---|
| A. Practise signing | testnet | about 2 test SUI | Yes |
| B. Full dress rehearsal | testnet, throwaway copy | about 6 test SUI | Nothing to undo |
| C. Launch day | **mainnet** | about 5 real SUI | **No.** Needs a separate, explicit approval |

## What is approved, and by whom

Tick these before each part. A tick for one part is not a tick for the next.

- [x] Owner approves Part A and Part B (testnet only). Approved 2026-12-27.
- [ ] Owner approves Part C, in writing, **after** Part B passed. Part C sends real-value transactions.

## Decisions needed before Part C

1. **The three signers**, and who holds each key (`docs/upgrade-key-multisig.md`, "Decisions").
   Recommended: three people, three devices, at least one outside the company.
2. **Attestor cap in the same multisig?** Recommended: yes at launch.
3. **An outside audit before launch, or during a capped pilot.**

Already decided by the owner (2026-12-27): USDC only, $100 a contribution, $1,000 a circle, up to 15
invited people, and shared goals (`njangi_goal_pool`) are on from launch day. The contract enforces
the limits (`docs/launch-limits.md`). This runbook leaves
SUI switched off in the registry, so the contracts refuse SUI circles; the create page must stop
offering SUI too.

## Which USDC

**Circle's native USDC, and nothing else:**

`0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC`

Circle lists this type for Sui mainnet in
[its contract address table](https://developers.circle.com/stablecoins/usdc-contract-addresses). The
bridged coin, `0x5d4b3025…::coin::COIN`, is issued through Wormhole, not by Circle
([Circle's migration guide](https://www.circle.com/blog/sui-migration-guide)). The code already
defaults to the native coin (`src/config/coin-types.ts`); older notes that say it falls back to the
bridged one are out of date. `npm run validate:env` now rejects any other mainnet value.

The testnet type in this repository, `0x26b3bc67…`, is **not** the one Circle lists for Sui testnet
(`0xa1ec7fc0…`). Mainnet is unaffected, but do not expect USDC from Circle's own testnet faucet to
work in a testnet circle.

## Why the upgrade-key pin is 0x0 until the publish

The contracts let the holder of the upgrade key repair the admin roles. They recognise that key in two
ways: it belongs to this package, or its id is the one compiled in as `njangi_upgrade_cap`. The mainnet
config used to name the **March 2026** key there. Publishing like that would have let whoever holds the
March key create attestor caps, reset the compliance admin and bless a registry on the *new*
contracts, for good, even after the new key went to the multisig. None of those functions moves
members' money, but it would have made the handover worthless.

The pin is now `0x0`, which no object can have. The publish script refuses any other value for a fresh
publish. The new key's id goes in right after the publish and takes effect with the first upgrade.

## Part A: practise signing

Run Stage 1 of `docs/upgrade-key-multisig.md` from start to finish with the people who will really
sign. Keep its terminal open: Part B uses its `$MS`, `$PK_A`, `$PK_B`, `$PK_C` and "the signing round".

**Pass:** the rehearsal package was upgraded with two signatures and handed back.

## Part B: full dress rehearsal

### B1. Make a throwaway copy

From an up-to-date checkout of the commit you intend to launch:

```bash
export REPO=$(pwd) && git worktree add --detach ../njangi-rehearsal HEAD && cd ../njangi-rehearsal && npm ci --legacy-peer-deps && cp .env.example .env.local
```

Turn the copy into an unpublished lineage, the state mainnet is in:

```bash
perl -0pi -e 's/\[published\.testnet\]\n(?:[^\[\n].*\n)*//' move/Published.toml
```

```bash
perl -pi -e 's/^njangi_upgrade_cap = .*/njangi_upgrade_cap = "0x0"/' move/config/testnet.toml && cp move/config/testnet.toml move/Move.toml
```

**Check.** It must say the publish may start:

```bash
node scripts/sync-package-lineage.mjs fresh-check testnet
```

**Never commit from this folder.**

### B2. A throwaway publisher

```bash
sui client switch --env testnet && sui client new-address ed25519 rehearsal-publisher && sui client switch --address rehearsal-publisher
```

Send it 6 test SUI (`https://faucet.sui.io`), and 3 to the multisig. The publish has a 3 SUI budget
and the sender must hold the whole budget.

```bash
export PUBLISHER=$(sui client active-address) && sui client gas
```

**Check.** `$PUBLISHER` is not the live deployer, `0xdde1086c…`.

### B3. Test, then publish

```bash
cd move && sui move test && ./build_and_test.sh
```

Answer `all`, then `y`, then Enter for the gas budget. Answer **`y`** to the bootstrap, which creates the
two registries and writes every id to `.env.local`, and `n` to the function test.

Keep the printed output. Then, from `move/`:

```bash
export CAP=$(grep upgrade-capability Published.toml | cut -d'"' -f2) PKG=$(grep published-at Published.toml | cut -d'"' -f2); echo "$CAP $PKG"; cd ..
```

**Pass:** the script printed `[move-size]` with bytes to spare, then `[lineage] src/lib/package-lineage.ts: testnet publishedAt …` with the new
id, and `git diff src/lib/package-lineage.ts` shows all five testnet fields naming it.

### B4. Load the new ids

```bash
id() { grep "^NEXT_PUBLIC_TESTNET_$1=" .env.local | tail -1 | cut -d= -f2; }; export REGISTRY=$(id NJANGI_ASSET_REGISTRY_ID) ATTESTOR_CAP=$(id NJANGI_ATTESTOR_CAP_ID) COMPLIANCE_CONFIG=$(id NJANGI_COMPLIANCE_CONFIG_ID); echo "$REGISTRY $ATTESTOR_CAP $COMPLIANCE_CONFIG"
```

**Pass:** three ids, and the bootstrap ended with `patched … env entries`. If the bootstrap stopped on a
failed read it signed nothing: run `npm run bootstrap:package -- "$PKG"` again. If it stopped after a
`calling …` line, look the publisher up on an explorer first.

### B5. Set up the registry

Each command prints the transaction and a dry run and signs nothing. Read it, then repeat the line with
`--yes`.

```bash
npm run registry:setup -- bless --network testnet --package "$PKG" --registry "$REGISTRY" --cap "$CAP"
```

```bash
npm run registry:setup -- register-usdc --network testnet --package "$PKG" --registry "$REGISTRY" --cap "$CAP" --source-registry "$(jq -r '.networks.testnet.watched[] | select(.label == "Asset registry admin").id' "$REPO/src/config/approved-contracts.json")"
```

The next two cover circles and shared goals (`docs/launch-limits.md`). A new registry starts closed, and once the multisig is its admin every
invitation takes two signatures, so invite the first group now. Use the three test accounts' addresses.

```bash
npm run registry:setup -- set-limits --max-contribution 100 --max-circle 1000 --network testnet --package "$PKG" --registry "$REGISTRY" --cap "$CAP"
```

```bash
npm run registry:setup -- invite --accounts 0x…,0x…,0x… --network testnet --package "$PKG" --registry "$REGISTRY" --cap "$CAP"
```

**Pass:** this shows canonical `yes`, SUI with flags 0, USDC with flags 7, both limits, and
`invite-only` with 3 invited:

```bash
npm run registry:setup -- status --network testnet --package "$PKG" --registry "$REGISTRY" --cap "$CAP"
```

### B6. Prove an old key has no power here

The live testnet upgrade key plays the part of the March key. This is a dry run, sent as the live
deployer, and signs nothing. **Check that `--dry-run` is on the line.**

```bash
sui client call --dry-run --sender 0xdde1086c98c6023db8e3d8267992e4c9aeba3d0271f6bac85dc2f6daa8301c77 --package "$PKG" --module njangi_price_validator --function bless_canonical --args "$REGISTRY" 0xc590f7b3ad86a637d2a85100703417b1a918dd02d64ebdc2c8413d0d179a7cb4
```

**Pass:** it **fails** with abort code `306`. If it succeeds, stop: the pin is wrong. Any other error
proves nothing, so find out why first.

### B7. Hand over, the upgrade key last

Describe the throwaway lineage to the read-only checks, in this copy only:

```bash
jq --arg p "$PKG" --arg c "$CAP" --arg r "$REGISTRY" --arg k "$COMPLIANCE_CONFIG" --arg a "$ATTESTOR_CAP" --arg d "$PUBLISHER" '.networks.testnet |= (.originalId=$p | .upgradeCap=$c | .upgradeAuthority=$d | .versions=[.versions[0] | .packageId=$p] | .watched |= map(.expected=$d | .id = (if (.label | startswith("Asset registry")) then $r elif .label == "Attestor cap holder" then $a else $k end)))' src/config/approved-contracts.json > /tmp/rehearsal.json && mv /tmp/rehearsal.json src/config/approved-contracts.json
```

**Check.** Five roles, all held by `$PUBLISHER`:

```bash
node scripts/upgrade-key-check.mjs holders --multisig "$MS"
```

Now run "The order" in Stage 2 of `docs/upgrade-key-multisig.md`, steps 1 to 7, with
`PACKAGE=$PKG UPGRADE_CAP=$CAP DEPLOYER=$PUBLISHER`. **Do not run Stage 2's own "load the ids" commands
from the main checkout: they load the live contracts.** Add `--cap "$CAP"` to its `registry:setup`
lines. Before every command, `echo "$PACKAGE $UPGRADE_CAP $REGISTRY"` and compare with B3 and B4.

**Pass:** step 5's three proofs and step 7's proof each executed with two signatures, and this exits
without an error:

```bash
node scripts/upgrade-key-check.mjs holders --multisig "$MS" --require-all
```

### B8. The first upgrade, with the pin set

This is the step that breaks later if the pin was forgotten.

```bash
CAP="$CAP" perl -pi -e 's/^njangi_upgrade_cap = .*/njangi_upgrade_cap = "$ENV{CAP}"/' move/config/testnet.toml && cp move/config/testnet.toml move/Move.toml
```

Follow "Upgrading Njangi with the multisig", steps 1 to 6, from this copy's `move/` folder. Its `$REPO`
must point at this copy: `export REPO=$(pwd)` from the copy's root first. Edit `move/Published.toml` by
hand as it says, then:

```bash
node scripts/sync-package-lineage.mjs sync testnet
```

Then have the multisig call `bless_canonical` again (Stage 2 step 7), with `--package` set to the
**new** package id.

**Pass:** it succeeds. The upgraded contracts still recognise the key.

### B9. Use it

Switch on the features the new contracts carry. They are all off in `.env.example`, and without them
the app calls retired functions: creating a circle or posting a deposit would fail with abort `89`.

```bash
for f in ESCROW_TIMED_ENTRIES ESCROW_ROUND_GUARD ESCROW_FINALIZED_COLLECT V11 CIRCLE_WIND_DOWN MEMBER_STOP_VOTE LAUNCH_LIMITS GOAL_POOLS; do perl -pi -e "s/^NEXT_PUBLIC_${f}_ENABLED=.*/NEXT_PUBLIC_${f}_ENABLED=true/" .env.local; done; grep -c '^NEXT_PUBLIC_.*_ENABLED=true' .env.local
```

**Check.** It prints `9`: these eight, and swaps.

Point shared goals at the new package too, or no goal will be listed. Mainnet needs no such edit:

```bash
PKG="$PKG" perl -pi -e 's/0x5065df51[0-9a-f]+/$ENV{PKG}/' src/lib/goal-pool-discovery.ts
```

Add your usual local sign-in settings, run `npm run dev`, and with the three invited accounts:

- [ ] an account that is not invited cannot create a circle, and neither can anyone above $100;
- [ ] a SUI circle is refused;
- [ ] create a USDC circle (the away protection has no off switch, 365 days at most) and invite two
  members;
- [ ] all deposits held, an active delegate set, circle started;
- [ ] one round opened, paid by everyone and collected by the right person;
- [ ] the create screen offers every week, every 2 weeks and every month, and after that first collect the
  next round, once opened, is due one full period after the first one's scheduled date;
- [ ] a second round left unpaid, and its paid share returned;
- [ ] a member who already collected this lap cannot call a stop vote (abort `101`);
- [ ] a member who has not collected uses "Call a stop vote", a majority passes it, the circle is stopped,
  and every deposit comes back to its owner;
- [ ] a shared goal: create it, pay in from two accounts, and get the money out by each way the app
  offers. An amount goal needs a date, and whoever receives the pot must be invited too. An account that
  is not invited, and an amount above the limit, are refused.

The 30-day limit between one member's stop votes (abort `99`) is covered by the Move tests instead.

### B10. Clean up

```bash
cd ../njangi-on-chain && git worktree remove --force ../njangi-rehearsal && sui client switch --address 0xdde1086c98c6023db8e3d8267992e4c9aeba3d0271f6bac85dc2f6daa8301c77
```

## Go / no-go for Part C

Every line needs a yes, with the evidence written next to it. One "no" or "not sure" is a no-go.

| # | Check | How to know |
|---|---|---|
| 1 | Part B passed end to end on the commit being launched | The ticks above; no change under `move/` since |
| 2 | CI is green on that commit, and the Move tests pass with the **mainnet** manifest too (CI only runs testnet's) | GitHub checks; the `sui move test` in C1 |
| 3 | The publish may start | In step C1, `fresh-check mainnet` passes |
| 4 | The three real signers have signed together, each from their own device | Part A with the real keys' recipe, on testnet |
| 5 | The mainnet multisig address was computed separately by two signers and matches, and it has signed one 0.001 SUI transfer on mainnet | Stage 1 steps 2 and 4 |
| 6 | The publisher holds 5 SUI and the multisig 3. The deployer held 1.46 on 2026-12-27 | `sui client gas` |
| 7 | The CLI is not older than mainnet | `sui client publish` in C2 shows no version warning |
| 8 | USDC is the native coin, or unset | `npm run validate:env` with the mainnet settings |
| 9 | The app can read mainnet. It uses Sui gRPC and GraphQL first, but its JSON-RPC fallback, `sui-rpc.publicnode.com`, has shut down | With the mainnet settings, a local build's dashboard loads with no failed reads |
| 10 | The invite list, the limits and the members' stop vote were in Part B, and the audit is settled | `status` in B5; decision 3 |
| 11 | Terms and risk texts are final and counsel has signed off | `docs/legal-drafts/` has no open placeholders |
| 12 | Somebody is on call for 48 hours, and two signers are reachable | Names and hours written here |

## Part C: launch day

**Stop unless Part C is approved in writing.** The app keeps running on testnet throughout: nothing a
member sees changes until C7.

**C1. Prepare.** Clean checkout of the approved commit:

```bash
bash move/scripts/switch-network.sh mainnet && sui client switch --env mainnet && npm run validate:move-network && node scripts/sync-package-lineage.mjs fresh-check mainnet && (cd move && sui move test)
```

**C2. Publish.** `cd move && ./build_and_test.sh`. It asks you to type `publish to mainnet`. Answer
`y` to the bootstrap and `n` to the function test. Save the whole output.
*If it stops with an error, do not run it again until an explorer shows whether the publish landed.*

**C3. Pin and record, before anything else.** Put the new upgrade key's id in
`move/config/mainnet.toml` and copy the file to `move/Move.toml`. Fill `networks.mainnet` in
`src/config/approved-contracts.json` with the **multisig** as every expected holder, and update the test
that says mainnet lists nothing. Restore the testnet manifest, and open the pull request. Do not merge yet. CI fails if the
pin, `Published.toml`, the lineage table and the list disagree.

**C4. Set up the registry.** B5 with `--network mainnet`: `bless`, `register-usdc`,
`set-limits`, `invite` (the real first group), `status`. For USDC, set `NEXT_PUBLIC_TESTNET_NJANGI_ASSET_REGISTRY_ID` to the live testnet registry;
the oracle id, age limit and roles are copied from it.

**C5. Prove the March key has no power.** B6 with the March key,
`0xd8ca29501b1f1eaee88d37d509e9c80cd5ae45d29acc198137c525aa36e7117c`. It must fail with `306`.

**C6. Hand over.** B7 with the mainnet ids. `holders --network mainnet --require-all` must pass. Then
merge C3's pull request and run `node scripts/contract-monitor.mjs --network mainnet`: it must say `ok`.

**C7. Point the app at mainnet.** Steps 9 to 13 of `docs/mainnet-publish-scope.md`. Set the eight flags
from B9 to `true` in Vercel together with the package id.

**C8. First money.** The owner's own small USDC circle, with people who know it is a test: one full
round, then close it and get every deposit back. Only then invite anyone else.

## If something goes wrong

A published package cannot be removed. Rolling back means not using it.

| When | What to do | What is lost |
|---|---|---|
| Before C2 | Stop. Switch the manifest and CLI back to testnet | Nothing |
| C2 failed | Check the publisher on an explorer first. If nothing landed, fix and retry. If it landed, continue from C3 with the ids shown there | Gas |
| C3 to C5, wrong setup | Leave the package unused, put `Published.toml`, the lineage table and the pin back, and publish again | About 2 SUI |
| C6, a role went to a multisig that cannot sign | **Stop before the upgrade key.** The publisher still holds it and can repair the other roles (Stage 2 step 5) | Nothing |
| C6, the upgrade key went to a wrong address | It is gone for good. Do not launch on this package; publish again | About 2 SUI |
| C7, before any member's deposit | Set `NEXT_PUBLIC_SUI_NETWORK` back to `testnet` and redeploy | Nothing |
| **After any real deposit** | **Do not switch back to testnet.** Members' money stays on mainnet, and they would lose the screens to collect it or get it back. Keep the site on mainnet, stop inviting, tell members, and return funds with the planned close or the emergency stop. A contract fix is an upgrade signed by two people | Depends on the fault |

No key, the multisig's included, can move money out of a circle. The organizer, or
any active member with a deposit who has not collected this lap, can propose the emergency stop, and a
majority has to pass it. Without a majority the exit is the away period, which only starting the
circle, a new round or a new lap restarts (`docs/incident-playbook.md`, "What members can do
themselves").

## What was checked, and what was not

Checked on 2026-12-27, with Sui CLI 1.85.2 and read-only chain queries:

- With the new mainnet config, the contracts build and all 337 Move tests pass.
- The pin problem is real: in a scratch test, an upgrade key from an unrelated package was refused,
  and was accepted once its id was the pin.
- The publish script, against a stand-in for the Sui CLI: it updates the right file, refuses the March
  pin, refuses without the typed confirmation, and stops after a failed publish.
- The bootstrap's reads, against the live testnet contracts: it found every live object and asked to
  sign nothing. It used to read over JSON-RPC, which mainnet no longer serves.
- The live deployer, `0xdde1086c…`, holds all five testnet roles **and** the March mainnet upgrade key.
- Nobody's money seen in the older mainnet packages: no object of the March package's own types was
  found. The one before it, `0xcec9cfc2…`, has one inactive circle and seven empty wallets.
- On chain, Circle's native coin reads as USDC with 6 decimals, and the USDC price feed matches Pyth's.

Not checked:

- **Every command above that signs.** They follow the existing runbooks and the scripts' own options,
  but Part B is their first run.

Worth fixing before the publish, because it is compiled in: the SUI/USD price feed id in
`njangi_price_validator.move` (`5450dc95…`) matches no Pyth feed; Pyth's is `23d73151…`. No deposit,
payment or payout reads a price, so it is not a launch blocker.
