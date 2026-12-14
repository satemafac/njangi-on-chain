/**
 * NJA-5693: a card purchase starts only from a location our server detects
 * as the US (`x-vercel-ip-country`). A missing or malformed header is never
 * read as the US.
 */
import { cardRampLocation, serverDetectedCountry } from '@/lib/ramp-location';

const req = (headers: Record<string, unknown>) => ({ headers }) as never;

describe('cardRampLocation', () => {
  it('allows a server-detected US location', () => {
    expect(cardRampLocation(req({ 'x-vercel-ip-country': 'US' }))).toEqual({
      allowed: true,
      country: 'US',
    });
    expect(cardRampLocation(req({ 'x-vercel-ip-country': ' us ' })).allowed).toBe(true);
  });

  it('refuses a missing location, never reading it as the US', () => {
    expect(cardRampLocation(req({}))).toEqual({ allowed: false, country: null });
  });

  it('refuses a malformed or repeated header', () => {
    for (const value of ['', 'USA', 'U1', ['US', 'US']]) {
      expect(cardRampLocation(req({ 'x-vercel-ip-country': value }))).toEqual({
        allowed: false,
        country: null,
      });
    }
  });

  it('refuses every other country and says which one', () => {
    for (const country of ['CM', 'GA', 'FR', 'CA', 'UA', 'IR']) {
      expect(cardRampLocation(req({ 'x-vercel-ip-country': country }))).toEqual({
        allowed: false,
        country,
      });
    }
  });

  it('reads only the edge header, not any other hint', () => {
    expect(serverDetectedCountry(req({ 'x-country': 'US', 'accept-language': 'en-US' }))).toBeNull();
  });
});
