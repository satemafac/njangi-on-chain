#!/usr/bin/env node
// migrate-postgres.mjs — Idempotent creator for every Postgres table the
// app uses. Each statement is `CREATE TABLE IF NOT EXISTS` (or unique
// `CREATE INDEX IF NOT EXISTS`), so re-runs are safe.
//
// Tables consolidated here:
//   1. salts                          (legacy; scripts/process-deletion-request.mjs)
//   2. recovery_codes                 (legacy; scripts/process-deletion-request.mjs)
//   3. join_requests                  (src/services/database-service.ts)
//   4. mainnet_signups                (src/services/mainnet-signup-database.ts)
//   5. whatsapp_phone_index           (src/lib/whatsapp-link-index.ts)
//   5b. walrus_renewal_audit          (src/lib/whatsapp-link-index.ts)
//   5c. whatsapp_pii_keys             (src/lib/whatsapp-pii-keys.ts)
//   6. compliance_attestation_queue   (src/lib/attestation-queue.ts)
//   7. whatsapp_notifications         (src/lib/whatsapp-notifier.ts)
//   8. cycle_finalized_cursor         (src/lib/cycle-finalized-cron.ts)
//   9. zklogin_sessions               (src/lib/zklogin-session-registry.ts)
//  10. rate_limits                    (src/lib/rate-limit.ts)
//  11. webhook_events                 (src/lib/webhook-dedupe.ts)
//  12. subscriptions                  (src/services/stripe-service.ts)
//  13. zklogin_address_bindings       (src/lib/zklogin-address-bindings.ts)
//  14. record_share_tokens            (src/lib/circle-record-share.ts)
//  15. circle_testimonials            (src/lib/testimonials.ts)
//  16. member_badges                  (src/lib/member-badges.ts)
//  17. member_rewards                 (src/lib/member-rewards.ts)
//
// Phase 12 publish-readiness: replaces the old transactional migration
// that only knew about `join_requests` + `mainnet_signups`. Keeps every
// table in one place so a fresh deploy doesn't depend on each service
// to lazy-init its own schema before the first request races them.
//
// Tables 9-11 were added for the Vercel serverless migration (June 2026):
// per-process state (zkLogin sessions, rate-limit windows, webhook dedupe
// caches) moved into Postgres so any lambda instance sees the same state.
//
// Usage:
//   DATABASE_URL=postgres://... node scripts/migrate-postgres.mjs
//   or: npm run migrate:postgres

import process from 'node:process';
import pg from 'pg';

const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  console.error('[migrate] DATABASE_URL is not set; aborting.');
  process.exit(1);
}

// SSL: sslmode from the URL (Neon carries sslmode=require) or PGSSLMODE
// wins; production defaults to verified TLS. Mirrors src/lib/pg-pool.ts.
function resolveSsl(connectionString) {
  let sslmode = null;
  try {
    sslmode = new URL(connectionString).searchParams.get('sslmode');
  } catch {
    // Not URL-parseable; fall through to env/heuristics.
  }
  sslmode = sslmode ?? process.env.PGSSLMODE ?? null;
  if (sslmode) {
    if (sslmode === 'disable') return undefined;
    if (sslmode === 'no-verify') return { rejectUnauthorized: false };
    return { rejectUnauthorized: true };
  }
  if (process.env.NODE_ENV === 'production') return { rejectUnauthorized: true };
  if (connectionString.includes('amazonaws.com')) return { rejectUnauthorized: false };
  return undefined;
}

const pool = new pg.Pool({
  connectionString: DATABASE_URL,
  ssl: resolveSsl(DATABASE_URL),
});

