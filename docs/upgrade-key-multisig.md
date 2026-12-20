# Upgrade-key multisig: testnet rehearsal runbook

**Status: a rehearsal guide.** Nothing in this document has been done to the
live contracts. On testnet, every privileged object is still held by the
single deployer key.

**Who runs it:** the owner and the signers. Every command that signs is typed
by the person who holds that key. No script in this repository signs for a
multisig, and no agent, bot or automation is ever given a signer's key or
recovery phrase.

Related: `docs/contract-monitor.md` (the monitor and the approved list),
`docs/mainnet-publish-scope.md` (the mainnet launch order).

## The short version

Today one key can publish a new version of the contracts. This runbook moves
that power, and the smaller admin roles next to it, to an address that needs
**two signatures out of three people** (a "2-of-3 multisig"), and lets you
practise on testnet first.

Five rules carry the whole thing:

1. **The address is a recipe.** A multisig address is computed from the three
   public keys, in order, with their weights and the threshold. Change any of
   it and you get a different address. Write the recipe down once and always
   work from the saved copy.
2. **Prove it signs before it holds anything.** Send the address a little SUI
   and move it with two signatures first.
3. **The upgrade key moves last.** Its holder can repair every other role, so
   it stays where it is until everything else is proven.
4. **Read before you sign.** Each signer decodes the transaction and checks
   it. A signer who signs what they are sent is not a second pair of eyes.
5. **One transaction at a time, finished the same day.** A built transaction
   stops being valid after about a day, or as soon as another transaction
   touches the same objects.

It has two stages:

- **Stage 1, the rehearsal package.** A do-nothing package
  (`move/rehearsal/`) that you publish, hand to the multisig, upgrade with
  two signatures and hand back. A mistake costs nothing. **This is the
  recommended rehearsal.**
