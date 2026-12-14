# Environment Configuration

The repo now uses one canonical local env file:

- local source of truth: `.env.local` in the repo root (git-ignored)
- template: [`.env.example`](../.env.example)

## Local development

1. Copy [`.env.example`](../.env.example) to `.env.local` in the repo root.
2. Fill in the canonical keys only.
3. Run `npm run validate:env`.

The standalone WhatsApp bot backend (`whatsapp-bot-backend/`) is retired. The
app itself now serves the WhatsApp webhook and runs the WhatsApp notification
crons; see [`whatsapp-bot-backend/DEPRECATED.md`](../whatsapp-bot-backend/DEPRECATED.md).
The app never reads `whatsapp-bot-backend/.env.local`, and
`npm run validate:env` warns while that file exists. Move any value you still
need into the root `.env.local`, then delete the file.

## Canonical naming

Use these network-specific public keys:

- `NEXT_PUBLIC_SUI_NETWORK`
- `NEXT_PUBLIC_TESTNET_RPC_URL`
- `NEXT_PUBLIC_MAINNET_RPC_URL`
- `NEXT_PUBLIC_TESTNET_RPC_ALT`
- `NEXT_PUBLIC_MAINNET_RPC_ALT`
- `NEXT_PUBLIC_TESTNET_GRAPHQL_URL`
- `NEXT_PUBLIC_MAINNET_GRAPHQL_URL`
- `NEXT_PUBLIC_TESTNET_PACKAGE_ID`
- `NEXT_PUBLIC_MAINNET_PACKAGE_ID`
- `NEXT_PUBLIC_TESTNET_WHATSAPP_PACKAGE_ID`
- `NEXT_PUBLIC_MAINNET_WHATSAPP_PACKAGE_ID`
- `NEXT_PUBLIC_TESTNET_WHATSAPP_REGISTRY_ID`
- `NEXT_PUBLIC_MAINNET_WHATSAPP_REGISTRY_ID`

Keep server/runtime keys unprefixed:

- `ENOKI_API_KEY_TESTNET`, `ENOKI_API_KEY_MAINNET`: the Enoki private key that
  fetches zkLogin salts and zkProofs. Never give it a `NEXT_PUBLIC_` prefix;
  Next.js inlines those values into the browser bundle.
- `WHATSAPP_*`
- `DATABASE_URL`
- `FRONTEND_URL`: the base URL for links in WhatsApp circle-event messages
  (defaults to `https://njangionchain.com`).

`BACKEND_AUTH_TOKEN`, `WHATSAPP_BACKEND_URL`, `CIRCLE_BACKEND_URL` and
`ANALYTICS_URL` were removed in June 2026 along with the bot backend. No app
code reads them; `npm run validate:env` warns when one is set in `.env.local`.
Delete any that are still set, locally or in Vercel. `.env.example` lists the
other variables that were removed with the bot.

`WHATSAPP_API_VERSION` and `WHATSAPP_WEBHOOK_URL` were removed in October
2026. No code read either one; `npm run validate:env` warns when one is set.
The Graph API version is the `WHATSAPP_GRAPH_API_VERSION` constant in
[`src/lib/whatsapp-graph-api.ts`](../src/lib/whatsapp-graph-api.ts), and the
webhook callback URL is set in Meta's App Dashboard. Delete both, locally and
in Vercel. `WHATSAPP_BUSINESS_ACCOUNT_ID` is optional: no code reads it.

## Deprecated aliases

The app still tolerates these as one-release shims and warns when it uses them:

- `NEXT_PUBLIC_PACKAGE_ID`
- `NEXT_PUBLIC_WHATSAPP_PACKAGE_ID`
- `NEXT_PUBLIC_WHATSAPP_REGISTRY_ID`
- `SUI_WHATSAPP_LINKS_REGISTRY_ID`
- `NEXT_PUBLIC_SUI_RPC_URL`
- `NEXT_PUBLIC_SUI_GRAPHQL_URL`
- `SUI_GRAPHQL_URL`
- `TESTNET_GRAPHQL_URL`
- `MAINNET_GRAPHQL_URL`

If a canonical key and a legacy alias are both set with different values, startup fails.

## Removed: `NEXT_PUBLIC_ENOKI*`

`NEXT_PUBLIC_ENOKI_TESTNET`, `NEXT_PUBLIC_ENOKI_MAINNET` and `NEXT_PUBLIC_ENOKI`
were removed, not deprecated. Next.js inlines every `NEXT_PUBLIC_*` variable the
code reads into the browser bundle, so a key stored in one was public; that is
how the Enoki key leaked before its 2026-07-04 rotation. The app no longer reads
them, so they configure nothing: zkLogin gets its key only from
`ENOKI_API_KEY_*`. `npm run validate:env` fails while any of them is set.

