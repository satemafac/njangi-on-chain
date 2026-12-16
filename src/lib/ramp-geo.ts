// ramp-geo.ts — Geo-aware fiat on-ramp routing (2026-06 GTM audit fix).
//
// The June 2026 readiness review found money-in was unusable in the launch
// geography: the geo-aware RampPicker was dead code and every live flow
// hardcoded Coinbase with country="US", so a Cameroon/CEMAC user could not
// fund a wallet in-app at all. This module is the single source of truth
// for:
//   (a) detecting the user's country,
//   (b) ordering ramp providers for that country, and
//   (c) choosing the fiat currency each provider checks out in.
//
// Country detection order (client side):
//   1. explicit user override persisted in localStorage,
//   2. server-detected `x-vercel-ip-country` via GET /api/onramp/geo,
//   3. the region subtag of navigator.language,
//   4. unknown → default provider ordering.
//
// Provider availability: the NEXT_PUBLIC_*_ENABLED flags are the client
// floor, but the /api/onramp/geo response is authoritative — it also checks
// the server-side secrets each provider needs (e.g. TRANSAK_API_SECRET), so
// a flag-enabled but secret-less provider never appears in the picker.

// embargo.ts is dependency-free (it is also the edge-middleware import), so
// pulling it into this client-shared module adds nothing to the browser
// bundle. It must stay the only source of the embargoed countries/regions.
import { EMBARGOED_COUNTRIES, isEmbargoedLocation } from './embargo';
// feature-flags.ts has no imports either, so it adds nothing to the bundle.
import { isCoinbaseHostedOnrampEnabled, isRampRefusedForNetwork } from '../config/feature-flags';

export type RampProviderId = 'coinbase' | 'moonpay' | 'transak';

export interface RampProviderFlags {
  coinbase: boolean;
  moonpay: boolean;
  transak: boolean;
}

export const RAMP_PROVIDER_LABELS: Record<RampProviderId, string> = {
  coinbase: 'Coinbase',
  moonpay: 'MoonPay',
  transak: 'Transak',
};

/**
 * CEMAC member states (XAF / Central African CFA franc zone) — the launch
 * geography. Coinbase Onramp does not serve these markets; Transak is the
 * XAF-capable primary and MoonPay the fallback.
 */
export const CEMAC_COUNTRIES: ReadonlySet<string> = new Set([
  'CM', // Cameroon
  'GA', // Gabon
  'TD', // Chad
  'CF', // Central African Republic
  'CG', // Republic of the Congo
  'GQ', // Equatorial Guinea
]);

/** Returns an upper-cased ISO 3166-1 alpha-2 code, or null when malformed. */
export function normalizeCountryCode(
  raw: string | null | undefined,
): string | null {
  if (!raw) return null;
  const candidate = raw.trim().toUpperCase();
  return /^[A-Z]{2}$/.test(candidate) ? candidate : null;
}

export function isCemacCountry(country: string | null | undefined): boolean {
  const normalized = normalizeCountryCode(country);
  return normalized !== null && CEMAC_COUNTRIES.has(normalized);
}

/**
 * Ramp-ONLY additions on top of the OFAC embargo list in embargo.ts.
 *
 * Russia and Belarus are sectoral programs, not comprehensive embargoes, so
 * the app-wide geo-block (embargo.ts, middleware, API choke points)
 * deliberately leaves them open. The hosted ramps refuse them regardless —
 * the list has carried them since 2026-06 as "broad 2022+ programs the
 * ramps block anyway" — so sending a user there would only hand them a
 * partner refusal after KYC. Kept from the previous list; owner to confirm.
 *
 * Widening the app-wide block is an owner/counsel decision and does NOT
 * happen here: this set must never feed embargo.ts.
 */
export const RAMP_ONLY_BLOCKED_COUNTRIES: ReadonlySet<string> = new Set([
  'RU', // Russia
  'BY', // Belarus
]);

/**
 * Jurisdictions the ramp flow is blocked in: Njangi's blocked-jurisdiction
 * list (embargo.ts — Iran, North Korea, Syria, Cuba; Syria stays on the
 * list, counsel to confirm the current legal basis) plus the ramp-only
 * extras above. Derived, not copied, so the two can never disagree about
 * the embargoed countries.
 *
 * The embargoed Ukrainian regions (Crimea, Sevastopol, Donetsk, Luhansk)
 * are region-level within UA and cannot live in a country set; they are
 * matched by `isSanctionedCountry` from the `x-vercel-ip-country-region`
 * header, exactly as embargo.ts does for the rest of the app.
 *
 * As the ramp COORDINATOR (not the money handler) we should not route users
 * from these jurisdictions to on-ramps at all: `providerOrderForCountry`
 * returns [] and the server session endpoints reject with BLOCKED_REGION
 * before any provider widget is offered.
 */
export const SANCTIONED_COUNTRIES: ReadonlySet<string> = new Set([
  ...EMBARGOED_COUNTRIES,
  ...RAMP_ONLY_BLOCKED_COUNTRIES,
]);

