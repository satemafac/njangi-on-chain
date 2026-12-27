#!/usr/bin/env node

import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { fileURLToPath } from 'url';

import { classifyPackageId } from './lib/contract-guard.ts';
import { DEFAULT_USDC_COIN_TYPES, canonicalCoinType } from './lib/registry-setup.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');

const envFileArg = process.argv[2];
const envFilePath = envFileArg
  ? path.resolve(process.cwd(), envFileArg)
  : path.join(repoRoot, '.env.local');

if (!fs.existsSync(envFilePath)) {
  console.error(`[env] File not found: ${envFilePath}`);
  process.exit(1);
}

const parsed = dotenv.parse(fs.readFileSync(envFilePath, 'utf8'));
const currentNetwork = parsed.NEXT_PUBLIC_SUI_NETWORK === 'mainnet' ? 'mainnet' : 'testnet';
const warnings = [];
const errors = [];

function read(key) {
  return parsed[key]?.trim() ?? '';
}

function requireValue(key, value) {
  if (!value) {
    errors.push(`Missing required variable: ${key}`);
  }
}

function canonicalOrLegacy(canonicalKey, canonicalValue, legacyKeys) {
  const legacyEntries = legacyKeys
    .map((key) => ({ key, value: read(key) }))
    .filter((entry) => entry.value !== '');

  if (canonicalValue) {
    for (const legacy of legacyEntries) {
      if (legacy.value !== canonicalValue) {
        errors.push(`Conflicting values for ${canonicalKey} and legacy alias ${legacy.key}`);
      }
    }
    return canonicalValue;
  }

  if (legacyEntries[0]) {
    warnings.push(`${legacyEntries[0].key} is deprecated. Rename it to ${canonicalKey}.`);
    return legacyEntries[0].value;
  }

  return '';
}

const testnetRpcUrl =
  canonicalOrLegacy('NEXT_PUBLIC_TESTNET_RPC_URL', read('NEXT_PUBLIC_TESTNET_RPC_URL'), ['NEXT_PUBLIC_SUI_RPC_URL']) ||
  'https://fullnode.testnet.sui.io:443';
const mainnetRpcUrl =
  canonicalOrLegacy('NEXT_PUBLIC_MAINNET_RPC_URL', read('NEXT_PUBLIC_MAINNET_RPC_URL'), currentNetwork === 'mainnet' ? ['NEXT_PUBLIC_SUI_RPC_URL'] : []) ||
  'https://fullnode.mainnet.sui.io:443';

const currentPackageId =
  currentNetwork === 'mainnet'
    ? canonicalOrLegacy('NEXT_PUBLIC_MAINNET_PACKAGE_ID', read('NEXT_PUBLIC_MAINNET_PACKAGE_ID'), ['NEXT_PUBLIC_PACKAGE_ID'])
    : canonicalOrLegacy('NEXT_PUBLIC_TESTNET_PACKAGE_ID', read('NEXT_PUBLIC_TESTNET_PACKAGE_ID'), ['NEXT_PUBLIC_PACKAGE_ID']);

const currentWhatsAppPackageId =
  currentNetwork === 'mainnet'
    ? canonicalOrLegacy('NEXT_PUBLIC_MAINNET_WHATSAPP_PACKAGE_ID', read('NEXT_PUBLIC_MAINNET_WHATSAPP_PACKAGE_ID'), ['NEXT_PUBLIC_WHATSAPP_PACKAGE_ID'])
    : canonicalOrLegacy('NEXT_PUBLIC_TESTNET_WHATSAPP_PACKAGE_ID', read('NEXT_PUBLIC_TESTNET_WHATSAPP_PACKAGE_ID'), ['NEXT_PUBLIC_WHATSAPP_PACKAGE_ID']);

const currentWhatsAppRegistryId =
  currentNetwork === 'mainnet'
    ? canonicalOrLegacy('NEXT_PUBLIC_MAINNET_WHATSAPP_REGISTRY_ID', read('NEXT_PUBLIC_MAINNET_WHATSAPP_REGISTRY_ID'), [
        'NEXT_PUBLIC_WHATSAPP_REGISTRY_ID',
        'SUI_WHATSAPP_LINKS_REGISTRY_ID',
      ])
    : canonicalOrLegacy('NEXT_PUBLIC_TESTNET_WHATSAPP_REGISTRY_ID', read('NEXT_PUBLIC_TESTNET_WHATSAPP_REGISTRY_ID'), [
        'NEXT_PUBLIC_WHATSAPP_REGISTRY_ID',
        'SUI_WHATSAPP_LINKS_REGISTRY_ID',
      ]);