// Each entry runs as its own statement so a single failure (e.g. a
// table that already exists with different columns) doesn't block the
// rest. Names are used for the per-table log line.
const STATEMENTS = [
  {
    // salts + recovery_codes are LEGACY. They belonged to the self-hosted
    // salt service, retired when salts moved to Enoki (2025-05-24, 11b5e7b)
    // and since deleted; nothing writes them now. They stay because
    // scripts/process-deletion-request.mjs still erases any legacy rows.
    name: 'salts',
    sql: `CREATE TABLE IF NOT EXISTS salts (
            id SERIAL PRIMARY KEY,
            sub TEXT NOT NULL,
            aud TEXT NOT NULL,
            salt_encrypted BYTEA NOT NULL,
            iv BYTEA NOT NULL,
            tag BYTEA NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE (sub, aud)
          );`,
  },
  {
    name: 'recovery_codes',
    sql: `CREATE TABLE IF NOT EXISTS recovery_codes (
            id SERIAL PRIMARY KEY,
            salt_id INTEGER NOT NULL,
            code_hash TEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            used_at TIMESTAMP,
            CONSTRAINT fk_salt
              FOREIGN KEY (salt_id) REFERENCES salts(id)
          );`,
  },
  {
    name: 'join_requests',
    sql: `CREATE TABLE IF NOT EXISTS join_requests (
            id SERIAL PRIMARY KEY,
            circle_id TEXT NOT NULL,
            circle_name TEXT NOT NULL,
            user_address TEXT NOT NULL,
            user_name TEXT NOT NULL,
            status TEXT NOT NULL CHECK(status IN ('pending', 'approved', 'rejected')) DEFAULT 'pending',
            created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
            UNIQUE (circle_id, user_address)
          );
          CREATE INDEX IF NOT EXISTS idx_join_requests_circle_id ON join_requests(circle_id);
          CREATE INDEX IF NOT EXISTS idx_join_requests_user_address ON join_requests(user_address);
          CREATE INDEX IF NOT EXISTS idx_join_requests_status ON join_requests(status);`,
  },
  {
    name: 'mainnet_signups',
    sql: `CREATE TABLE IF NOT EXISTS mainnet_signups (
            id SERIAL PRIMARY KEY,
            email TEXT NOT NULL UNIQUE,
            name TEXT,
            user_address TEXT,
            notification_preferences JSONB DEFAULT '{"email": true, "sms": false}',
            signup_source TEXT DEFAULT 'homepage',
            created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
          );
          CREATE INDEX IF NOT EXISTS idx_mainnet_signups_email ON mainnet_signups(email);
          CREATE INDEX IF NOT EXISTS idx_mainnet_signups_created_at ON mainnet_signups(created_at);
          CREATE INDEX IF NOT EXISTS idx_mainnet_signups_user_address ON mainnet_signups(user_address);`,
  },
  {
    // walrus_end_epoch: storage lease end epoch so /api/cron/walrus-renewal
    // knows when to re-store a PII blob before it expires (the on-chain
    // anchor referencing it never expires). The ALTER backfills tables
    // created before the column existed; NULL means "expiry unknown" and the
    // renewal cron renews once to learn the real value from the re-store.
    name: 'whatsapp_phone_index',
    sql: `CREATE TABLE IF NOT EXISTS whatsapp_phone_index (
            id SERIAL PRIMARY KEY,
            phone_hmac TEXT NOT NULL,
            circle_id TEXT NOT NULL,
            walrus_blob_id TEXT NOT NULL,
            link_type SMALLINT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            walrus_end_epoch BIGINT,
            UNIQUE (phone_hmac, circle_id)
          );
          ALTER TABLE whatsapp_phone_index
            ADD COLUMN IF NOT EXISTS walrus_end_epoch BIGINT;
          CREATE INDEX IF NOT EXISTS whatsapp_phone_index_hmac_idx
            ON whatsapp_phone_index (phone_hmac);`,
  },
  {
    // Append-only audit trail for the Walrus PII blob renewal cron
    // (src/lib/whatsapp-link-index.ts applyWalrusRenewal). One row per
    // blob actually re-stored: old/new blob id + old/new storage end epoch.
    // The row is written in the same transaction as the index UPDATE, so
    // the log never claims a renewal that did not land.
    name: 'walrus_renewal_audit',
    sql: `CREATE TABLE IF NOT EXISTS walrus_renewal_audit (
            id BIGSERIAL PRIMARY KEY,
            index_row_id INTEGER NOT NULL,
            circle_id TEXT NOT NULL,
            old_blob_id TEXT NOT NULL,
            new_blob_id TEXT NOT NULL,
            old_end_epoch BIGINT,
            new_end_epoch BIGINT,
            renewed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE INDEX IF NOT EXISTS walrus_renewal_audit_circle_idx
            ON walrus_renewal_audit (circle_id, renewed_at DESC);`,
  },
  {
    // Per-link data keys for WhatsApp PII envelopes (src/lib/whatsapp-pii-keys.ts).
    // One row per link, keyed by the key id its envelope carries: the link's
    // AES-256 data key, wrapped under WALRUS_PII_MASTER_KEY (kek_id names
    // which key wrapped it). A row is the only copy of its key, so deleting it
    // makes every copy of that link's envelope unreadable. Unlink deletes the
    // circle's rows (unlinked_at marks them until the unlink confirmation is
    // sent) and erasure deletes a number's rows by phone_hmac, the same HMAC
    // as whatsapp_phone_index. link_nonce is the nonce the on-chain anchor
    // carries; the CircleUnlinked event names the link by it.
    name: 'whatsapp_pii_keys',
    sql: `CREATE TABLE IF NOT EXISTS whatsapp_pii_keys (
            kid TEXT PRIMARY KEY,
            wrapped_dek TEXT NOT NULL,
            kek_id TEXT NOT NULL,
            phone_hmac TEXT NOT NULL,
            circle_id TEXT NOT NULL,
            link_nonce TEXT NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            unlinked_at TIMESTAMPTZ
          );
          CREATE INDEX IF NOT EXISTS whatsapp_pii_keys_phone_hmac_idx
            ON whatsapp_pii_keys (phone_hmac);
          CREATE INDEX IF NOT EXISTS whatsapp_pii_keys_circle_idx
            ON whatsapp_pii_keys (circle_id);
          CREATE INDEX IF NOT EXISTS whatsapp_pii_keys_unlinked_idx
            ON whatsapp_pii_keys (unlinked_at) WHERE unlinked_at IS NOT NULL;`,
  },
  {
    name: 'compliance_attestation_queue',
    sql: `CREATE TABLE IF NOT EXISTS compliance_attestation_queue (
            id TEXT PRIMARY KEY,
            network TEXT NOT NULL,
            subject TEXT NOT NULL,
            provider_case_id TEXT NOT NULL,
            provider_case_preview TEXT NOT NULL,
            provider_case_hmac TEXT NOT NULL,
            policy JSONB NOT NULL,
            ttl_ms BIGINT NOT NULL,
            queued_at BIGINT NOT NULL,
            status TEXT NOT NULL,
            issued_tx_digest TEXT
          );
          CREATE INDEX IF NOT EXISTS compliance_attestation_queue_status_idx
            ON compliance_attestation_queue (status, queued_at);
          CREATE UNIQUE INDEX IF NOT EXISTS compliance_attestation_queue_dedupe_idx
            ON compliance_attestation_queue (network, subject, provider_case_hmac)
            WHERE status = 'pending';`,
  },
  {
    name: 'whatsapp_notifications',
    sql: `CREATE TABLE IF NOT EXISTS whatsapp_notifications (
            id BIGSERIAL PRIMARY KEY,
            kind TEXT NOT NULL,
            target_address TEXT NOT NULL,
            dedupe_key TEXT NOT NULL,
            sent_at TIMESTAMPTZ DEFAULT NOW(),
            success BOOLEAN NOT NULL,
            error TEXT,
            UNIQUE (kind, target_address, dedupe_key)
          );
          CREATE INDEX IF NOT EXISTS whatsapp_notifications_recent_idx
            ON whatsapp_notifications (target_address, sent_at DESC);`,
  },
  {
    // locked_until/locked_by: per-(package, network) run lease + fencing
    // token for the Vercel cron (src/lib/cycle-finalized-cron.ts) so
    // overlapping invocations skip instead of double-sending. The ALTERs
    // upgrade tables created before the lease columns existed.
    name: 'cycle_finalized_cursor',
    sql: `CREATE TABLE IF NOT EXISTS cycle_finalized_cursor (
            key TEXT PRIMARY KEY,
            cursor JSONB,
            updated_at TIMESTAMPTZ DEFAULT NOW(),
            locked_until TIMESTAMPTZ,
            locked_by TEXT
          );
          ALTER TABLE cycle_finalized_cursor
            ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ;
          ALTER TABLE cycle_finalized_cursor
            ADD COLUMN IF NOT EXISTS locked_by TEXT;`,
  },
  {
    name: 'zklogin_sessions',
    sql: `CREATE TABLE IF NOT EXISTS zklogin_sessions (
            id TEXT PRIMARY KEY,
            session_ciphertext TEXT NOT NULL,
            sub TEXT,
            aud TEXT,
            user_address TEXT,
            max_epoch BIGINT,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            expires_at TIMESTAMPTZ NOT NULL
          );
          CREATE INDEX IF NOT EXISTS zklogin_sessions_user_idx
            ON zklogin_sessions (user_address);
          CREATE INDEX IF NOT EXISTS zklogin_sessions_expires_idx
            ON zklogin_sessions (expires_at);`,
  },
  {
    name: 'rate_limits',
    sql: `CREATE TABLE IF NOT EXISTS rate_limits (
            bucket TEXT NOT NULL,
            window_start TIMESTAMPTZ NOT NULL,
            count INTEGER NOT NULL,
            PRIMARY KEY (bucket, window_start)
          );`,
  },
  {
    // October 2026 privacy fix: until then the API routes interpolated the
    // raw client IP (often with an email or wallet address) into the bucket,
    // and a bucket is only replaced when it is hit again, so those pairs
    // stayed in this table indefinitely. src/lib/rate-limit-key.ts now
    // writes `<scope>:<hmac-sha256 hex>` only. Delete every row that does
    // not end in 64 hex characters (the old shape), and anything older than
    // the limiter's 24-hour retention; index window_start for the hourly
    // sweep in src/lib/rate-limit.ts. Idempotent: hashed rows never match
    // the first DELETE, and a re-run finds nothing left to remove.
    name: 'rate_limits_purge_raw_keys',
    sql: `DELETE FROM rate_limits WHERE bucket !~ ':[0-9a-f]{64}$';
          DELETE FROM rate_limits WHERE window_start < NOW() - INTERVAL '24 hours';
          CREATE INDEX IF NOT EXISTS rate_limits_window_start_idx
            ON rate_limits (window_start);`,
  },
  {
    name: 'webhook_events',
    sql: `CREATE TABLE IF NOT EXISTS webhook_events (
            id BIGSERIAL PRIMARY KEY,
            provider TEXT NOT NULL,
            event_id TEXT NOT NULL,
            received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            UNIQUE (provider, event_id)
          );
          CREATE INDEX IF NOT EXISTS webhook_events_received_idx
            ON webhook_events (received_at);`,
  },
  {
    // Stripe subscription billing (June 2026). One row per zkLogin identity
    // (sub, aud) — the same root key as the `salts` table — with the derived
    // Sui address alongside for feature gates that key off addresses.
    // Stripe webhook idempotency reuses the shared `webhook_events` table
    // above (provider = 'stripe' via src/lib/webhook-dedupe.ts); no separate
    // stripe_webhook_events table.
    name: 'subscriptions',
    sql: `CREATE TABLE IF NOT EXISTS subscriptions (
            id SERIAL PRIMARY KEY,
            sub TEXT NOT NULL,
            aud TEXT NOT NULL,
            user_address TEXT NOT NULL,
            stripe_customer_id TEXT NOT NULL UNIQUE,
            stripe_subscription_id TEXT UNIQUE,
            price_id TEXT,
            plan TEXT NOT NULL DEFAULT 'free',
            status TEXT NOT NULL,
            current_period_end TIMESTAMPTZ,
            cancel_at_period_end BOOLEAN DEFAULT FALSE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            UNIQUE (sub, aud)
          );
          CREATE INDEX IF NOT EXISTS subscriptions_user_address_idx
            ON subscriptions (user_address);
          CREATE INDEX IF NOT EXISTS subscriptions_status_idx
            ON subscriptions (status);`,
  },
  {
    // Data-deletion requests (June 2026 legal surface). Written by
    // src/pages/api/legal/data-deletion-request.ts; processed manually by
    // ops per the Privacy Policy Section 9. ip_hash is HMAC-SHA256 of the
    // client IP keyed with LEGAL_ACCEPT_IP_SALT — never the raw IP. The
    // partial unique index keeps duplicate POSTs to one pending row per
    // email while preserving history of completed/rejected requests.
    name: 'deletion_requests',
    sql: `CREATE TABLE IF NOT EXISTS deletion_requests (
            id BIGSERIAL PRIMARY KEY,
            email TEXT NOT NULL,
            user_address TEXT,
            details TEXT,
            locale TEXT NOT NULL DEFAULT 'en' CHECK (locale IN ('en','fr')),
            status TEXT NOT NULL DEFAULT 'pending'
              CHECK (status IN ('pending','processing','completed','rejected')),
            ip_hash TEXT,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE UNIQUE INDEX IF NOT EXISTS deletion_requests_pending_email_idx
            ON deletion_requests (email) WHERE status = 'pending';
          CREATE INDEX IF NOT EXISTS deletion_requests_status_idx
            ON deletion_requests (status, created_at);`,
  },
  {
    // Legal acceptance gate (June 2026 legal surface; spec:
    // docs/legal-drafts/ACCEPTANCE-GATE-SPEC.md "Storage"). Append-only
    // consent records written by src/pages/api/legal/accept.ts via
    // src/lib/legal-acceptance-server.ts. Keyed on (sub, aud) — the same
    // durable identity as the `salts` table; user_address is audit-only.
    // Versions are server-resolved from CURRENT_LEGAL_VERSIONS; a version
    // bump inserts a new row (never UPDATE/DELETE — rows are retained as
    // consent/defense-of-claims records even on PII-deletion requests).
    // ip_hash is HMAC-SHA256(ip, LEGAL_ACCEPT_IP_SALT), never the raw IP.
    name: 'legal_acceptances',
    sql: `CREATE TABLE IF NOT EXISTS legal_acceptances (
            id            BIGSERIAL PRIMARY KEY,
            sub           TEXT NOT NULL,
            aud           TEXT NOT NULL,
            user_address  TEXT NOT NULL,
            doc           TEXT NOT NULL CHECK (doc IN ('terms','privacy','risk')),
            version       TEXT NOT NULL,
            locale        TEXT NOT NULL DEFAULT 'en' CHECK (locale IN ('en','fr')),
            accepted_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            ip_hash       TEXT
          );
          CREATE UNIQUE INDEX IF NOT EXISTS legal_acceptances_unique
            ON legal_acceptances (sub, aud, doc, version);
          CREATE INDEX IF NOT EXISTS legal_acceptances_address_idx
            ON legal_acceptances (user_address);`,
  },
  {
    // Enoki gas-sponsorship metering (src/lib/gas-sponsorship.ts). One row per
    // successfully sponsored transaction, used to enforce the per-user daily
    // and global monthly fair-use caps that bound sponsored gas spend. Keyed on
    // tx_digest so a retried record insert is idempotent. Sponsorship is a
    // Premium-admin benefit; free-tier circles self-pay gas and never appear
    // here. Purely a cost guard — the Enoki portal budget is the hard backstop.
    name: 'gas_sponsorship_usage',
    sql: `CREATE TABLE IF NOT EXISTS gas_sponsorship_usage (
            id            BIGSERIAL PRIMARY KEY,
            zklogin_sub   TEXT NOT NULL,
            user_address  TEXT NOT NULL,
            circle_id     TEXT,
            action        TEXT NOT NULL,
            tx_digest     TEXT NOT NULL UNIQUE,
            sponsored_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE INDEX IF NOT EXISTS gas_sponsorship_usage_user_recent_idx
            ON gas_sponsorship_usage (zklogin_sub, sponsored_at DESC);
          CREATE INDEX IF NOT EXISTS gas_sponsorship_usage_month_idx
            ON gas_sponsorship_usage (sponsored_at);`,
  },
  {
    // Sponsorship moved to a two-call protocol (/api/sponsor/prepare then
    // /api/sponsor/execute) so the user's signature is produced in their
    // browser rather than on our server. That split opens a gap the
    // single-call version did not have: a caller can request sponsorship
    // repeatedly and never execute, burning Enoki quota while
    // gas_sponsorship_usage — which only records successes — stays at zero.
    //
    // Each prepare writes a short-lived row here, counted against the caps
    // alongside completed usage, and deleted on execute. Rows are keyed by
    // the Enoki digest, which is the only handle the sponsor gives us and
    // the value execute must attribute usage by.
    name: 'gas_sponsorship_pending',
    sql: `CREATE TABLE IF NOT EXISTS gas_sponsorship_pending (
            digest        TEXT PRIMARY KEY,
            zklogin_sub   TEXT NOT NULL,
            user_address  TEXT NOT NULL,
            circle_id     TEXT,
            action        TEXT NOT NULL,
            created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            expires_at    TIMESTAMPTZ NOT NULL
          );
          CREATE INDEX IF NOT EXISTS gas_sponsorship_pending_sub_idx
            ON gas_sponsorship_pending (zklogin_sub, expires_at);
          CREATE INDEX IF NOT EXISTS gas_sponsorship_pending_expiry_idx
            ON gas_sponsorship_pending (expires_at);`,
  },
  {
    // GDPR deletion pipeline: the executor (scripts/
    // process-deletion-request.mjs) records the HMAC of the requester's
    // WhatsApp number on the request row, the record of which number the
    // request erased. (It also used to keep that number's index rows out of
    // Walrus renewal. Per-link data keys made that unnecessary: see
    // listActiveLinksForRenewal in src/lib/whatsapp-link-index.ts.)
    name: 'deletion_requests_phone_hmac',
    sql: `ALTER TABLE deletion_requests
            ADD COLUMN IF NOT EXISTS phone_hmac TEXT;
          CREATE INDEX IF NOT EXISTS deletion_requests_phone_hmac_idx
            ON deletion_requests (phone_hmac)
            WHERE phone_hmac IS NOT NULL;`,
  },
  {
    // Identity binding for the destructive deletes. The public
    // deletion endpoint captures the server-verified zkLogin identity
    // (from the HttpOnly session cookie) when the requester is signed in.
    // scripts/process-deletion-request.mjs deletes legacy salts/recovery_codes
    // ONLY against these columns (or an operator override), never against
    // the client-supplied, unauthenticated user_address — which is a public
    // on-chain value and thus can't prove wallet ownership. Anonymous
    // (locked-out) requests keep identity_verified = FALSE and require an
    // explicit operator override before any identity-keyed delete.
    name: 'deletion_requests_identity_binding',
    sql: `ALTER TABLE deletion_requests
            ADD COLUMN IF NOT EXISTS verified_sub TEXT;
          ALTER TABLE deletion_requests
            ADD COLUMN IF NOT EXISTS verified_aud TEXT;
          ALTER TABLE deletion_requests
            ADD COLUMN IF NOT EXISTS identity_verified BOOLEAN NOT NULL DEFAULT FALSE;`,
  },
  {
    // OFAC sanctions program (docs/sanctions-program.md): cached SDN
    // digital-currency address set, refreshed weekly by
    // /api/cron/sanctions-refresh. address is normalized lowercase;
    // address_original keeps OFAC's verbatim casing for evidence fidelity.
    name: 'sanctioned_addresses',
    sql: `CREATE TABLE IF NOT EXISTS sanctioned_addresses (
            address          TEXT PRIMARY KEY,
            address_original TEXT NOT NULL,
            ticker           TEXT NOT NULL,
            list_version     TEXT NOT NULL,
            first_seen       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            last_seen        TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE INDEX IF NOT EXISTS sanctioned_addresses_version_idx
            ON sanctioned_addresses (list_version);`,
  },
  {
    name: 'sanctions_list_meta',
    sql: `CREATE TABLE IF NOT EXISTS sanctions_list_meta (
            id            INTEGER PRIMARY KEY CHECK (id = 1),
            list_version  TEXT NOT NULL,
            source_url    TEXT NOT NULL,
            address_count INTEGER NOT NULL,
            refreshed_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );`,
  },
  {
    // Screening audit trail — the evidence the program runs. Contexts:
    // circle_create / circle_join / whatsapp_link / client_preflight /
    // retro_sweep; results: pass / blocked / error_fail_open.
    name: 'sanctions_screen_log',
    sql: `CREATE TABLE IF NOT EXISTS sanctions_screen_log (
            id           BIGSERIAL PRIMARY KEY,
            address      TEXT NOT NULL,
            context      TEXT NOT NULL,
            result       TEXT NOT NULL,
            list_version TEXT,
            created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE INDEX IF NOT EXISTS sanctions_screen_log_created_idx
            ON sanctions_screen_log (created_at);
          CREATE INDEX IF NOT EXISTS sanctions_screen_log_address_idx
            ON sanctions_screen_log (address);`,
  },
  {
    // Daily screening counts with no address (src/lib/sanctions.ts
    // purgeExpiredScreenRows). No-match rows past their 90-day retention are
    // folded in here, so the evidence that screening ran outlives them.
    name: 'sanctions_screen_daily_counts',
    sql: `CREATE TABLE IF NOT EXISTS sanctions_screen_daily_counts (
            day     DATE NOT NULL,
            context TEXT NOT NULL,
            result  TEXT NOT NULL,
            n       BIGINT NOT NULL,
            PRIMARY KEY (day, context, result)
          );`,
  },
  {
    // zkLogin identity -> address history (src/lib/zklogin-address-bindings.ts).
    //
    // A zkLogin address derives from (iss, aud, sub, salt), so the same
    // human resolves to a DIFFERENT address when the OAuth client id (aud)
    // changes, when they sign in with another provider (new iss and sub), or
    // when the Enoki application is deleted/recreated (Enoki derives salts
    // per user per application, so that resets them all). Their funds stay
    // at the old address with no error and no migration path. Rotating the
    // Enoki API key is NOT a trigger: every key of an application resolves
    // the same salt (CLAUDE.md, "Address-affecting configuration").
    // Nothing detected the re-addressing, because every login wipes the
    // prior session rows (cleanupUserSessions) and zklogin_sessions has a
    // 24h TTL, so the previous address was gone before the next one existed.
    // This table is the durable memory that makes detection possible.
    //
    // APPEND-ONLY, like legal_acceptances: a new address inserts a new row
    // rather than updating the old one, so after a drift event BOTH rows
    // survive and support can still see where the funds were left.
    //
    // Lookups match on (sub, iss) — NOT (sub, aud). A client-id change is
    // itself one of the drift causes, so keying on aud would make that case
    // look like a brand-new user and miss it. A provider switch changes iss
    // and sub together, so it lands here as a separate identity, not as
    // drift. `provider` is the fallback match for rows written before iss
    // capture.
    name: 'zklogin_address_bindings',
    sql: `CREATE TABLE IF NOT EXISTS zklogin_address_bindings (
            id            BIGSERIAL PRIMARY KEY,
            iss           TEXT,
            sub           TEXT NOT NULL,
            aud           TEXT NOT NULL,
            provider      TEXT,
            user_address  TEXT NOT NULL,
            first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            last_seen_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            login_count   BIGINT NOT NULL DEFAULT 1
          );
          CREATE UNIQUE INDEX IF NOT EXISTS zklogin_address_bindings_unique
            ON zklogin_address_bindings (sub, aud, user_address);
          CREATE INDEX IF NOT EXISTS zklogin_address_bindings_identity
            ON zklogin_address_bindings (sub, iss);
          CREATE INDEX IF NOT EXISTS zklogin_address_bindings_provider_identity
            ON zklogin_address_bindings (sub, provider);`,
  },
  {
    // Backfill for the table above.
    //
    // Without this the guard protects nobody at first: a fresh table makes
    // every existing user's next login look like a first-ever login, so a
    // drift that has ALREADY happened would still pass undetected once.
    //
    // legal_acceptances is the best source — every user must accept before
    // joining a circle, and it is append-only, so it holds historical
    // (sub, aud, user_address) triples including ones that predate a drift.
    // subscriptions and gas_sponsorship_usage cover paying and sponsored
    // users respectively. Backfilled rows carry iss = NULL and rely on the
    // provider fallback until each user's next login fills iss in; they use
    // the earliest known timestamp so ordering stays truthful.
    //
    // ON CONFLICT DO NOTHING keeps re-runs a no-op. Guarded with to_regclass
    // so a fresh database (where the source tables may not exist yet in this
    // same run) does not fail the statement.
    name: 'zklogin_address_bindings_backfill',
    sql: `DO $$
          BEGIN
            IF to_regclass('public.legal_acceptances') IS NOT NULL THEN
              INSERT INTO zklogin_address_bindings
                     (iss, sub, aud, provider, user_address, first_seen_at, last_seen_at)
              SELECT NULL, sub, aud, NULL, LOWER(user_address),
                     MIN(accepted_at), MAX(accepted_at)
                FROM legal_acceptances
               WHERE sub IS NOT NULL AND aud IS NOT NULL AND user_address IS NOT NULL
               GROUP BY sub, aud, LOWER(user_address)
              ON CONFLICT (sub, aud, user_address) DO NOTHING;
            END IF;

            IF to_regclass('public.subscriptions') IS NOT NULL THEN
              INSERT INTO zklogin_address_bindings
                     (iss, sub, aud, provider, user_address, first_seen_at, last_seen_at)
              SELECT NULL, sub, aud, NULL, LOWER(user_address),
                     COALESCE(created_at, NOW()), COALESCE(updated_at, NOW())
                FROM subscriptions
               WHERE sub IS NOT NULL AND aud IS NOT NULL AND user_address IS NOT NULL
              ON CONFLICT (sub, aud, user_address) DO NOTHING;
            END IF;
          END $$;`,
  },
  {
    // Circle Record share links (src/lib/circle-record-share.ts).
    //
    // A member's participation record is theirs to distribute — we never
    // furnish it to anyone (see the FCRA note in src/lib/circle-record.ts).
    // This table holds only the opaque token, the address it resolves to,
    // and an expiry.
    //
    // EXPIRY IS NOT OPTIONAL. A share link is a permanent disclosure if it
    // never lapses, so every token carries expires_at and the UI cannot
    // create one without it. revoked_at lets a member withdraw a link they
    // already sent.
    //
    // The token is a random opaque id and must never encode the address,
    // sub, or any personal identifier — it is handed to third parties.
    name: 'record_share_tokens',
    sql: `CREATE TABLE IF NOT EXISTS record_share_tokens (
            token        TEXT PRIMARY KEY,
            user_address TEXT NOT NULL,
            created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            expires_at   TIMESTAMPTZ NOT NULL,
            revoked_at   TIMESTAMPTZ
          );
          CREATE INDEX IF NOT EXISTS record_share_tokens_address_idx
            ON record_share_tokens (user_address);
          CREATE INDEX IF NOT EXISTS record_share_tokens_expires_idx
            ON record_share_tokens (expires_at);`,
  },
  {
    // Member stories (src/lib/testimonials.ts). Spec: marketing/handoff/
    // inbox/003-founder-moments-spec/SPEC.md.
    //
    // A quote a member chose to share at their payout moment. NOTHING here is
    // used in marketing unless consent_marketing is true AND status is
    // 'approved' (a human decision in /admin/testimonials). A member can
    // withdraw at any time: status 'withdrawn' excludes the row from every
    // queue and export. No photo column in v1 — photos are PII we have no
    // consented storage path for yet.
    name: 'circle_testimonials',
    sql: `CREATE TABLE IF NOT EXISTS circle_testimonials (
            id                BIGSERIAL PRIMARY KEY,
            user_address      TEXT NOT NULL,
            circle_id         TEXT NOT NULL,
            quote             TEXT NOT NULL,
            consent_marketing BOOLEAN NOT NULL DEFAULT FALSE,
            consent_at        TIMESTAMPTZ,
            status            TEXT NOT NULL DEFAULT 'pending',
            created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            reviewed_at       TIMESTAMPTZ
          );
          CREATE INDEX IF NOT EXISTS circle_testimonials_status_idx
            ON circle_testimonials (status, created_at DESC);
          CREATE INDEX IF NOT EXISTS circle_testimonials_address_idx
            ON circle_testimonials (user_address);`,
  },
  {
    // Member badges (src/lib/member-badges.ts). A badge is a FACT about a
    // member's own history ("started a circle that completed its first
    // round"), shown only on that member's own Circle Record view. It is
    // never a score, tier or rating, never shown next to names, and never
    // included in the shared-record payload (see src/lib/circle-record.ts).
    name: 'member_badges',
    sql: `CREATE TABLE IF NOT EXISTS member_badges (
            id           BIGSERIAL PRIMARY KEY,
            user_address TEXT NOT NULL,
            badge_type   TEXT NOT NULL,
            circle_id    TEXT NOT NULL,
            awarded_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            source_tx    TEXT,
            UNIQUE (user_address, badge_type, circle_id)
          );
          CREATE INDEX IF NOT EXISTS member_badges_address_idx
            ON member_badges (user_address);`,
  },
  {
    // Platform-granted Premium windows (src/lib/member-rewards.ts). The
    // Founding Circle badge grants one month. Never money, never a fee
    // waiver (there are no fees on fund flows), never touches a pot.
    name: 'member_rewards',
    sql: `CREATE TABLE IF NOT EXISTS member_rewards (
            id           BIGSERIAL PRIMARY KEY,
            user_address TEXT NOT NULL,
            reward_type  TEXT NOT NULL,
            months       INTEGER NOT NULL DEFAULT 1,
            source       TEXT NOT NULL,
            starts_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            ends_at      TIMESTAMPTZ NOT NULL,
            granted_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            UNIQUE (user_address, source)
          );
          CREATE INDEX IF NOT EXISTS member_rewards_active_idx
            ON member_rewards (user_address, ends_at);`,
  },
];

async function main() {
  const masked = DATABASE_URL.replace(/:[^@/]+@/, ':***@');
  console.log(`[migrate] target: ${masked}`);
  let failed = 0;
  for (const stmt of STATEMENTS) {
    try {
      await pool.query(stmt.sql);
      console.log(`[migrate] ✓ ${stmt.name}`);
    } catch (err) {
      failed += 1;
      console.error(
        `[migrate] ✗ ${stmt.name}: ${err instanceof Error ? err.message : err}`,
      );
    }
  }
  await pool.end();
  if (failed > 0) {
    console.error(`[migrate] failed: ${failed}/${STATEMENTS.length}`);
    process.exit(1);
  }
  console.log(`[migrate] all ${STATEMENTS.length} migrations applied`);
}

main().catch((err) => {
  console.error('[migrate] fatal', err);
  process.exit(1);
});
