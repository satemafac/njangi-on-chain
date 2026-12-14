// ramp-location.ts — where a card purchase may start.
//
// A card ramp session starts only for a request our server places in the
// United States. "Places" means the country the edge detects
// (`x-vercel-ip-country`), never a country the browser sends: a body field
// can claim 'US' from anywhere. A missing or malformed header is refused,
// never read as the US.
//
// Shared by the Coinbase, MoonPay and Transak session routes so the three
// refusals cannot drift (as src/lib/ramp-wallet-screen.ts is for the wallet
// screen). Each route runs it after its sanctioned-location block, so a
// sanctioned location is still answered BLOCKED_REGION, and before the
// sign-in check, the wallet screen and any mint.

import type { NextApiRequest } from 'next';
import { normalizeCountryCode } from './ramp-geo';

/** The only country a card purchase may start from. */
export const CARD_RAMP_COUNTRY = 'US';

export type CardRampLocation =
  | { allowed: true; country: typeof CARD_RAMP_COUNTRY }
  | { allowed: false; country: string | null };

/** The edge-detected country, or null when the header is absent or malformed. */
export function serverDetectedCountry(req: Pick<NextApiRequest, 'headers'>): string | null {
  const raw = req.headers['x-vercel-ip-country'];
  return normalizeCountryCode(typeof raw === 'string' ? raw : null);
}

export function cardRampLocation(req: Pick<NextApiRequest, 'headers'>): CardRampLocation {
  const country = serverDetectedCountry(req);
  return country === CARD_RAMP_COUNTRY
    ? { allowed: true, country: CARD_RAMP_COUNTRY }
    : { allowed: false, country };
}
