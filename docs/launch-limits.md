# Launch limits: invite list and amount caps

Option A of `owner-blockers-gtm-runbook.md` section 6: launch to a small invited
group with capped amounts while the outside audit runs. The contract enforces
both, so calling it without the app does not get around them.

## What is enforced

| Rule | Where | Refusal |
|---|---|---|
| Only invited accounts create circles | `create_circle_with_asset` | 113 |
| Only invited accounts post a security deposit | `post_security_deposit` | 113 |
| A coin without limits cannot be used for a new circle | `create_circle_with_asset` | 114 |
| One contribution is at most the coin's limit | `create_circle_with_asset` | 115 |
| One circle can hold at most the coin's limit | `create_circle_with_asset` | 116 |
| Adding seats later cannot pass that limit | `admin_set_max_members` | 97 (56 above 20 members) |
| A round opens only when every seat holds a deposit | every round open | 244 |
| Only invited accounts open a shared goal, receive its pot, or pay into it | `open_goal`, `contribute_to_goal` | 113 |
| One payment into a goal is at most the coin's contribution limit | `contribute_to_goal` | 115 |
| One goal can hold at most the coin's circle limit | `open_goal`, `contribute_to_goal` | 116 |

"Holds at most" means every security deposit plus one full round:
`members x deposit + (members - 1) x contribution`.

The last rule closes a gap: a member added between laps could otherwise pay into
a round without ever posting a deposit, which is where the list is checked.

The settings live on the AssetRegistry and only its admin (the multisig on
Mainnet) can change them. A new registry starts closed: nobody invited, no coin
allowed. **Payouts, refunds, recovery and payments into a running circle never
read them**, so removing someone or lowering a cap cannot trap or redirect money.

## Shared goals

Decided by the owner on 2026-12-27: shared goals (`njangi_goal_pool`) are part of
the first Mainnet launch and on from launch day (`NEXT_PUBLIC_GOAL_POOLS_ENABLED=true`).
That replaces the 2026-10-07 decision to wait for counsel's advice.

They use the same list and the same two numbers as circles, so there is nothing
extra to set up: `set-limits` and `invite` cover both. Unlike a circle, a goal
reads them on **every** payment in, because there is no deposit step where a member
is checked once. Paying out, cancelling and refunding never read them.

- The contribution limit is per payment, not per person. Someone can chip in $100
  several times; the goal's own limit is what bounds the total.
- Every goal ends by itself within 366 days. A goal with a target amount needs a
  date: it either refunds everyone if the target is missed (anyone can open the
  refunds, no organizer needed) or pays out what is there. A goal with only a date
  pays out on it, and anyone can send the payout.
- Nothing more can be paid in once a goal is reached or its date has passed.
- The person receiving the pot is fixed when the goal opens. Requiring them to be
  invited also catches a mistyped address, which would lose the whole pot.
- Goals opened under the older entry points have no required end. Those exist only on
  testnet. They still pay out and refund; new payments need the coin's limits set,
  and `set-limits` covers USDC, so older SUI goals take no more payments.

What the contract cannot check is the promise behind a goal. Whoever receives the pot
can keep it, and can top up the last part of a target themselves to be paid out. The
goal page says so before anyone pays: join only with people you know and trust.

## Starting values (chosen by the owner, 2026-12-27)

- USDC only. **$100** per contribution, **$1,000** held by one circle.
- Up to 15 invited people. This number is a rule for the operator, not the contract.

These are judgement calls, not derived figures. Examples at the default
half-contribution deposit: 7 people at $100 is $950 and fits; 8 is $1,100 and does not.

## Operating it

```bash
npm run registry:setup -- status --network mainnet
npm run registry:setup -- set-limits --max-contribution 100 --max-circle 1000 --network mainnet
npm run registry:setup -- invite --accounts 0x…,0x… --network mainnet
```

Each command is a dry run until `--yes` is added. `uninvite` removes people,
`open-access` lifts the list for everyone, `invite-only` brings it back.

1. The person signs in and opens "Create a circle", which shows their address with
   a copy button while they are not invited. Someone who only joins a circle can
   copy it from there too.
2. They send it to you. Check it is them through a channel you already use.
3. You invite the address. Google, Facebook and Apple sign-ins each give a
   different address, so they must keep using the same one.

Once the registry admin is a multisig, every invitation needs its signers, so
invite the first group before the handover.

The list and its events are public on chain (addresses only, no names).

## What it does not cover

- **Number of circles and goals.** An invited person can create several, each capped.
- **Testnet.** Older package versions stay callable there, so the limits bind only
  clients on the new version. A fresh Mainnet package has no older version.
- **Whoever holds the UpgradeCap or the registry admin role** can lift them.

## Separate risk: collecting early, then not paying

Verified in the code: the deposit minimum is half of one contribution
(`njangi_core::min_security_deposit`), and a deposit only ever leaves custody as a
refund to the member who posted it. Nothing makes up a missed payment.

With five people at $100, the first to collect receives $400 having paid nothing.
If they stop there, the other four are each out $100, and the $50 deposit still goes
back to the defaulter when the circle is stopped. The next round never fills; after
its due date plus 7 days the people who did pay into it are refunded. The worst case
is always `(members - 1) x contribution`, for whoever collects first, and the amount
at risk falls by one contribution for each later turn.

A slower pace does not change that amount, only how long it takes to show: in a
monthly circle a missed payment can stay unnoticed for up to about a month, and
deposits stay in the circle for as many months as it has members.

The launch caps keep that worst case under $670 per circle, whatever its size: $400 for
five people at $100, $600 for seven.

| Option | Effect | Cost |
|---|---|---|
| **1. Keep the rule, manage it by hand (chosen for launch)** | Only groups who know each other; the most trusted collect first; the risk stated in dollars before joining | No contract change. The loss stays possible |
| 2. Use the deposit for a missed payment | After the due date and a grace period, the missing share moves from the defaulter's deposit into the round | At today's minimum it covers half of one payment. Needs deposits of one or more full contributions, and counsel: a deposit would no longer be only refundable to its owner |
| 3. Hold back part of an early payout | An early collector gets part now and the rest as they keep paying | Covers most of the loss without large deposits, but removes much of the reason to collect early, and is the largest change |
| 4. Require a deposit that covers everything still owed | Full cover together with option 2 | The first collector would lock up as much as they receive |

**Decided 2026-12-27 by the owner: option 1 for launch.** No contract rule changed. The
join page states the most a member could lose, in dollars
(`(max members - 1) x contribution`, for whoever collects last). The operator's part:

- invite only groups whose members already know each other;
- have the organizer put the most trusted members first in the rotation order.

Options 2 to 4 would need a new decision from the owner, and counsel, first.