// SECURITY: the app reads the Enoki private key only from the server-only
// ENOKI_API_KEY_* (src/config/public-env.ts). The NEXT_PUBLIC_ENOKI* aliases
// were removed: Next.js inlines every NEXT_PUBLIC_* variable the code reads
// into the client bundle, which is how the key leaked before its 2026-07-04
// rotation. Setting one is an error, not a deprecation. The app ignores it, so it configures
// nothing, and a build of an older commit that still reads it would ship the
// value to every browser.
const removedEnokiAliases = {
  NEXT_PUBLIC_ENOKI_TESTNET: 'ENOKI_API_KEY_TESTNET',
  NEXT_PUBLIC_ENOKI_MAINNET: 'ENOKI_API_KEY_MAINNET',
  NEXT_PUBLIC_ENOKI: currentNetwork === 'mainnet' ? 'ENOKI_API_KEY_MAINNET' : 'ENOKI_API_KEY_TESTNET',
};
for (const [key, serverKey] of Object.entries(removedEnokiAliases)) {
  const value = read(key);
  if (value) {
    errors.push(
      `${key} is no longer read and must not be set: a NEXT_PUBLIC_* value can be inlined into the browser bundle. ` +
        `Put the key in the server-only ${serverKey} and delete ${key}.` +
        (/^enoki_private_/.test(value)
          ? ' It holds an enoki_private_* key: rotate it in the Enoki portal (a new key in the same Enoki app keeps every address).'
          : ''),
    );
  }
}

requireValue('NEXT_PUBLIC_SUI_NETWORK', read('NEXT_PUBLIC_SUI_NETWORK'));
requireValue('NEXT_PUBLIC_BASE_URL', read('NEXT_PUBLIC_BASE_URL'));
requireValue('NEXT_PUBLIC_TESTNET_RPC_URL', testnetRpcUrl);
requireValue('NEXT_PUBLIC_MAINNET_RPC_URL', mainnetRpcUrl);
requireValue('NEXT_PUBLIC_TESTNET_PACKAGE_ID', read('NEXT_PUBLIC_TESTNET_PACKAGE_ID'));
requireValue('NEXT_PUBLIC_MAINNET_PACKAGE_ID', read('NEXT_PUBLIC_MAINNET_PACKAGE_ID'));
requireValue(`current ${currentNetwork} package ID`, currentPackageId);
requireValue(`current ${currentNetwork} WhatsApp package ID`, currentWhatsAppPackageId);
requireValue(`current ${currentNetwork} WhatsApp registry ID`, currentWhatsAppRegistryId);

// Phase 12: post-publish ids written by scripts/bootstrap-package.mjs.
// We only require them on the active network so testnet pilots don't
// have to populate mainnet placeholders before they exist.
const networkUpper = currentNetwork === 'mainnet' ? 'MAINNET' : 'TESTNET';
const attestorCapKey = `NEXT_PUBLIC_${networkUpper}_NJANGI_ATTESTOR_CAP_ID`;
const assetRegistryKey = `NEXT_PUBLIC_${networkUpper}_NJANGI_ASSET_REGISTRY_ID`;
// Required only while the compliance gate is on (see below): nothing else
// reads it.
const complianceConfigKey = `NEXT_PUBLIC_${networkUpper}_NJANGI_COMPLIANCE_CONFIG_ID`;
requireValue(attestorCapKey, read(attestorCapKey));
requireValue(assetRegistryKey, read(assetRegistryKey));
// Require the Enoki key only for the ACTIVE network, under the one name the
// app reads. Testnet pilots shouldn't have to populate a mainnet Enoki key
// before they need it.
requireValue(
  `current ${currentNetwork} Enoki API key (ENOKI_API_KEY_${networkUpper})`,
  read(`ENOKI_API_KEY_${networkUpper}`),
);

