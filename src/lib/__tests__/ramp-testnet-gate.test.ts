/**
 * NJA-5392: on a testnet deployment no card ramp is offered, whatever the
 * provider flags, so RampPicker falls through to its no-provider state with
 * the Add funds button. Every case sets NEXT_PUBLIC_SUI_NETWORK itself; the
 * unset case deletes it on purpose, because the app runs an unset network as
 * testnet and the gate must refuse it too. Only an explicit 'mainnet' leaves
 * the flags in charge.
 */
import { isRampRefusedForNetwork } from '@/config/feature-flags';
import { anyRampProviderEnabled, orderedEnabledProviders } from '@/lib/ramp-geo';

const ENV_VARS = [
  'NEXT_PUBLIC_SUI_NETWORK',
  'NEXT_PUBLIC_COINBASE_ONRAMP_ENABLED',
  'NEXT_PUBLIC_MOONPAY_ENABLED',
  'NEXT_PUBLIC_TRANSAK_ENABLED',
] as const;

const ALL_ON = { coinbase: true, moonpay: true, transak: true };

describe('ramp network gate (NJA-5392)', () => {
  const saved: Partial<Record<(typeof ENV_VARS)[number], string | undefined>> = {};

  beforeEach(() => {
    for (const name of ENV_VARS) {
      saved[name] = process.env[name];
      delete process.env[name];
    }
    // Every ramp flag ON: an empty answer must come from the network.
    process.env.NEXT_PUBLIC_COINBASE_ONRAMP_ENABLED = 'true';
    process.env.NEXT_PUBLIC_MOONPAY_ENABLED = 'true';
    process.env.NEXT_PUBLIC_TRANSAK_ENABLED = 'true';
  });

  afterEach(() => {
    for (const name of ENV_VARS) {
      if (saved[name] === undefined) delete process.env[name];
      else process.env[name] = saved[name];
    }
  });

  it('offers no provider on testnet with every flag on', () => {
    process.env.NEXT_PUBLIC_SUI_NETWORK = 'testnet';
    expect(isRampRefusedForNetwork()).toBe(true);
    expect(anyRampProviderEnabled()).toBe(false);
    expect(anyRampProviderEnabled(ALL_ON)).toBe(false);
    expect(orderedEnabledProviders('US', ALL_ON)).toEqual([]);
    expect(orderedEnabledProviders('CM', ALL_ON)).toEqual([]);
    expect(orderedEnabledProviders(null, ALL_ON)).toEqual([]);
  });

  it('refuses a network value the app would run as testnet (fail closed)', () => {
    process.env.NEXT_PUBLIC_SUI_NETWORK = 'Mainnet';
    expect(isRampRefusedForNetwork()).toBe(true);
    expect(anyRampProviderEnabled(ALL_ON)).toBe(false);
    expect(orderedEnabledProviders('US', ALL_ON)).toEqual([]);
  });

  it('leaves mainnet unchanged', () => {
    process.env.NEXT_PUBLIC_SUI_NETWORK = 'mainnet';
    expect(isRampRefusedForNetwork()).toBe(false);
    expect(anyRampProviderEnabled()).toBe(true);
    expect(orderedEnabledProviders('US', ALL_ON)).toEqual(['coinbase', 'moonpay', 'transak']);
    expect(orderedEnabledProviders('CM', ALL_ON)).toEqual(['transak', 'moonpay']);
  });

  it('an unset network refuses, as the app runs it as testnet', () => {
    expect(process.env.NEXT_PUBLIC_SUI_NETWORK).toBeUndefined();
    expect(isRampRefusedForNetwork()).toBe(true);
    expect(anyRampProviderEnabled()).toBe(false);
    expect(orderedEnabledProviders('US', ALL_ON)).toEqual([]);
  });
});