- **Stage 2, the live testnet contracts.** The exact hand-over order for
  Njangi's own objects. It is written down because mainnet will follow the
  same order. Run it on testnet only if you decide to (see
  [Decisions](#decisions-the-owner-still-has-to-make)).

## How a Sui multisig works

- It is **not a contract** and there is nothing to deploy. A multisig is an
  ordinary address, computed from a list of public keys, a weight for each
  key and a threshold. Here: three keys, weight 1 each, threshold 2.
- Limits, from the Sui documentation (read 2026-12-19): at most 10 keys; a
  weight is one byte; the threshold is two bytes.
- Key types: Ed25519, Secp256k1 and Secp256r1 keys can be mixed in one
  multisig (tested here). The Sui documentation also lists zkLogin, passkey
  and ML-DSA-65 signers; those were not tested here.
- The same three keys in a **different order** give a different address. So
  do a different weight or threshold. All three were tested.
- **The signer set can never be edited.** Replacing a signer means computing
  a new address and handing everything over again, from the old address to
  the new one.
- A transaction is signed in five moves. Anyone can do the first and last
  one; the bytes and the signatures are not secret.
  1. **Build** the transaction without signing it, with the multisig as the
     sender. The CLI prints it as one long line of text (the "bytes").
  2. Each signer **checks** those bytes and **signs** them with their own
     key.
  3. Someone **combines** two signatures, using the recipe.
  4. **Verify** the combined signature against the bytes.
  5. **Execute**: submit the bytes with the combined signature.
- Combining does **not** check the threshold. One signature combines without
  complaint; the verify step then says
  `Insufficient weight=1 threshold=2`, and the network refuses it. Always
  verify before executing.
- The multisig **pays its own gas**, so it has to hold some SUI.
- **Time limit.** When the CLI picks the gas itself, which is the default,
  the transaction is valid for the current epoch and the next one. An epoch
  is about 24 hours. It is also tied to the current state of the objects it
  owns and uses (the gas coin, the upgrade key): if another transaction
  touches them first, build it again.
- The same signed transaction cannot run twice.

## What the multisig will hold

The object ids for each network are in
`src/config/approved-contracts.json`; the commands below read them from
there.

| Object | What its holder can do | How it changes hands | If the holder can no longer sign |
|---|---|---|---|
| **Upgrade key** (`UpgradeCap`) | Publish a new version of the contracts. It is also the repair key for every role below | An ordinary object transfer | Nothing can be upgraded again, and nothing below can be repaired |
| **Asset registry admin** (a field on the registry) | Add, change or switch off the assets circles may use | `njangi_price_validator::transfer_registry_admin(registry, new_admin)`, called by the current admin. One step: the new admin does not have to accept | The upgrade key holder can bless a new registry (`bless_canonical`). The app and new circles then have to use that one |
| **Compliance config admin** (a field on the config) | Choose the expected issuer | `njangi_compliance::set_config_admin(config, new_admin)`, called by the current admin | The upgrade key holder calls `reset_config_admin` |
| **Expected issuer** (a field on the config) | Nothing by itself: it names the one address whose attestations the contracts accept | `njangi_compliance::set_expected_issuer(config, new_issuer)`, called by the config admin | Same as the config admin |
| **Attestor cap** (`AttestorCap`) | Issue and revoke attestations | Only `njangi_compliance::transfer_attestor_cap(cap, recipient)`, called by the holder. A plain object transfer does not work for this object | The upgrade key holder mints a new one with `mint_attestor_cap` |

Two things follow from the last column:

- The **upgrade key is the root**. Hand over the other roles first, prove the
  multisig can use them, and move the upgrade key last. Until then the
  deployer key can still repair a mistake.
- **Changing the expected issuer switches off earlier attestations.** The
  contracts accept an attestation only when its issuer equals the expected
  issuer, so attestations issued by the previous address stop passing the
  moment the field changes. The app must name the same address in
  `NEXT_PUBLIC_NJANGI_ATTESTATION_ISSUER`.

**The upgrade-key pin.** `njangi_upgrade_cap` in `move/config/testnet.toml`
and `move/config/mainnet.toml` is the `UpgradeCap`'s *object id*. It is
compiled into the package, and the repair functions accept only that object.
A hand-over changes who holds the object, not its id, so **the pin does not
change**. Do not edit it.

## What cannot be undone

- **Sending anything to an address nobody can sign for.** A mistyped
  address. An address computed from the keys in another order, or with
  another weight or threshold. An address whose signers have lost two keys.
  The chain accepts all of them, and the object is then out of reach for
  good.
- `sui::package::make_immutable` and the policy-restricting functions on the
  upgrade key. They are not part of this runbook. Never run them as part of
  a hand-over.

What *can* be undone: a hand-over to a multisig that works. Two of its
signers can hand each object back the same way (Stage 1 step 9 does it).
Treat every hand-over as final anyway, and check the address each time.

## Before you start

You need the `sui` CLI, `jq`, Node 24 and this repository.

```bash
sui --version
```

```bash
sui client active-env
```

```bash
sui client active-address
```

The environment must be `testnet`. **This runbook is for testnet. Do not run
any of it on mainnet.**

If a command later stops with "protocol version … is newer than the maximum
version … supported by this CLI", the CLI is older than the network. Update
it the way the last contract upgrades did (`suiup install sui@testnet -y`),
then start that step again.

From the root of the repository, remember where it is:

```bash
export REPO=$(pwd)
```

Keep one terminal window open for the whole session: the steps pass values
to each other in shell variables. If you close it, run
`source ~/njangi-multisig/testnet-rehearsal.env` again and re-read the
variables the step needs.

## Stage 1: the rehearsal package

Cost: about 1.02 SUI for the publish (paid by the deployer key) and about
1.02 SUI for the upgrade (paid by the multisig), plus a few thousandths for
the small transactions. Test SUI comes from
`https://faucet.sui.io/?address=<address>` in a browser.

### 1. Make three rehearsal keys

```bash
sui client new-address ed25519 rehearsal-a
```

```bash
sui client new-address ed25519 rehearsal-b
```

```bash
sui client new-address ed25519 rehearsal-c
```

Each prints a twelve-word recovery phrase. For these testnet keys it does
not matter. **For real keys it is the key:** paper only, never a screenshot,
a chat, an email or a cloud note.

Check that the active address is still the deployer:

```bash
sui client active-address
```

For the rehearsal all three keys sit in one keystore on one machine, which
teaches the steps and protects nothing. With real signers, each person makes
their key on their own device and sends only its **public** key.

### 2. Write the recipe down and compute the address

```bash
mkdir -p ~/njangi-multisig && cd ~/njangi-multisig
```

```bash
pk() { sui keytool list --json | jq -r --arg a "$1" '.[] | select(.alias == $a).publicBase64Key'; }
```

```bash
cat > testnet-rehearsal.env <<EOF
export PK_A=$(pk rehearsal-a)
export PK_B=$(pk rehearsal-b)
export PK_C=$(pk rehearsal-c)
EOF
```

```bash
source testnet-rehearsal.env
```

```bash
sui keytool multi-sig-address --pks "$PK_A" "$PK_B" "$PK_C" --weights 1 1 1 --threshold 2
```

It prints the multisig address and the three keys with their weights. Save
the address next to the keys:

```bash
echo "export MS=$(sui keytool multi-sig-address --pks "$PK_A" "$PK_B" "$PK_C" --weights 1 1 1 --threshold 2 --json | jq -r .multisigAddress)" >> testnet-rehearsal.env
```

```bash
source testnet-rehearsal.env && echo $MS
```

**Check.** Compute it once more and compare. This is the check to repeat
before every hand-over:

```bash
[ "$(sui keytool multi-sig-address --pks "$PK_A" "$PK_B" "$PK_C" --weights 1 1 1 --threshold 2 --json | jq -r .multisigAddress)" = "$MS" ] && echo "address matches the recipe"
```

`testnet-rehearsal.env` holds public keys and an address, nothing secret.
From here on, the order `A B C`, the weights `1 1 1` and the threshold `2`
never change.

### 3. Put a little SUI on the multisig

```bash
open "https://faucet.sui.io/?address=$MS"
```

**Check.** It needs at least 1.2 SUI for step 7:

```bash
sui client gas "$MS"
```

The list can show coins and an "address balance" row. In our checks the CLI
paid a transaction from one of them and did not add the two together, so
keep enough in one place.

### 4. Prove the multisig can sign

Build a transaction in which the multisig sends 0.001 SUI to itself:

```bash
TX=$(sui client ptb --split-coins gas "[1000000]" --assign c --transfer-objects "[c]" @$MS --sender @$MS --serialize-unsigned-transaction | tail -1)
```

Then run **the signing round**. Every multisig transaction in this runbook
ends with these six commands.

```bash
sui client serialized-tx "$TX" --dry-run
```

It must say `Dry run completed, execution status: success`. Nothing has been
signed yet.

```bash
SIG_1=$(sui keytool sign --address rehearsal-a --data "$TX" --json | jq -r .suiSignature)
```

```bash
SIG_2=$(sui keytool sign --address rehearsal-b --data "$TX" --json | jq -r .suiSignature)
```

```bash
MSIG=$(sui keytool multi-sig-combine-partial-sig --pks "$PK_A" "$PK_B" "$PK_C" --weights 1 1 1 --threshold 2 --sigs "$SIG_1" "$SIG_2" --json | jq -r .multisigSerialized)
```

```bash
sui keytool decode-or-verify-tx --tx-bytes "$TX" --sig "$MSIG" --json | jq -c .result
```

It must print `{"Ok":null}`. Anything else means stop: the usual causes are
one signature only, or keys given in an order that is not the recipe's.

```bash
sui client execute-signed-tx --tx-bytes "$TX" --signatures "$MSIG" --json | jq -r '.digest, .effects.status.status'
```

**Check.** It prints the transaction digest and `success`.

Any two of the three keys work, and the two signatures can be given in
either order. Try `rehearsal-b` and `rehearsal-c` on the next transaction.

### 5. Publish the rehearsal package with the deployer key

Copy it out of the repository first, so the files the CLI writes next to it
never land in a commit:

```bash
cp -R "$REPO/move/rehearsal" ~/njangi-multisig/rehearsal-package && cd ~/njangi-multisig/rehearsal-package
```

```bash
sui client publish
```

This one is signed by the deployer key, the ordinary way. The CLI writes
`Published.toml` next to the package. Read the two ids from it:

```bash
CAP=$(grep upgrade-capability Published.toml | cut -d'"' -f2); PKG=$(grep published-at Published.toml | cut -d'"' -f2); echo "$CAP $PKG"
```

**Check.** The package's upgrade key is held by the deployer, at version 1:

```bash
sui client object "$CAP" --json | jq -r '.owner.AddressOwner, .content.version'
```

### 6. Hand its upgrade key to the multisig

Check the address against the recipe (the check from step 2), then:

```bash
sui client transfer --to "$MS" --object-id "$CAP"
```

**Check.** The holder is now the multisig:

```bash
[ "$(sui client object "$CAP" --json | jq -r .owner.AddressOwner)" = "$MS" ] && echo "the multisig holds the upgrade key"
```

### 7. Upgrade the package with two signatures

Make "version 2": in `sources/rehearsal.move`, change the `1` that `version`
returns to `2`.

```bash
sed -i '' 's/{ 1 }/{ 2 }/' sources/rehearsal.move
```

Build the upgrade without signing it, with the multisig as the sender:

```bash
TX=$(sui client upgrade --upgrade-capability "$CAP" --sender "$MS" --serialize-unsigned-transaction | tail -1)
```

Now what each signer does before signing an upgrade. Decode the bytes, build
the same code locally, and let the check compare them:

```bash
sui keytool decode-or-verify-tx --tx-bytes "$TX" --json > ../upgrade.decoded.json
```

```bash
sui move build --dump-bytecode-as-base64 > ../upgrade.build.json
```

```bash
node "$REPO/scripts/upgrade-key-check.mjs" upgrade-tx --decoded ../upgrade.decoded.json --build ../upgrade.build.json --sender "$MS" --cap "$CAP" --package "$PKG"
```

Every line must say `PASS`, and the last line must say that the transaction
upgrades that package to the code built from this folder and does nothing
else. It also prints the most gas the transaction may spend and the epoch it
is valid until. If any line says `FAIL`, do not sign.

Then run the signing round from step 4 on this `$TX` (dry run, two
signatures, combine, verify, execute).

**Check.** The upgrade key shows version 2 and a new package id:

```bash
sui client object "$CAP" --json | jq -r '.content.version, .content.package'
```

### 8. Bring `Published.toml` up to date by hand

After a normal upgrade the CLI rewrites `Published.toml`. After a
multisig-signed one **it does not**: the file still says version 1. Leave it
like that and the next upgrade builds, but fails its dry run with
`PackageIDDoesNotMatch`.

```bash
NEWPKG=$(sui client object "$CAP" --json | jq -r .content.package)
```

```bash
sed -i '' "s/^published-at = .*/published-at = \"$NEWPKG\"/; s/^version = .*/version = 2/" Published.toml
```

**Check.** `published-at` is the new package id, `original-id` is unchanged,
`version` is 2:

```bash
grep -E "published-at|original-id|^version" Published.toml
```

### 9. Hand the key back

This proves a hand-over can be reversed while two signers are available.

```bash
TX=$(sui client transfer --to "$(sui client active-address)" --object-id "$CAP" --sender "$MS" --serialize-unsigned-transaction | tail -1)
```

Run the signing round on it.

**Check.** The deployer holds the key again:

```bash
sui client object "$CAP" --json | jq -r .owner.AddressOwner
```

### Things to get wrong on purpose

Do these once, on the rehearsal package, so you recognise them later.

- **One signature.** Combine with `--sigs "$SIG_1"` only. Combining works.
  The verify step prints an error with
  `Insufficient weight=1 threshold=2`, and executing is refused.
- **Keys in another order.** Run `multi-sig-address` with
  `"$PK_B" "$PK_A" "$PK_C"`. The address is a different one. Anything sent
  there would need its own recipe to move.
- **A stale `Published.toml`.** Skip step 8, build a second upgrade and dry
  run it.

## Stage 2: the live testnet contracts

Read [Decisions](#decisions-the-owner-still-has-to-make) first: the
recommendation is to rehearse on Stage 1 and to run this stage on testnet
only if you choose to. It is the order mainnet will use.

Before you start:

- Stage 1 went through cleanly, with the people who will really sign.
- Pull request #292 (the contract monitor and the approved list) is merged.
  Until it is, the list, the monitor and `scripts/upgrade-key-check.mjs`
  exist only on its branch.
- The multisig holds at least 0.1 SUI for the small transactions here. A
  real upgrade needs about 2 SUI (the last two cost about 1.94 SUI each).
- You have prepared, but not merged, the change to the approved list
  ([below](#the-approved-list-changes-in-the-same-sitting)).
- You expect alerts. From the first step until the list change is merged,
  the contract monitor reports `WATCHED_CHANGED` and then
  `UPGRADE_KEY_MOVED` and opens an issue for each. That is the monitor
  working.

Load the ids from the approved list (run from the repository root):

```bash
cd "$REPO" && LIST=src/config/approved-contracts.json
```

```bash
export UPGRADE_CAP=$(jq -r '.networks.testnet.upgradeCap' $LIST) PACKAGE=$(jq -r '.networks.testnet.versions | max_by(.version).packageId' $LIST) DEPLOYER=$(jq -r '.networks.testnet.upgradeAuthority' $LIST)
```

```bash
export REGISTRY=$(jq -r '.networks.testnet.watched[] | select(.label == "Asset registry admin").id' $LIST) COMPLIANCE_CONFIG=$(jq -r '.networks.testnet.watched[] | select(.label == "Compliance config admin").id' $LIST) ATTESTOR_CAP=$(jq -r '.networks.testnet.watched[] | select(.label == "Attestor cap holder").id' $LIST)
```

```bash
echo "$UPGRADE_CAP $PACKAGE $DEPLOYER $REGISTRY $COMPLIANCE_CONFIG $ATTESTOR_CAP" | tr ' ' '\n'
```

Six ids, none empty. Then confirm the starting point:

```bash
[ "$(sui client active-address)" = "$DEPLOYER" ] && echo "signing as the deployer"
```

```bash
node scripts/upgrade-key-check.mjs holders --multisig "$MS"
```

It lists the five roles, who holds each, and ends with
`0 of 5 are held by the multisig.` This is the check after every step below;
the count goes up by one each time.

### The order

Steps 1 to 4 are signed by the deployer key. Each command is shown twice:
first as a dry run, which signs nothing and must end in `success`, then for
real. **The only difference is `--dry-run` or `--yes`, so read the line
before pressing Enter.**

Before each one, repeat the address check from Stage 1 step 2.

**1. Asset registry admin.**

```bash
npm run registry:setup -- transfer-admin --network testnet --package "$PACKAGE" --registry "$REGISTRY" --to "$MS"
```

```bash
npm run registry:setup -- transfer-admin --network testnet --package "$PACKAGE" --registry "$REGISTRY" --to "$MS" --yes
```

The first form prints the transaction and `dry run: success` and signs
nothing. The second signs it and waits until the chain shows the new admin.
Check: `holders` says 1 of 5.

**2. Attestor cap.** Skip steps 2 and 3 if you decided the attestor cap does
not go to this multisig.

```bash
sui client call --dry-run --package "$PACKAGE" --module njangi_compliance --function transfer_attestor_cap --args "$ATTESTOR_CAP" "$MS"
```

```bash
sui client call --package "$PACKAGE" --module njangi_compliance --function transfer_attestor_cap --args "$ATTESTOR_CAP" "$MS"
```

Check: `holders` says 2 of 5.

**3. Expected issuer.** From this moment, attestations issued by the old
address are no longer accepted.

```bash
sui client call --dry-run --package "$PACKAGE" --module njangi_compliance --function set_expected_issuer --args "$COMPLIANCE_CONFIG" "$MS"
```

```bash
sui client call --package "$PACKAGE" --module njangi_compliance --function set_expected_issuer --args "$COMPLIANCE_CONFIG" "$MS"
```

Check: `holders` says 3 of 5. Set `NEXT_PUBLIC_NJANGI_ATTESTATION_ISSUER`
to the multisig address wherever the app is configured.

**4. Compliance config admin.** It goes after step 3 because step 3 needs
the admin's signature, and the admin is still the deployer.

```bash
sui client call --dry-run --package "$PACKAGE" --module njangi_compliance --function set_config_admin --args "$COMPLIANCE_CONFIG" "$MS"
```

```bash
sui client call --package "$PACKAGE" --module njangi_compliance --function set_config_admin --args "$COMPLIANCE_CONFIG" "$MS"
```

Check: `holders` says 4 of 5.

**5. The multisig proves it can use each role.** Three transactions that
change nothing: each hands a role to the address that already has it. Build
one, run the signing round on it, then build the next. The third is only for
an attestor cap that moved in step 2.

```bash
TX=$(sui client call --package "$PACKAGE" --module njangi_price_validator --function transfer_registry_admin --args "$REGISTRY" "$MS" --sender "$MS" --serialize-unsigned-transaction | tail -1)
```

```bash
TX=$(sui client call --package "$PACKAGE" --module njangi_compliance --function set_expected_issuer --args "$COMPLIANCE_CONFIG" "$MS" --sender "$MS" --serialize-unsigned-transaction | tail -1)
```

```bash
TX=$(sui client call --package "$PACKAGE" --module njangi_compliance --function transfer_attestor_cap --args "$ATTESTOR_CAP" "$MS" --sender "$MS" --serialize-unsigned-transaction | tail -1)
```

Each must execute with `success`. **If one does not, stop here.** The
deployer still holds the upgrade key and can repair the role:
`njangi_compliance::reset_config_admin` (arguments: upgrade key, config, new
admin), `njangi_compliance::mint_attestor_cap` (argument: upgrade key), or,
for the registry, a new one made canonical with
`npm run registry:setup -- bless --registry <its id>`.

**6. The upgrade key.** The step that matters. Repeat the address check
first.

```bash
npm run registry:setup -- transfer-upgrade-cap --network testnet --package "$PACKAGE" --registry "$REGISTRY" --to "$MS"
```

```bash
npm run registry:setup -- transfer-upgrade-cap --network testnet --package "$PACKAGE" --registry "$REGISTRY" --to "$MS" --yes
```

Check: `holders` says 5 of 5. For a check that exits with an error unless
everything is there:

```bash
node scripts/upgrade-key-check.mjs holders --multisig "$MS" --require-all
```

**7. The multisig proves it holds the upgrade key, without upgrading.**
`bless_canonical` needs the upgrade key and changes nothing on a registry
that is already blessed.

```bash
TX=$(sui client call --package "$PACKAGE" --module njangi_price_validator --function bless_canonical --args "$REGISTRY" "$UPGRADE_CAP" --sender "$MS" --serialize-unsigned-transaction | tail -1)
```

Run the signing round on it. `success` means two signers can use the upgrade
key.

**8. Merge the approved-list change.** Next section.

### The approved list changes in the same sitting

`src/config/approved-contracts.json` names who is expected to hold each of
these objects. After the hand-over, five values change to the multisig
address: `upgradeAuthority`, and `expected` in each of the four `watched`
entries. (If the attestor cap went elsewhere, its entry and the expected
issuer's entry name that address.)

For "everything to the multisig", this makes the edit:

```bash
jq --arg ms "$MS" '.networks.testnet.upgradeAuthority = $ms | .networks.testnet.watched |= map(.expected = $ms)' src/config/approved-contracts.json > /tmp/approved.json && mv /tmp/approved.json src/config/approved-contracts.json
```

**Check.** Exactly five lines changed, and the list still passes its tests:

```bash
git diff --stat src/config/approved-contracts.json
```

```bash
npx jest src/__tests__/scripts/contract-guard.test.ts
```

Prepare this as a pull request before the hand-over, and merge it right
after step 7. Merging it earlier makes the monitor alert the other way
round. Once it is merged:

```bash
node scripts/contract-monitor.mjs --network testnet
```

It must print `contract-monitor: ok`. Then close the issues the hand-over
opened: the "Contract monitor alert" ones and "Approved contract list
changed". The member page `/contract` shows the new holder of the upgrade
key from the same list.

Nothing in `move/` changes: the pin holds the upgrade key's object id, which
is the same as before.

### Handing it all back

The same calls, sent by the multisig, with the deployer's address as the
target. Each is built with `--sender "$MS" --serialize-unsigned-transaction`
and goes through the signing round. For example, the upgrade key:

```bash
TX=$(sui client transfer --to "$DEPLOYER" --object-id "$UPGRADE_CAP" --sender "$MS" --serialize-unsigned-transaction | tail -1)
```

Then revert the approved-list change the same way it was made.

## Upgrading Njangi with the multisig

Once the multisig holds the upgrade key, the upgrade step in `CLAUDE.md`
("the CLI holds the deployer key and rewrites `Published.toml` itself") is
replaced by this. Everything around it stays: one pull request per upgrade,
merged first; the approved list; the Vercel id last.

1. **Check the gas.** The multisig pays. The last two upgrades cost about
   1.94 SUI each: `sui client gas "$MS"`.
2. **Build it unsigned**, from `move/` on the merged commit, with the
   testnet manifest active (`npm run validate:move-network`):

   ```bash
   cd "$REPO/move" && TX=$(sui client upgrade --upgrade-capability "$UPGRADE_CAP" --sender "$MS" --serialize-unsigned-transaction | tail -1)
   ```

3. **Dry run it**: `sui client serialized-tx "$TX" --dry-run` must end in
   `success`.
4. **Send the bytes to the signers.** Each one, on their own checkout of the
   same commit, decodes them, builds the code and runs the check. With no
   `--cap` and `--package`, the check takes the upgrade key, the package
   being replaced and the policy from the approved list:

   ```bash
   sui keytool decode-or-verify-tx --tx-bytes "$TX" --json > /tmp/upgrade.decoded.json
   ```

   ```bash
   sui move build --dump-bytecode-as-base64 > /tmp/upgrade.build.json
   ```

   ```bash
   node "$REPO/scripts/upgrade-key-check.mjs" upgrade-tx --decoded /tmp/upgrade.decoded.json --build /tmp/upgrade.build.json --sender "$MS"
   ```

   A signer signs only when every line says `PASS`.
5. **Sign, combine, verify, execute**: the signing round.
6. **Record the result.** The new package id is on the upgrade key:
   `sui client object "$UPGRADE_CAP" --json | jq -r '.content.version, .content.package'`.
   Edit `published-at` and `version` under `[published.testnet]` in
   `move/Published.toml` **by hand** (Stage 1 step 8 shows why), then
   continue with the usual steps of an upgrade: the approved list, the
   lineage table, the Vercel id.

### Trying it without moving anything

Before any hand-over you can build Njangi's upgrade unsigned with **today's
holder** as the sender, dry run it and run the check on it. Nothing is
signed and the upgrade key is not used:

```bash
cd "$REPO/move" && TX=$(sui client upgrade --upgrade-capability "$UPGRADE_CAP" --sender "$DEPLOYER" --serialize-unsigned-transaction | tail -1)
```

```bash
sui client serialized-tx "$TX" --dry-run
```

Then the three commands of step 4 above, with `--sender "$DEPLOYER"`.

**Careful with this one.** Without `--serialize-unsigned-transaction`, the
same command signs with the deployer key and performs the upgrade. Check the
flag is on the line before pressing Enter. The sender also has to hold
enough SUI for the gas budget even though nothing is spent.

## What each signer does

A signer needs the `sui` CLI, their key in its keystore, and for upgrades a
checkout of this repository.

1. **Once:** make a key (`sui client new-address ed25519 <a name>`), write
   the recovery phrase on paper, and send the **public** key
   (`sui keytool list`, the `publicBase64Key` line) to whoever keeps the
   recipe. Then compute the multisig address yourself from the three public
   keys and compare it with the one you were given.
2. **Each time:** you are sent the transaction bytes. Decode them:

   ```bash
   sui keytool decode-or-verify-tx --tx-bytes "$TX"
   ```

   Read the sender (it must be the multisig), the function being called and
   the addresses in its arguments. For an upgrade, run the three commands in
   step 4 of the section above. If it is not what you were told to expect,
   do not sign, and say so.
3. **Sign and send the signature back.** It is not secret.

   ```bash
   sui keytool sign --address <your key's name> --data "$TX" --json | jq -r .suiSignature
   ```

Never send anyone your recovery phrase or keystore file. Nobody needs them
to combine signatures.

## If a key is lost or stolen

- **One key lost.** The other two still sign. Do not wait: make a new
  multisig with a replacement key (a new recipe, so a new address), and hand
  everything over to it from the old one, roles first and the upgrade key
  last, exactly as in Stage 2. Then update the approved list.
- **One key stolen, or you are not sure.** One key cannot sign alone. Treat
  it as lost and move to a new multisig promptly, before a second key is at
  risk.
- **Two keys lost.** The multisig can never sign again. No upgrade is
  possible after that, the registry and the compliance settings stay as they
  are for good, and nothing can repair them. Circles keep working as they
  do today, because contributions, payouts and refunds need no admin key.
  But nothing can be fixed or added on that lineage.

So: three signers who keep their recovery phrases on paper, in three
different places, and a check, a few times a year, that each of them can
still sign (the transaction in Stage 1 step 4 is enough).

## Decisions the owner still has to make

1. **Who the three signers are.** A multisig protects only as far as its
   keys are held by different people on different devices. One more fact
   belongs in this decision: if one person holds two of the three keys, that
   person can sign alone, and the third signer only matters when a key is
   lost. *Recommendation:* three keys held by three different people, at
   least one of them outside the company, so every change needs a second
   person; that signer runs Stage 1 with you once before mainnet. The cost
   is speed: an urgent fix needs one of two other people to be reachable.
2. **The notice before an upgrade: where, and how long.** The chain does not
   enforce a delay; the notice is a promise you keep by procedure.
   *Recommendation:* seven days for a planned upgrade, posted on the site's
   contract page and in the public repository, with the commit that will be
   published; an urgent fix may go sooner, with the reason published the
   same day. The contract page has no "coming upgrade" section yet. A delay
   enforced by the chain itself would need a custom upgrade policy, which is
   not built.
3. **Whether the attestor cap shares this multisig.** In the multisig, every
   attestation needs two signers at a terminal, and the operator console
   (`/admin/compliance`), which signs with one key, cannot issue. On one
   key, issuing is quick, and that key is one more thing to protect.
   *Recommendation:* the same multisig at launch, while attestations are not
   part of daily operation; move it to a dedicated signer, with the multisig
   still holding the config admin, when issuing becomes routine. The
   multisig can replace the issuer at any time.
4. **Rehearse on the live testnet contracts or on a throwaway package.**
   *Recommendation: the throwaway package (Stage 1).* A slip on the live
   lineage is permanent and would freeze the contracts the testnet pilot
   runs on, while the rehearsal package exercises the same mechanics and
   costs nothing to lose. Every Njangi-specific call in Stage 2 has been dry
   run against the live testnet objects. Run Stage 2 on testnet only if you
   also want every testnet upgrade to need two signers from then on.
5. **Where the real keys live.** Keys made with `sui client new-address` are
   files on a disk. *Recommendation:* for mainnet, each signer on their own
   device, and at least one key on a hardware signer. Hardware signing was
   not tested for this runbook; rehearse it in Stage 1 before relying on it.

## What changes on mainnet

Mainnet launches on a fresh lineage, and its order is in
`docs/mainnet-publish-scope.md`: publish and set up with the deployer key,
then hand over, and only then point the app at the package. The hand-over
there is Stage 2 of this runbook, with `--network mainnet` and the mainnet
ids, and with `networks.mainnet` in the approved list naming the multisig
from the first day. The app does not point at the package until the
hand-over is confirmed on chain, so members are never sent to contracts that
one key can change.

A publish can also be signed by the multisig itself (build with
`sui client publish --sender "$MS" --serialize-unsigned-transaction`, then
the signing round), in which case the upgrade key is created in the
multisig's hands. That was tested with the rehearsal package. The CLI writes
no `Published.toml` in that case, so it has to be written by hand, and the
setup script signs with the deployer key, so it would need adapting first.

## What was tested, and how

Checked on 2026-12-19 with Sui CLI 1.86.0. No transaction was signed with
any real key, and nothing was submitted to testnet or mainnet.

| What | How it was checked |
|---|---|
| Address from three keys; order, weights and threshold each change it | Run with throwaway keys of three key types; compared with the Sui TypeScript SDK's result |
| Sign, combine, verify, execute; any two of three; one signature refused; a signed transaction cannot run twice | Run on a throwaway local network |
| Publish, hand the upgrade key to the multisig, upgrade with two signatures, hand it back | Run on a throwaway local network with the rehearsal package |
| `Published.toml` is not updated by a multisig-signed publish or upgrade; a stale file fails the next upgrade; the hand edit fixes it | Run on a throwaway local network |
| `scripts/upgrade-key-check.mjs upgrade-tx` | Against that real unsigned upgrade, and in tests against altered copies of it |
| The four Njangi hand-over calls, the upgrade key transfer, `bless_canonical`, `reset_config_admin` | Built unsigned against the live testnet objects and dry run. All succeed |
| `npm run registry:setup -- transfer-admin` and `transfer-upgrade-cap` | Dry run form only, against live testnet |
| `scripts/upgrade-key-check.mjs holders` | Against live testnet (read only) |
| Publishing the rehearsal package on testnet | Built unsigned and dry run only |
| The two-epoch validity of a built transaction | Read from transactions built on testnet and on the local network |
| The approved-list edit | Run on a copy: five lines change and the list still validates |

Not checked, because each needs a real signature or something this check
did not have:

- Anything executed on testnet: Stage 1 as written, and Stage 2.
- The Njangi-specific calls **sent by a multisig**. They can only run once a
  multisig holds the role. The same calls dry run from the current holder,
  and multisig-signed calls of other functions ran on the local network.
- Njangi's own upgrade as an unsigned transaction. On the day of the check
  the installed CLI was one protocol version behind testnet, and updating
  the CLI was left to the owner.
- `suiup install sui@testnet -y`. It worked for the last upgrades; it was
  not run again.
- Hardware signers, zkLogin, passkey and ML-DSA-65 keys in a multisig.
- The faucet page.