// The WhatsApp values the webhook and the notifier read. The webhook callback
// URL is set in Meta's App Dashboard, not here. WHATSAPP_BUSINESS_ACCOUNT_ID
// is optional: no code reads it, and only template management in WhatsApp
// Manager uses the account id.
for (const key of [
  'WHATSAPP_PHONE_NUMBER_ID',
  'WHATSAPP_ACCESS_TOKEN',
  'WHATSAPP_VERIFY_TOKEN',
  'WHATSAPP_APP_SECRET',
]) {
  requireValue(key, read(key));
}

// .env.example ships `0xyour_…` placeholders for these ids. They pass the
// presence checks above and fail only at the first Move call that uses
// them, so the active network's ids must be object ids: `0x` and 1 to 64 hex
// digits, the rule scripts/lib/registry-bootstrap.ts applies. The other
// network keeps its placeholders until it is published.
for (const [key, value] of [
  [`NEXT_PUBLIC_${networkUpper}_PACKAGE_ID`, currentPackageId],
  [`NEXT_PUBLIC_${networkUpper}_WHATSAPP_PACKAGE_ID`, currentWhatsAppPackageId],
  [`NEXT_PUBLIC_${networkUpper}_WHATSAPP_REGISTRY_ID`, currentWhatsAppRegistryId],
  [attestorCapKey, read(attestorCapKey)],
  [assetRegistryKey, read(assetRegistryKey)],
  [complianceConfigKey, read(complianceConfigKey)],
]) {
  if (value && !/^0x[0-9a-fA-F]{1,64}$/.test(value)) {
    errors.push(
      `${key} is "${value}", not an object id. Replace the .env.example placeholder: move/build_and_test.sh ` +
        'writes the package ids, scripts/bootstrap-package.mjs the registry, AttestorCap and ComplianceConfig ids.',
    );
  }
}

// The active network's package id must be on the approved list
// (src/config/approved-contracts.json). A Vercel build refuses an unlisted id
// (scripts/approved-contract-gate.cjs), so say it here first. A warning, not
// an error: right after a publish the new id is in .env.local before the
// upgrade pull request has listed it.
if (/^0x[0-9a-fA-F]{1,64}$/.test(currentPackageId)) {
  const approvedContracts = JSON.parse(
    fs.readFileSync(path.join(repoRoot, 'src/config/approved-contracts.json'), 'utf8'),
  );
  const packageKey = `NEXT_PUBLIC_${networkUpper}_PACKAGE_ID`;
  const standing = classifyPackageId(approvedContracts, currentNetwork, currentPackageId);
  if (standing.status === 'unapproved' || standing.status === 'no-approved-contract') {
    warnings.push(
      `${packageKey} is not on the approved contract list for ${currentNetwork} ` +
        '(src/config/approved-contracts.json). A Vercel build refuses an unlisted id: add the version to the list in the upgrade pull request. See docs/contract-monitor.md.',
    );
  } else if (standing.status === 'behind') {
    warnings.push(
      `${packageKey} is version ${standing.approved.version} of the approved contract; version ${standing.latest.version} is the newest approved one.`,
    );
  }
}

// The active network's coin types (src/config/coin-types.ts). USDC is
// optional, because the app falls back to the network's native Circle USDC,
// but a value that is set replaces that default everywhere, and one that is
// not a coin type makes every USDC payment refuse to build
// (src/lib/supported-coins.ts). .env.example once shipped a `0xyour_…`
// placeholder for testnet USDC, which passed every check here. Only the keys
// network-config.ts reads for the network are checked; pattern as
// COIN_TYPE_PATTERN in src/config/coin-types.ts.
const COIN_TYPE_PATTERN = /^0x[0-9a-fA-F]{1,64}::[A-Za-z_][A-Za-z0-9_]*::[A-Za-z_][A-Za-z0-9_]*$/;
const coinTypeKeys =
  currentNetwork === 'mainnet'
    ? ['NEXT_PUBLIC_MAINNET_USDC', 'NEXT_PUBLIC_MAINNET_USDT', 'NEXT_PUBLIC_MAINNET_SUI_USDE']
    : ['NEXT_PUBLIC_TESTNET_USDC', 'NEXT_PUBLIC_TESTNET_SUI_USDE'];
