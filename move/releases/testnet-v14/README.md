# Testnet v14: one round per period

The live Testnet contracts (v13) plus one change: a circle's rounds are due a
full week, 2 weeks or month apart, whatever the member count. v13 divides the
period by the number of members.

**Why a patch.** `main` can no longer upgrade the Testnet contracts: it dropped
functions v13 has, and Sui refuses that. So v14 is the commit v13 was published
from (`d1f89fa9`, PR 238) plus `pacing.patch`, which is PR 308's change to
`next_round_time` and its callers, with its tests. Nothing else from `main`
is in it: no invite list, no amount limits, no member stop vote.

**Publishing** (needs the owner's go-ahead, on the machine whose `sui` CLI holds
the deployer key):

```bash
bash scripts/upgrade-testnet-v14.sh        # checks, tests and a dry run, signs nothing
bash scripts/upgrade-testnet-v14.sh --yes  # the same, then publishes after you type "publish"
```

Any later Testnet upgrade starts from the same commit with this patch applied,
never from `main` and never from v13 alone.

**Afterwards**: add v14 to `move/Published.toml`, `src/lib/package-lineage.ts`,
`src/config/approved-contracts.json` and the table in `CLAUDE.md`, merge that,
then set `NEXT_PUBLIC_TESTNET_PACKAGE_ID` in Vercel and redeploy. The create
screen switches to the new choices with that id (`src/lib/circle-pace.ts`);
`NEXT_PUBLIC_LAUNCH_LIMITS_ENABLED` stays off, because v14 has no limits. No
repair entrypoint, no new types or events.

**Existing circles** keep their members, deposits, balances and turn order. A
weekly circle keeps its rhythm. A monthly circle's rounds move from a share of
the month to one a month, from its next collect or resume on.