If one ever held a key, move it to `ENOKI_API_KEY_*`, rotate it in the Enoki
portal (a new key in the same Enoki app keeps every address), then delete the
alias everywhere, including every Vercel environment (`vercel env ls` shows
Production, Preview and Development).

## Hosted environment (Vercel)

The app deploys on **Vercel**; production Postgres is **Neon**. There is no
per-app config-sync script — set environment variables directly in the Vercel
project dashboard (Project → Settings → Environment Variables).

- Server-only secrets (`ZKLOGIN_SESSION_ENC_KEY`, `WALRUS_PII_MASTER_KEY` and, during
  a key rotation, `WALRUS_PII_PREVIOUS_MASTER_KEY`,
  `INTERNAL_NOTIFY_SECRET`, `CRON_SECRET`,
  `ENOKI_API_KEY_TESTNET`/`ENOKI_API_KEY_MAINNET`, `LEGAL_ACCEPT_IP_SALT`,
  `RATE_LIMIT_KEY_SALT`, ramp secrets, etc.) must
  **not** carry the `NEXT_PUBLIC_` prefix, so Next.js keeps them off the client
  bundle.
- `RATE_LIMIT_KEY_SALT` keys the HMAC in every rate-limit bucket
  (`src/lib/rate-limit-key.ts`), so the Postgres `rate_limits` table never
  holds a raw client IP, email or address. Unset, the limiter uses
  `LEGAL_ACCEPT_IP_SALT`; with both unset it degrades to unsalted SHA-256 and
  warns (`npm run validate:env` reports it). Changing the salt only resets the
  current windows (at most 10 minutes), so it rotates freely. Rows are swept
  24 hours after their window started, on the limiter's own writes (no cron).
- `NEXT_PUBLIC_*` values must be present at build time, before `next build`.
- Cron jobs (your-turn nudges, circle-event relays, Walrus renewal) are
  declared in [`vercel.json`](../vercel.json)
  and authenticate with `CRON_SECRET`.

Validate the local env before deploying:

```bash
npm run validate:env
```

## Walrus blob renewal

Each linked WhatsApp number or group id is stored as an encrypted Walrus blob,
and Walrus keeps a blob only for the epochs it was paid for
(`WALRUS_STORAGE_EPOCHS`, default 5). The on-chain link anchors never expire,
so `/api/cron/walrus-renewal` (daily at 03:00 UTC) re-stores every blob that has
`RENEWAL_THRESHOLD_EPOCHS` (default 2) or fewer epochs left, and points
`whatsapp_phone_index` at the new copy.

Both settings count **Walrus** epochs, which are not Sui epochs: a Walrus epoch
lasts a day on testnet and two weeks on mainnet. With the defaults a blob is
re-stored about 3 epochs after it was stored (3 days on testnet, 6 weeks on
mainnet), for 5 more. Keep `WALRUS_STORAGE_EPOCHS` above
`RENEWAL_THRESHOLD_EPOCHS`, and the threshold at 1 or more (lower values fall
back to 2).

The cron reads the current Walrus epoch from the Walrus System object of the
active network:

| Network | System object (default) | Override |
| --- | --- | --- |
| testnet | `0x6c2547cbbc38025cf3adac45f63cb0a8d12ecf777cdc75a4971612bf97fdf6af` | `WALRUS_SYSTEM_OBJECT_ID_TESTNET` |
| mainnet | `0x2134d52768ea07e8c43570ef975eb3e4c27a39fa6396bef985b5abc58d03ddd2` | `WALRUS_SYSTEM_OBJECT_ID_MAINNET` |