for (const key of coinTypeKeys) {
  const value = read(key);
  if (value && !COIN_TYPE_PATTERN.test(value)) {
    errors.push(
      `${key} is "${value}", not a coin type (0x<address>::<module>::<Name>). ` +
        (key.endsWith('_USDC')
          ? "Leave it empty to use the network's native USDC, or set the real coin type."
          : 'Leave it empty, or set the real coin type.'),
    );
  }
}

// Mainnet settles in Circle's own USDC and nothing else. The bridged coin
// (0x5d4b3025…::coin::COIN) has the right shape, so only an exact match
// catches it.
const mainnetUsdc = currentNetwork === 'mainnet' ? read('NEXT_PUBLIC_MAINNET_USDC') : '';
if (
  mainnetUsdc &&
  COIN_TYPE_PATTERN.test(mainnetUsdc) &&
  canonicalCoinType(mainnetUsdc) !== canonicalCoinType(DEFAULT_USDC_COIN_TYPES.mainnet)
) {
  errors.push(
    `NEXT_PUBLIC_MAINNET_USDC is "${mainnetUsdc}", not Circle's native USDC on Sui mainnet ` +
      `(${DEFAULT_USDC_COIN_TYPES.mainnet}). Leave it empty to use the native coin.`,
  );
}

// Vercel serverless migration (June 2026): per-process state (zkLogin
// sessions, rate limits, webhook dedupe) lives in Postgres. A deployment
// without DATABASE_URL silently degrades to per-instance memory/SQLite,
// which on serverless means random logouts and no dedupe — fail here, and
// fail again at runtime (see src/lib/pg-pool.ts assertDatabaseUrlInProduction).
requireValue('DATABASE_URL', read('DATABASE_URL'));
if (read('DATABASE_URL') && !read('ZKLOGIN_SESSION_ENC_KEY')) {
  errors.push(
    'DATABASE_URL is set but ZKLOGIN_SESSION_ENC_KEY is empty. zkLogin sessions are ' +
      'encrypted at rest before hitting Postgres; run `npm run generate:secrets`.',
  );
}

// WhatsApp PII keys (src/lib/walrus-pii.ts), decoded the way the app decodes
// them: exactly 64 hex digits, else base64. A key that is not 32 bytes makes
// every encrypt or decrypt throw. WALRUS_PII_PREVIOUS_MASTER_KEY is set only
// during a key rotation (docs/environment.md): it holds the OLD key while
// WALRUS_PII_MASTER_KEY holds the new one. Never echo either value.
function decodePiiKey(value) {
  return /^[0-9a-fA-F]+$/.test(value) && value.length === 64
    ? Buffer.from(value, 'hex')
    : Buffer.from(value, 'base64');
}
const piiMasterKey = read('WALRUS_PII_MASTER_KEY');
const piiPreviousKey = read('WALRUS_PII_PREVIOUS_MASTER_KEY');
for (const [key, value] of [
  ['WALRUS_PII_MASTER_KEY', piiMasterKey],
  ['WALRUS_PII_PREVIOUS_MASTER_KEY', piiPreviousKey],
]) {
  const length = value ? decodePiiKey(value).length : 32;
  if (length !== 32) {
    errors.push(`${key} must decode to exactly 32 bytes (64 hex digits, or base64), not ${length}.`);
  }
}
if (piiPreviousKey && !piiMasterKey) {
  errors.push(
    'WALRUS_PII_PREVIOUS_MASTER_KEY is set but WALRUS_PII_MASTER_KEY is empty. During a key rotation the master key ' +
      'holds the NEW key; see docs/environment.md.',
  );
} else if (piiPreviousKey && decodePiiKey(piiPreviousKey).equals(decodePiiKey(piiMasterKey))) {
  errors.push(
    'WALRUS_PII_PREVIOUS_MASTER_KEY is the same key as WALRUS_PII_MASTER_KEY. During a key rotation the previous key ' +
      'is the OLD key and the master key the NEW one; see docs/environment.md.',
  );
}

