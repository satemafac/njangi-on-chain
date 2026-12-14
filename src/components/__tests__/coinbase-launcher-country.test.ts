// NJA-5693 (NJA-5393 item 3): the Coinbase launcher never assumes the US.
// With no known country it starts nothing: no popup, no eligibility request,
// no session request.

import { readFileSync } from 'fs';
import { join } from 'path';
import { resolveLaunchCountry } from '../CoinbaseOnrampLauncher';

const SOURCE = readFileSync(
  join(process.cwd(), 'src/components/CoinbaseOnrampLauncher.tsx'),
  'utf8',
);

describe('resolveLaunchCountry', () => {
  it.each([null, undefined, '', '  ', 'USA', 'U1'])(
    'refuses an unknown country (%p) with the US-only answer, not retryable',
    (country) => {
      expect(resolveLaunchCountry(country)).toEqual({
        ok: false,
        error: {
          code: 'UNSUPPORTED_REGION',
          message: 'Coinbase checkout is currently available for US users only.',
          status: 400,
          fallbackProvider: null,
          isRetryable: false,
        },
      });
    },
  );

  it('passes a known country through, normalized; the server still decides', () => {
    expect(resolveLaunchCountry(' us ')).toEqual({ ok: true, country: 'US' });
    expect(resolveLaunchCountry('fr')).toEqual({ ok: true, country: 'FR' });
  });
});

describe('CoinbaseOnrampLauncher', () => {
  it('has no default country', () => {
    expect(SOURCE).not.toMatch(/country\s*=\s*'US'/);
  });

  it('checks the country before opening a window or asking the server', () => {
    const launch = SOURCE.slice(SOURCE.indexOf('const handleLaunch = async'));
    const check = launch.indexOf('resolveLaunchCountry(country)');
    expect(check).toBeGreaterThan(0);
    expect(check).toBeLessThan(launch.indexOf("window.open('', '_blank')"));
    expect(check).toBeLessThan(launch.indexOf('fetchOptionsPayload('));
    expect(check).toBeLessThan(launch.indexOf('refetch()'));
  });
});