The defaults come from the
[Walrus network reference](https://docs.wal.app/docs/network-reference). Leave
the overrides empty unless `WALRUS_PUBLISHER_URL` stores on a different Walrus
deployment, for example after a testnet redeploy.

A link whose data key was deleted (the circle was unlinked or the number
erased; see [Rotating the WhatsApp PII keys](#rotating-the-whatsapp-pii-keys))
is not renewed: its blobs no longer open, so the run counts it as `erased` and
drops its index row. Each run also deletes the data keys of links unlinked more
than 48 hours earlier that the circle-events cron didn't delete after the
unlink confirmation (`unlinkedKeysDeleted`).

Each run logs `[cron/walrus-renewal] run complete` with `walrusEpoch`,
`considered`, `skipped`, `renewed`, `failed`, `raced`, `erased`, `deferred`,
`leaseMismatches` and `unlinkedKeysDeleted`. It answers 500 instead when:

- the Walrus epoch can't be read. Nothing is renewed, and the error names the
  System object and its override variable.
- a renewed blob's new lease ends within `RENEWAL_THRESHOLD_EPOCHS` epochs of
  the current one (`leaseMismatches`). The renewals stand, but those rows would
  be re-stored every day: either the publisher stores on another Walrus
  deployment than the System object the cron reads, or `WALRUS_STORAGE_EPOCHS`
  is not above `RENEWAL_THRESHOLD_EPOCHS`.
- the unlinked links' data keys can't be deleted. The renewals stand, and the
  next run tries again.

A run renews the blobs closest to expiry first, then blobs with no recorded end
epoch, then blobs whose lease has already ended. It starts no renewal after 45
seconds (the function may run for 60), and counts what it didn't reach as
`deferred`. Those are tried again the next day, ahead of any lease with more
time left. Renewals run one at a time, each a Walrus download plus an upload,
so a run renews only as many blobs as fit in those 45 seconds. If `deferred`
stays above zero day after day, renewals are falling behind; a larger
`WALRUS_STORAGE_EPOCHS` (Walrus allows up to 53) makes each blob need renewal
less often.

## Rotating the WhatsApp PII keys

Each linked WhatsApp number is encrypted (AES-256-GCM) under a random data
key of its own before the app uploads it to Walrus, and the encrypted envelope
names that key by id. The data keys live only in Postgres, in
`whatsapp_pii_keys`, each wrapped under `WALRUS_PII_MASTER_KEY`
([`src/lib/whatsapp-pii-keys.ts`](../src/lib/whatsapp-pii-keys.ts)). So the
master key alone opens no envelope, and rotating it changes no blob: the
data keys are re-wrapped in the database (`npm run rewrap:pii-keys`), which
takes minutes. Unlinking a circle or erasing a number deletes the link's data
key, after which no copy of its envelope opens, under any master key.

Links made before per-link data keys (envelope v1) are sealed with
`WALRUS_PII_MASTER_KEY` itself and carry no key id. They still open, and
renewal still re-seals them under the current master key, so while any exist a
rotation also waits for them to cycle (step 6 below).

Replacing the master key on its own makes every existing link unreadable:
circle notifications, member lookups, the webhook's fallback scan and the
daily blob renewal fail on every key it wrapped. The WhatsApp crons halt rather
than skip those links, because a data key the deployment can't unwrap reads as
a failure, never as an erased link.

`WALRUS_PII_PREVIOUS_MASTER_KEY` makes a rotation safe. While it is set, the app
unwraps each data key with whichever key wrapped it (every row names it in
`kek_id`), and opens a v1 envelope with the current key first, then the
previous one (the GCM authentication tag shows which key sealed it).
Everything the app wraps or seals uses the current key. Leave the variable
empty outside a rotation. `npm run validate:env` rejects a previous key that
equals the master key or doesn't decode to 32 bytes.

### Rotating `WALRUS_PII_MASTER_KEY`

1. Get the current key's value. Vercel doesn't show a Sensitive variable's value
   again, so it has to come from wherever you stored it. Without it, the
   existing links can't be read.
2. Generate the new key: `openssl rand -hex 32`.
3. In every Vercel environment whose database holds linked numbers (Production
   at least), set both variables before you redeploy:
   - `WALRUS_PII_PREVIOUS_MASTER_KEY`: the current (old) key
   - `WALRUS_PII_MASTER_KEY`: the new key

   Both are server-only secrets: mark them Sensitive, and never give either a
   `NEXT_PUBLIC_` name.
4. Redeploy. Vercel applies environment changes only to new deployments. Note
   the first 03:00 UTC after the new deployment went live: every renewal from
   that cron run on uses the new key.
5. Once that deployment is live, re-wrap the data keys. Run the script from a
   machine with the production `DATABASE_URL` and both keys set as above in
   its environment (not in a file you keep):

   ```bash
   npm run rewrap:pii-keys -- --dry-run
   npm run rewrap:pii-keys
   ```

   It re-wraps every data key under the new key and changes no blob, and its
   last line should read `data keys still not under the new master key: 0`.
   Don't run it before the redeploy: a deployment that holds only the old key
   can't unwrap a re-wrapped data key. A key it can't open is named by its key
   id and the run exits 1: a key wrapped under neither value means the
   previous key isn't the one that wrapped it. The script is safe to re-run,
   and new links made meanwhile are already wrapped under the new key.
6. If any link predates per-link data keys, wait for its envelopes to move to
   the new key. This query counts the index rows of such links (they have no
   data key):

   ```sql
   SELECT COUNT(*)
     FROM whatsapp_phone_index idx
    WHERE NOT EXISTS (
            SELECT 1 FROM whatsapp_pii_keys k
             WHERE k.phone_hmac = idx.phone_hmac AND k.circle_id = idx.circle_id
          );
   ```

   If it returns 0, go on to step 7. Otherwise wait until both of these hold:
   - At least `WALRUS_STORAGE_EPOCHS` Walrus epochs have passed since that 03:00
     UTC run (5 by default, or the largest value the app has used; a Walrus
     epoch is a day on testnet and two weeks on mainnet). Every v1 blob sealed
     with the old key was stored for at most that long, so by then none of
     them is served. That includes the original blobs the on-chain link anchors
     point at: renewal updates only `whatsapp_phone_index`, and the app's
     on-chain fallbacks still read the anchors.
   - This query, run against the production database with your timestamp in
     both places, in UTC (`created_at` has no time zone; Neon writes it in
     UTC), returns no rows. It lists the index rows of v1 links that already
     existed at that cron run and have had no renewal since, each renewal being
     recorded in `walrus_renewal_audit`:

     ```sql
     SELECT idx.id, idx.circle_id
       FROM whatsapp_phone_index idx
      WHERE idx.created_at < TIMESTAMP '2026-10-03 03:00:00'
        AND NOT EXISTS (
              SELECT 1 FROM whatsapp_pii_keys k
               WHERE k.phone_hmac = idx.phone_hmac AND k.circle_id = idx.circle_id
            )
        AND NOT EXISTS (
              SELECT 1
                FROM walrus_renewal_audit audit
               WHERE audit.index_row_id = idx.id
                 AND audit.renewed_at >= TIMESTAMPTZ '2026-10-03 03:00:00+00'
            );
     ```

     The cron re-stores a blob once `RENEWAL_THRESHOLD_EPOCHS` or fewer of its
     epochs remain, so each of these rows comes up within
     `WALRUS_STORAGE_EPOCHS` − `RENEWAL_THRESHOLD_EPOCHS` Walrus epochs of that
     run (3 with the defaults; later if runs report `deferred`), before the
     first condition holds. A row that never drops off is one the cron fails to
     re-store; its `[walrus-renewal] blob renewal failed` log line names the row
     id and the error. If that blob's lease has already run out, the link is
     broken with or without the old key, and the circle admin has to link
     WhatsApp again.
7. Delete `WALRUS_PII_PREVIOUS_MASTER_KEY` and redeploy. Then destroy your
   copies of the old key. That also makes the wrapped data keys in database
   backups from before the re-wrap useless.

To back out part-way, swap the two values instead of deleting one, then run
`npm run rewrap:pii-keys` again: data keys created or re-wrapped since the
deploy are wrapped under the new key, and v1 blobs written since then are
sealed with it. A log line saying a data key "is wrapped under a key that is
neither WALRUS_PII_MASTER_KEY nor WALRUS_PII_PREVIOUS_MASTER_KEY", or that a
v1 envelope "opens with neither WALRUS_PII_MASTER_KEY nor
WALRUS_PII_PREVIOUS_MASTER_KEY", means the previous key isn't the one that
wrapped or sealed it.

A rotation protects what the app wraps or seals from then on. It doesn't take
back what the old key already protected. Walrus blobs are public and their ids
are on chain, so anyone with the old key and a copy of a v1 blob can read the
number in it. A v2 blob takes more: the old key and a copy of the data keys as
they were wrapped before the re-wrap (a database copy or backup from then). If
the old key leaked, treat every number linked before the rotation in a v1
envelope as disclosed, and the v2 ones too if such a database copy may have
leaked with it.

### `WALRUS_LOOKUP_SALT` has no rotation path

The salt keys the HMAC in `whatsapp_phone_index.phone_hmac`, the column an
inbound message is matched on, and the same HMAC in `whatsapp_pii_keys.phone_hmac`.
No job re-keys those columns, so a new salt leaves every existing row
unmatchable by phone:

- Messages from numbers linked before the change don't find their circles in
  the index. The webhook falls back to scanning the on-chain anchors, whose
  original blobs have usually lapsed.
- `scripts/process-deletion-request.mjs` can't find those rows, or those
  links' data keys, by phone.
- A confirmation call can't index a link prepared under the old salt, since
  the index takes only a link whose data key carries the same HMAC.

Rotating the salt safely needs that job written first. For each index row and
data key it would decrypt the blob, compute the HMAC of the normalized number
or group id under the new salt, and update `phone_hmac`. Until the job exists,
don't change the salt. It matters only together with a copy of the index table (with
both, someone can test candidate numbers against `phone_hmac`), and a new salt
wouldn't protect a table that has already leaked.