// Walrus System object overrides (src/lib/walrus-epoch.ts). Optional: the
// renewal cron reads the current Walrus epoch from each network's documented
// System object unless one is set, and a malformed value fails every run.
for (const key of ['WALRUS_SYSTEM_OBJECT_ID_TESTNET', 'WALRUS_SYSTEM_OBJECT_ID_MAINNET']) {
  const value = read(key);
  if (value && (!/^0x[0-9a-fA-F]{1,64}$/.test(value) || /^0x0+$/.test(value))) {
    errors.push(
      `${key} is "${value}", not a Sui object id. Leave it empty to use the documented Walrus System object.`,
    );
  }
}

if (read('NEXT_PUBLIC_FACEBOOK_CLIENT_SECRET')) {
  warnings.push('NEXT_PUBLIC_FACEBOOK_CLIENT_SECRET should not exist. Use a server-only variable if a secret is required.');
}

// Phase 9 compliance-gate invariants: when the UI gate is turned on, the
// issuer pin + HMAC salt must both be configured. Otherwise the gated
// contribute/finalize paths will either reject every caller (missing
// issuer) or fail to hash case ids (missing salt).
const complianceGateEnabled =
  (read('NEXT_PUBLIC_COMPLIANCE_GATE_ENABLED') || 'false').toLowerCase() === 'true';
if (complianceGateEnabled) {
  if (!read('NEXT_PUBLIC_NJANGI_ATTESTATION_ISSUER')) {
    errors.push(
      'NEXT_PUBLIC_COMPLIANCE_GATE_ENABLED is true but NEXT_PUBLIC_NJANGI_ATTESTATION_ISSUER is empty. Gated contribute/collect will reject every caller.',
    );
  }
  if (!read('COMPLIANCE_REF_HMAC_SALT')) {
    errors.push(
      'NEXT_PUBLIC_COMPLIANCE_GATE_ENABLED is true but COMPLIANCE_REF_HMAC_SALT is empty. The attestor console cannot hash case ids safely.',
    );
  }
  if (!read('COMPLIANCE_ISSUANCE_SECRET') && !read('INTERNAL_NOTIFY_SECRET')) {
    errors.push(
      'NEXT_PUBLIC_COMPLIANCE_GATE_ENABLED is true but neither COMPLIANCE_ISSUANCE_SECRET nor INTERNAL_NOTIFY_SECRET is set. Ramp-partner webhooks cannot enqueue attestations.',
    );
  }
  // Every gated escrow call (open, contribute, collect) and gated goal pool
  // passes the shared ComplianceConfig (resolveComplianceConfigId in
  // src/lib/compliance-gate.ts). Without the pinned id the app falls back to
  // scanning ComplianceConfigCreated events, which publicnode refuses once
  // the creating transaction is pruned.
  if (!read(complianceConfigKey)) {
    errors.push(
      `NEXT_PUBLIC_COMPLIANCE_GATE_ENABLED is true but ${complianceConfigKey} is empty. Gated contribute/collect ` +
        'needs the ComplianceConfig; scripts/bootstrap-package.mjs writes its id.',
    );
  }
}

// If the ramp-attestation queue has a fallback to INTERNAL_NOTIFY_SECRET,
// we should warn the operator when that secret is missing but the gate is
// off, so no surprises when they flip the flag on.
if (!complianceGateEnabled && !read('INTERNAL_NOTIFY_SECRET')) {
  warnings.push(
    'INTERNAL_NOTIFY_SECRET is unset. Required by the WhatsApp "your turn" notifier and the compliance attestor console.',
  );
}

// Stripe subscription billing (June 2026): everything stays free until
// NEXT_PUBLIC_BILLING_ENABLED=true, so the STRIPE_* values are optional by
// default and required only once the kill switch is flipped — checkout,
// the billing portal, and webhook signature verification all need them.
const billingEnabled =
  (read('NEXT_PUBLIC_BILLING_ENABLED') || 'false').toLowerCase() === 'true';
const stripeKeys = ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'STRIPE_PRICE_ID_PREMIUM'];
if (billingEnabled) {
  for (const key of stripeKeys) {
    if (!read(key)) {
      errors.push(
        `NEXT_PUBLIC_BILLING_ENABLED is true but ${key} is empty. Billing endpoints cannot run without it.`,
      );
    }
  }
} else if (stripeKeys.some((key) => read(key)) && !stripeKeys.every((key) => read(key))) {
  warnings.push(
    `Partial Stripe configuration detected (${stripeKeys.filter((key) => read(key)).join(', ')}). ` +
      'Set all of STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, STRIPE_PRICE_ID_PREMIUM before flipping NEXT_PUBLIC_BILLING_ENABLED.',
  );
}