/**
 * True when the ramp flow is blocked for this location. `region` is the
 * ISO-3166-2 subdivision (Vercel's `x-vercel-ip-country-region`); it only
 * matters for UA, where the embargo is region-level. Callers that have no
 * subdivision (a client-supplied country) omit it and get the country-level
 * answer.
 */
export function isSanctionedCountry(
  country: string | null | undefined,
  region?: string | null,
): boolean {
  const normalized = normalizeCountryCode(country);
  if (normalized === null) return false;
  if (SANCTIONED_COUNTRIES.has(normalized)) return true;
  return isEmbargoedLocation(normalized, region);
}

/**
 * Ordered provider preference for a country (before enablement filtering):
 * - CEMAC (CM, GA, TD, CF, CG, GQ): [transak, moonpay] — Coinbase is
 *   unsupported there and is omitted entirely.
 * - US: [coinbase, moonpay, transak].
 * - Everywhere else / unknown: [moonpay, transak, coinbase] — Coinbase last
 *   because its session endpoint rejects non-US countries server-side.
 */
export function providerOrderForCountry(
  country: string | null | undefined,
): RampProviderId[] {
  const normalized = normalizeCountryCode(country);
  // Sanctioned jurisdictions get NO providers. RampPicker already renders
  // an empty-provider fallback state, so this degrades gracefully in the UI.
  if (normalized && SANCTIONED_COUNTRIES.has(normalized)) {
    return [];
  }
  if (normalized && CEMAC_COUNTRIES.has(normalized)) {
    return ['transak', 'moonpay'];
  }
  if (normalized === 'US') {
    return ['coinbase', 'moonpay', 'transak'];
  }
  return ['moonpay', 'transak', 'coinbase'];
}

/**
 * Client-visible enablement flags. NOTE: these must stay direct
 * `process.env.NEXT_PUBLIC_*` member accesses so Next.js can inline them
 * into the browser bundle. All default to disabled (fail closed).
 */
export function readClientProviderFlags(): RampProviderFlags {
  return {
    coinbase:
      (process.env.NEXT_PUBLIC_COINBASE_ONRAMP_ENABLED ?? 'false').toLowerCase() ===
      'true',
    moonpay:
      (process.env.NEXT_PUBLIC_MOONPAY_ENABLED ?? 'false').toLowerCase() ===
      'true',
    transak:
      (process.env.NEXT_PUBLIC_TRANSAK_ENABLED ?? 'false').toLowerCase() ===
      'true',
  };
}

/**
 * Server-side provider availability: the public flag AND the secrets the
 * provider needs to actually complete a session + verified webhook flow.
 * Only meaningful on the server (secrets are never shipped to the browser);
 * exposed to clients via GET /api/onramp/geo.
 */
export function readServerProviderAvailability(
  env: NodeJS.ProcessEnv = process.env,
): RampProviderFlags {
  const flags = readClientProviderFlags();
  return {
    coinbase:
      flags.coinbase &&
      Boolean(env.CDP_API_KEY_ID) &&
      Boolean(env.CDP_API_KEY_SECRET),
    moonpay:
      flags.moonpay &&
      Boolean(env.NEXT_PUBLIC_MOONPAY_API_KEY) &&
      Boolean(env.MOONPAY_SECRET_KEY),
    transak:
      flags.transak &&
      Boolean(env.NEXT_PUBLIC_TRANSAK_API_KEY) &&
      Boolean(env.TRANSAK_API_SECRET),
  };
}

/**
 * Whether any ramp provider is switched on at all (NJA-4877). With every one
 * off, as in production while funding is exchange transfer only, "Buy
 * crypto" has nowhere to go: the dashboard offers "Add funds" (the
 * exchange-transfer sheet) instead.
 *
 * False on a testnet deployment whatever the flags (NJA-5392): no card ramp
 * runs there, so the Add funds path is the one to offer.
 *
 * Coinbase counts only with the hosted-checkout switch on as well
 * (isCoinbaseHostedOnrampEnabled). The Coinbase flag alone is the Apple Pay
 * checkout, which lives in Add funds, so "Add funds" is the way there.
 */
export function anyRampProviderEnabled(
  flags: RampProviderFlags = readClientProviderFlags(),
  coinbaseHosted: boolean = isCoinbaseHostedOnrampEnabled(),
): boolean {
  if (isRampRefusedForNetwork()) return false;
  return (flags.coinbase && coinbaseHosted) || flags.moonpay || flags.transak;
}

/**
 * Geo-ordered providers with disabled providers filtered out. Empty on a
 * testnet deployment whatever the flags, including the /api/onramp/geo
 * answer (NJA-5392), so RampPicker shows its no-provider state.
 */
export function orderedEnabledProviders(
  country: string | null | undefined,
  flags: RampProviderFlags,
): RampProviderId[] {
  if (isRampRefusedForNetwork()) return [];
  return providerOrderForCountry(country).filter((provider) => flags[provider]);
}

