// approved-contract-gate — stops a Vercel build whose package id is not on
// the approved list (src/config/approved-contracts.json).
//
// Why it exists: every transaction the site builds targets the id in
// NEXT_PUBLIC_<NET>_PACKAGE_ID. Before this gate nothing compared that id
// with anything, so one changed environment variable, by mistake or by
// someone who got into the hosting account, would have pointed every member
// at another program. Vercel fixes a deployment's env at build time, so
// refusing the build is enough: a bad id can never go live through a normal
// deploy, and the previous deployment keeps serving.
//
// Plain CommonJS on purpose: next.config.js requires it, and the build must
// not depend on Node's TypeScript stripping. It repeats classifyPackageId
// from scripts/lib/contract-guard.ts in a few lines;
// src/__tests__/scripts/contract-guard.test.ts holds the two to the same
// answers.
//
// It enforces only on Vercel (`VERCEL=1`). Locally and in CI it warns, so a
// developer can run against a package they have just published and not yet
// listed. There is deliberately no override variable: an override that works
// on Vercel is one more thing to flip.

const HEX_ID = /^0x[0-9a-f]{1,64}$/;

function normalizeObjectId(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().toLowerCase();
  if (!trimmed) return null;
  const prefixed = trimmed.startsWith('0x') ? trimmed : `0x${trimmed}`;
  if (!HEX_ID.test(prefixed)) return null;
  return `0x${prefixed.slice(2).padStart(64, '0')}`;
}

function isPlaceholderId(value) {
  const normalized = normalizeObjectId(value);
  return normalized === null || /^0x0+$/.test(normalized);
}

/** The active network and the id the app will call, read the way src/config/public-env.ts reads them. */
function resolveActivePackage(env) {
  const network = env.NEXT_PUBLIC_SUI_NETWORK === 'mainnet' ? 'mainnet' : 'testnet';
  const canonicalKey = `NEXT_PUBLIC_${network.toUpperCase()}_PACKAGE_ID`;
  const canonical = (env[canonicalKey] || '').trim();
  const legacy = (env.NEXT_PUBLIC_PACKAGE_ID || '').trim();
  return {
    network,
    packageId: canonical || legacy || '',
    source: canonical ? canonicalKey : legacy ? 'NEXT_PUBLIC_PACKAGE_ID' : canonicalKey,
  };
}

/** Same statuses as classifyPackageId in scripts/lib/contract-guard.ts. */
function classifyPackageId(manifest, network, packageId) {
  if (isPlaceholderId(packageId)) return { status: 'not-configured' };
  const net = manifest && manifest.networks ? manifest.networks[network] : null;
  const versions = net && Array.isArray(net.versions) ? net.versions : [];
  if (versions.length === 0) return { status: 'no-approved-contract' };
  const latest = versions.reduce((best, entry) => (entry.version > best.version ? entry : best));
  const wanted = normalizeObjectId(packageId);
  const approved = versions.find((entry) => normalizeObjectId(entry.packageId) === wanted);
  if (!approved) return { status: 'unapproved', latestVersion: latest.version };
  return {
    status: approved.version === latest.version ? 'latest' : 'behind',
    version: approved.version,
    latestVersion: latest.version,
  };
}

/**
 * Judges the env against the list. `ok: false` means "a Vercel build must
 * not ship this"; `warning` is set for anything worth a line in the log.
 */
function checkApprovedContract({ env, manifest }) {
  const { network, packageId, source } = resolveActivePackage(env);
  const result = classifyPackageId(manifest, network, packageId);
  const base = { network, packageId, source, status: result.status };
  switch (result.status) {
    case 'latest':
      return { ...base, ok: true, warning: null };
    case 'behind':
      return {
        ...base,
        ok: true,
        warning:
          `${source} is version ${result.version} of the ${network} contract; version ${result.latestVersion} is approved. ` +
          'Set the new package id and redeploy.',
      };
    case 'not-configured':
      return { ...base, ok: true, warning: `${source} is not set to a package id.` };
    case 'no-approved-contract':
      return {
        ...base,
        ok: false,
        warning:
          `${source} is ${packageId}, but src/config/approved-contracts.json lists no approved contract for ${network}. ` +
          'Add the published lineage to the list in the pull request that ships it.',
      };
    default:
      return {
        ...base,
        ok: false,
        warning:
          `${source} is ${packageId}, which is NOT on the approved list for ${network} (src/config/approved-contracts.json). ` +
          'If you published this version, add it to the list in the upgrade pull request and merge that first. ' +
          'If you did not, treat it as an incident: see docs/contract-monitor.md.',
      };
  }
}

/** Throws on Vercel when the id is not approved; warns everywhere else. */
function assertApprovedContractForBuild({ env, manifest, log = console.warn }) {
  const result = checkApprovedContract({ env, manifest });
  if (!result.ok && env.VERCEL === '1') {
    throw new Error(`[approved-contract-gate] Build refused. ${result.warning}`);
  }
  // An unset id is normal in CI and in a fresh checkout: say so only on
  // Vercel, where it means the deployment cannot call anything.
  const quiet = result.status === 'not-configured' && env.VERCEL !== '1';
  if (result.warning && !quiet) {
    log(`[approved-contract-gate] ${result.warning}`);
  }
  return result;
}

module.exports = {
  assertApprovedContractForBuild,
  checkApprovedContract,
  classifyPackageId,
  resolveActivePackage,
};