// OFAC sanctions program (docs/sanctions-program.md): both controls are
// default-ON — disabling one is a deliberate operator act that must be
// visible in CI output, never a silent misconfiguration.
for (const flag of ['SANCTIONS_SCREENING_ENABLED', 'SANCTIONS_GEO_BLOCK_ENABLED']) {
  if ((read(flag) || 'true').toLowerCase() === 'false') {
    warnings.push(
      `${flag} is explicitly "false" — the OFAC ${flag.includes('GEO') ? 'geo-block' : 'address screen'} is OFF. See docs/sanctions-program.md before shipping this to production.`,
    );
  }
}

// June 2026 Vercel migration: the cycle-finalized notifier runs as a Vercel
// cron authenticated by `Authorization: Bearer ${CRON_SECRET}`. Without it,
// /api/cron/cycle-finalized fails closed (500) and no nudges go out.
if (!read('CRON_SECRET')) {
  warnings.push(
    'CRON_SECRET is unset. /api/cron/cycle-finalized, /api/cron/whatsapp-circle-events and /api/cron/walrus-renewal reject every invocation without it; run `npm run generate:secrets` and mirror the value on the Vercel project.',
  );
}

// June 2026 platform hardening: Sentry is OPTIONAL — every Sentry init
// (sentry.client/server/edge.config.ts) no-ops when its DSN is empty. We
// only sanity-check the format when a value is present so a typo'd DSN
// doesn't silently disable error tracking.
for (const key of ['SENTRY_DSN', 'NEXT_PUBLIC_SENTRY_DSN']) {
  const value = read(key);
  if (value && !/^https:\/\/[^@\s]+@[^/\s]+\/\d+$/.test(value)) {
    warnings.push(
      `${key} does not look like a Sentry DSN (expected https://<key>@<host>/<project-id>). Error tracking will silently fail.`,
    );
  }
}
if (read('SENTRY_DSN') && !read('NEXT_PUBLIC_SENTRY_DSN')) {
  warnings.push(
    'SENTRY_DSN is set but NEXT_PUBLIC_SENTRY_DSN is empty — server errors will be tracked, browser errors will not.',
  );
}

// June 2026 fold-in: the standalone whatsapp-bot-backend HTTP service was
// replaced by /api/cron/whatsapp-circle-events (see
// whatsapp-bot-backend/DEPRECATED.md). Its env vars are dead.
for (const key of [
  'BACKEND_AUTH_TOKEN',
  'WHATSAPP_BACKEND_URL',
  'CIRCLE_BACKEND_URL',
  'ANALYTICS_URL',
  'ENABLE_EVENT_LISTENER',
  'ENABLE_MESSAGE_SENDER',
  'ENABLE_ON_CHAIN_LOGGING',
  // The bot's names for the Enoki key. The app never read them; it reads
  // ENOKI_API_KEY_*.
  'ZKLOGIN_TESTNET_ENOKI_KEY',
  'ZKLOGIN_MAINNET_ENOKI_KEY',
]) {
  if (read(key)) {
    warnings.push(
      `${key} is set but unused — it belonged to the retired whatsapp-bot-backend service. Remove it from .env.local.`,
    );
  }
}

// October 2026: no code ever read these two, and an env var must not choose
// the Graph API version (see src/lib/whatsapp-graph-api.ts).
for (const [key, reason] of [
  ['WHATSAPP_API_VERSION', 'the Graph API version is the WHATSAPP_GRAPH_API_VERSION constant in src/lib/whatsapp-graph-api.ts'],
  ['WHATSAPP_WEBHOOK_URL', "the webhook callback URL is set in Meta's App Dashboard"],
]) {
  if (read(key)) {
    warnings.push(`${key} is set but unused — ${reason}. Remove it from .env.local and the Vercel project.`);
  }
}