/**
 * The providers the picker offers (NJA-5393): Coinbase alone, only where
 * providerOrderForCountry puts it first (the US), and only with the hosted
 * Coinbase checkout switched on. MoonPay and Transak are
 * never offered, whatever their flags; every other country, and an unknown
 * one, gets the no-provider state with Add funds. Empty on testnet, as
 * orderedEnabledProviders is. The session routes enforce the same on the
 * server-detected location (src/lib/ramp-location.ts).
 */
export function offeredRampProviders(
  country: string | null | undefined,
  flags: RampProviderFlags,
  coinbaseHosted: boolean = isCoinbaseHostedOnrampEnabled(),
): RampProviderId[] {
  // The picker's Coinbase entry is the older hosted checkout: off unless its
  // own switch is on (isCoinbaseHostedOnrampEnabled).
  if (!coinbaseHosted) return [];
  if (providerOrderForCountry(country)[0] !== 'coinbase') return [];
  return orderedEnabledProviders(country, flags).filter((provider) => provider === 'coinbase');
}

/**
 * Fiat currency (upper-case ISO 4217) each provider should check out in for
 * a country. Transak and MoonPay both support XAF for the CEMAC zone;
 * Coinbase is USD-only. Callers must NOT forward a USD-denominated amount
 * when the returned currency is not USD — let the provider widget price the
 * purchase in the local currency instead.
 */
export function fiatCurrencyForProvider(
  provider: RampProviderId,
  country: string | null | undefined,
): string {
  if (isCemacCountry(country) && (provider === 'transak' || provider === 'moonpay')) {
    return 'XAF';
  }
  return 'USD';
}

/**
 * Extracts the ISO region subtag from a BCP-47 locale string, e.g.
 * "fr-CM" → "CM", "en-US" → "US", "zh-Hans-CN" → "CN", "fr" → null.
 */
export function countryFromLocale(
  locale: string | null | undefined,
): string | null {
  if (!locale) return null;
  const subtags = locale.trim().split(/[-_]/);
  // Skip subtags[0] (the language); a bare "fr" implies no country.
  for (let i = 1; i < subtags.length; i += 1) {
    const normalized = normalizeCountryCode(subtags[i]);
    if (normalized) return normalized;
  }
  return null;
}

/** Client-only: region subtag of navigator.language, or null. */
export function countryFromNavigatorLanguage(): string | null {
  if (typeof navigator === 'undefined') return null;
  return countryFromLocale(navigator.language);
}

const COUNTRY_OVERRIDE_STORAGE_KEY = 'njangi.onramp.countryOverride';

/**
 * Sentinel override meaning "outside any specially-routed region" — ZZ is
 * the ISO 3166 user-assigned "unknown" code, and maps to the default
 * provider ordering.
 */
export const COUNTRY_OVERRIDE_OTHER = 'ZZ';

/** Explicit user region override persisted in localStorage (client only). */
export function getStoredCountryOverride(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return normalizeCountryCode(
      window.localStorage.getItem(COUNTRY_OVERRIDE_STORAGE_KEY),
    );
  } catch {
    return null;
  }
}

/** Persists (or clears, with null) the user's region override. */
export function setStoredCountryOverride(country: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    const normalized = normalizeCountryCode(country);
    if (normalized) {
      window.localStorage.setItem(COUNTRY_OVERRIDE_STORAGE_KEY, normalized);
    } else {
      window.localStorage.removeItem(COUNTRY_OVERRIDE_STORAGE_KEY);
    }
  } catch {
    // Storage unavailable (private mode) — override is best-effort.
  }
}

export interface RampGeoResponse {
  country: string | null;
  source: 'header' | 'unknown';
  providers: RampProviderFlags;
}

/**
 * Fetches the server-detected country + authoritative provider availability
 * from GET /api/onramp/geo. Returns null on any failure so callers can fall
 * back to client-side detection and the public flags.
 */
export async function fetchRampGeo(
  fetchImpl?: typeof fetch,
): Promise<RampGeoResponse | null> {
  const doFetch =
    fetchImpl ?? (typeof fetch !== 'undefined' ? fetch : undefined);
  if (!doFetch) return null;
  try {
    const response = await doFetch('/api/onramp/geo', {
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) return null;
    const payload = (await response.json()) as Partial<RampGeoResponse> | null;
    if (!payload || typeof payload !== 'object') return null;
    const providers = payload.providers;
    return {
      country: normalizeCountryCode(
        typeof payload.country === 'string' ? payload.country : null,
      ),
      source: payload.source === 'header' ? 'header' : 'unknown',
      providers:
        providers && typeof providers === 'object'
          ? {
              coinbase: providers.coinbase === true,
              moonpay: providers.moonpay === true,
              transak: providers.transak === true,
            }
          : readClientProviderFlags(),
    };
  } catch {
    return null;
  }
}
