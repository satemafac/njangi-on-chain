/**
 * NJA-4877: with every ramp provider off (production funds by exchange
 * transfer only), the dashboard offers "Add funds" where it offered
 * "Buy crypto". anyRampProviderEnabled is that switch.
 */
import { anyRampProviderEnabled } from '@/lib/ramp-geo';

const FLAG_VARS = [
  'NEXT_PUBLIC_COINBASE_ONRAMP_ENABLED',
  'NEXT_PUBLIC_COINBASE_HOSTED_ONRAMP_ENABLED',
  'NEXT_PUBLIC_MOONPAY_ENABLED',
  'NEXT_PUBLIC_TRANSAK_ENABLED',
] as const;

describe('anyRampProviderEnabled', () => {
  const saved: Partial<Record<(typeof FLAG_VARS)[number], string | undefined>> = {};
  let savedNetwork: string | undefined;

  beforeEach(() => {
    for (const name of FLAG_VARS) {
      saved[name] = process.env[name];
      delete process.env[name];
    }
    savedNetwork = process.env.NEXT_PUBLIC_SUI_NETWORK;
    process.env.NEXT_PUBLIC_SUI_NETWORK = 'mainnet';
  });

  afterEach(() => {
    for (const name of FLAG_VARS) {
      if (saved[name] === undefined) delete process.env[name];
      else process.env[name] = saved[name];
    }
    if (savedNetwork === undefined) delete process.env.NEXT_PUBLIC_SUI_NETWORK;
    else process.env.NEXT_PUBLIC_SUI_NETWORK = savedNetwork;
  });

  it('is false when every provider is off', () => {
    expect(anyRampProviderEnabled({ coinbase: false, moonpay: false, transak: false })).toBe(false);
  });

  it('is true when any one provider is on', () => {
    expect(anyRampProviderEnabled({ coinbase: true, moonpay: false, transak: false }, true)).toBe(true);
    expect(anyRampProviderEnabled({ coinbase: false, moonpay: true, transak: false })).toBe(true);
    expect(anyRampProviderEnabled({ coinbase: false, moonpay: false, transak: true })).toBe(true);
  });

  it('counts Coinbase only with the hosted-checkout switch on too', () => {
    // The Coinbase flag alone is the Apple Pay checkout, reached from Add funds.
    expect(anyRampProviderEnabled({ coinbase: true, moonpay: false, transak: false }, false)).toBe(false);
    process.env.NEXT_PUBLIC_COINBASE_ONRAMP_ENABLED = 'true';
    expect(anyRampProviderEnabled()).toBe(false);
    process.env.NEXT_PUBLIC_COINBASE_HOSTED_ONRAMP_ENABLED = 'true';
    expect(anyRampProviderEnabled()).toBe(true);
  });

  it('reads the public flags by default, and an unset flag is off', () => {
    expect(anyRampProviderEnabled()).toBe(false);
    process.env.NEXT_PUBLIC_TRANSAK_ENABLED = 'true';
    expect(anyRampProviderEnabled()).toBe(true);
  });
});