// October 2026: rate-limit buckets are `<scope>:<hmac>` of the client IP (+
// email/address) keyed with RATE_LIMIT_KEY_SALT, falling back to
// LEGAL_ACCEPT_IP_SALT. With neither set the app still runs (unsalted
// SHA-256 + a runtime warning), so this is a warning, not an error.
if (!read('RATE_LIMIT_KEY_SALT') && !read('LEGAL_ACCEPT_IP_SALT')) {
  warnings.push(
    'RATE_LIMIT_KEY_SALT and LEGAL_ACCEPT_IP_SALT are both unset: rate-limit keys and the onramp log codes fall back to unsalted SHA-256 of the client IP. Run npm run generate:secrets.',
  );
}

// Apple Pay checkout (/api/onramp/coinbase/order) refuses every order without
// the buyer-reference salt or the canonical domain. Only matters once the
// Coinbase ramp is on, so it is a warning until then.
if (read('NEXT_PUBLIC_COINBASE_ONRAMP_ENABLED') === 'true') {
  if (!read('COINBASE_ONRAMP_USER_REF_SALT')) {
    warnings.push(
      'NEXT_PUBLIC_COINBASE_ONRAMP_ENABLED is true but COINBASE_ONRAMP_USER_REF_SALT is unset: Apple Pay checkout refuses every order. Run npm run generate:secrets.',
    );
  }
  if (!read('NEXT_PUBLIC_BASE_URL')) {
    warnings.push(
      'NEXT_PUBLIC_COINBASE_ONRAMP_ENABLED is true but NEXT_PUBLIC_BASE_URL is unset: Apple Pay checkout has no domain and refuses every order.',
    );
  }
  if (!read('COINBASE_ONRAMP_EVENTS_SECRET')) {
    warnings.push(
      'NEXT_PUBLIC_COINBASE_ONRAMP_ENABLED is true but COINBASE_ONRAMP_EVENTS_SECRET is unset: /api/onramp/coinbase/order-events answers 503 and records no Apple Pay order.',
    );
  }
  if (!read('NEXT_PUBLIC_PRIVACY_EMAIL')) {
    warnings.push(
      'NEXT_PUBLIC_COINBASE_ONRAMP_ENABLED is true but NEXT_PUBLIC_PRIVACY_EMAIL is unset: the Apple Pay checkout and the legal footer show no privacy contact, which privacy policy 1.3.0 promises.',
    );
  }
}

// The privacy contact (src/lib/constants.ts getPrivacyEmail) is shown only
// when it looks like an email address; a malformed value hides it silently.
{
  const privacyEmail = read('NEXT_PUBLIC_PRIVACY_EMAIL');
  if (privacyEmail && !/^[^\s@<>()"]+@[^\s@<>()"]+\.[^\s@<>()"]+$/.test(privacyEmail)) {
    warnings.push(
      'NEXT_PUBLIC_PRIVACY_EMAIL is set but is not an email address, so the app shows no privacy contact.',
    );
  }
}

// The older hosted Coinbase checkout sends Coinbase the wallet address, the
// IP address and the asset; the privacy policy describes only the Apple Pay
// checkout. Say so whenever its switch is on.
// read() trims; lower-case as the app's flagEnabled does, so 'TRUE' warns too.
if (read('NEXT_PUBLIC_COINBASE_HOSTED_ONRAMP_ENABLED').toLowerCase() === 'true') {
  warnings.push(
    'NEXT_PUBLIC_COINBASE_HOSTED_ONRAMP_ENABLED is true: the older hosted Coinbase checkout is on. The privacy policy does not describe what it sends Coinbase; turn it off unless the policy has been updated.',
  );
}

if (fs.existsSync(path.join(repoRoot, 'whatsapp-bot-backend', '.env.local'))) {
  warnings.push('whatsapp-bot-backend/.env.local still exists. The bot backend is deprecated (folded into the app); delete the file.');
}

if (warnings.length > 0) {
  console.warn('[env] Warnings:');
  for (const warning of warnings) {
    console.warn(`  - ${warning}`);
  }
}

if (errors.length > 0) {
  console.error('[env] Validation failed:');
  for (const error of errors) {
    console.error(`  - ${error}`);
  }
  process.exit(1);
}

console.log(`[env] OK (${currentNetwork}) using ${path.relative(repoRoot, envFilePath)}`);
