/**
 * NJA-5693 (NJA-5393 item 1): the picker offers Coinbase alone, and only to
 * a US member. MoonPay and Transak are never offered, even with their flags
 * on; everyone else, including CEMAC and an unknown country, gets the
 * no-provider state with Add funds. providerOrderForCountry is unchanged.
 */
import { offeredRampProviders, providerOrderForCountry } from '@/lib/ramp-geo';

const ALL_ON = { coinbase: true, moonpay: true, transak: true };

describe('offeredRampProviders', () => {
  let savedNetwork: string | undefined;
  let savedHosted: string | undefined;

  beforeEach(() => {
    savedNetwork = process.env.NEXT_PUBLIC_SUI_NETWORK;
    savedHosted = process.env.NEXT_PUBLIC_COINBASE_HOSTED_ONRAMP_ENABLED;
    process.env.NEXT_PUBLIC_SUI_NETWORK = 'mainnet';
    // The default-argument tests read the hosted switch from the env.
    delete process.env.NEXT_PUBLIC_COINBASE_HOSTED_ONRAMP_ENABLED;
  });

  afterEach(() => {
    if (savedNetwork === undefined) delete process.env.NEXT_PUBLIC_SUI_NETWORK;
    else process.env.NEXT_PUBLIC_SUI_NETWORK = savedNetwork;
    if (savedHosted === undefined) delete process.env.NEXT_PUBLIC_COINBASE_HOSTED_ONRAMP_ENABLED;
    else process.env.NEXT_PUBLIC_COINBASE_HOSTED_ONRAMP_ENABLED = savedHosted;
  });

  it('offers a US member Coinbase only', () => {
    expect(offeredRampProviders('US', ALL_ON, true)).toEqual(['coinbase']);
    expect(offeredRampProviders('us', ALL_ON, true)).toEqual(['coinbase']);
  });

  it('offers nothing to a CEMAC member, even with MoonPay and Transak on', () => {
    for (const country of ['CM', 'GA', 'TD', 'CF', 'CG', 'GQ']) {
      expect(offeredRampProviders(country, ALL_ON, true)).toEqual([]);
    }
  });

  it('offers nothing to another country, an unknown one or a sanctioned one', () => {
    for (const country of ['FR', 'CA', 'GB', 'ZZ', 'IR', null, undefined, '']) {
      expect(offeredRampProviders(country, ALL_ON, true)).toEqual([]);
    }
  });

  it('never offers MoonPay or Transak, whatever their flags', () => {
    const coinbaseOff = { coinbase: false, moonpay: true, transak: true };
    expect(offeredRampProviders('US', coinbaseOff, true)).toEqual([]);
    expect(offeredRampProviders('CM', coinbaseOff, true)).toEqual([]);
  });

  it('offers nothing while the hosted Coinbase checkout is switched off', () => {
    // The Coinbase flag alone is the Apple Pay checkout in Add funds; the
    // picker's Coinbase entry is the older hosted checkout, off by default.
    expect(offeredRampProviders('US', ALL_ON, false)).toEqual([]);
    expect(offeredRampProviders('US', ALL_ON)).toEqual([]);
  });

  it('offers nothing on testnet, as before', () => {
    process.env.NEXT_PUBLIC_SUI_NETWORK = 'testnet';
    expect(offeredRampProviders('US', ALL_ON, true)).toEqual([]);
  });

  it('leaves the geo ordering itself unchanged', () => {
    expect(providerOrderForCountry('US')).toEqual(['coinbase', 'moonpay', 'transak']);
    expect(providerOrderForCountry('CM')).toEqual(['transak', 'moonpay']);
    expect(providerOrderForCountry(null)).toEqual(['moonpay', 'transak', 'coinbase']);
  });
});
