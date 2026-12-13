/**
 * Which Transak widget host the service picks, read directly from
 * transak-service.ts.
 *
 * The session route refuses every network but an explicit 'mainnet'
 * (isRampRefusedForNetwork), so the route no longer reaches the service's
 * testnet default. That default is pinned here instead: without
 * TRANSAK_ENVIRONMENT, an unset or testnet network gets the staging host and
 * mainnet gets production; TRANSAK_ENVIRONMENT wins when set.
 */
import { createTransakSession, transakWidgetBaseUrl } from '@/services/transak-service';

const STAGING = 'https://global-stg.transak.com';
const PRODUCTION = 'https://global.transak.com';

const ENV_KEYS = [
  'NEXT_PUBLIC_SUI_NETWORK',
  'TRANSAK_ENVIRONMENT',
  'NEXT_PUBLIC_TRANSAK_API_KEY',
] as const;

// Synthetic values only (public repository).
const MEMBER_WALLET =
  '0x1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcd';

describe('transak-service widget host', () => {
  const saved: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const key of ENV_KEYS) {
      saved[key] = process.env[key];
      delete process.env[key];
    }
    process.env.NEXT_PUBLIC_TRANSAK_API_KEY = 'pk_transak_test';
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
    for (const key of ENV_KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });

  it('uses the staging host when the network is unset', () => {
    expect(transakWidgetBaseUrl()).toBe(STAGING);
  });

  it('uses the staging host on testnet', () => {
    process.env.NEXT_PUBLIC_SUI_NETWORK = 'testnet';
    expect(transakWidgetBaseUrl()).toBe(STAGING);
  });

  it('uses the production host on mainnet', () => {
    process.env.NEXT_PUBLIC_SUI_NETWORK = 'mainnet';
    expect(transakWidgetBaseUrl()).toBe(PRODUCTION);
  });

  it('lets TRANSAK_ENVIRONMENT override the network either way', () => {
    process.env.NEXT_PUBLIC_SUI_NETWORK = 'mainnet';
    process.env.TRANSAK_ENVIRONMENT = 'STAGING';
    expect(transakWidgetBaseUrl()).toBe(STAGING);

    process.env.NEXT_PUBLIC_SUI_NETWORK = 'testnet';
    process.env.TRANSAK_ENVIRONMENT = 'PRODUCTION';
    expect(transakWidgetBaseUrl()).toBe(PRODUCTION);
  });

  it('falls back to the network default on an unrecognised TRANSAK_ENVIRONMENT', () => {
    process.env.TRANSAK_ENVIRONMENT = 'sandbox';
    expect(transakWidgetBaseUrl()).toBe(STAGING);
    expect(console.warn).toHaveBeenCalled();
  });

  it('builds the widget URL on the host it picks', () => {
    const testnetUrl = new URL(
      createTransakSession({ walletAddress: MEMBER_WALLET, preferredAssetIntent: 'USDC_ON_SUI' }).url,
    );
    expect(testnetUrl.origin).toBe(STAGING);

    process.env.NEXT_PUBLIC_SUI_NETWORK = 'mainnet';
    const mainnetUrl = new URL(
      createTransakSession({ walletAddress: MEMBER_WALLET, preferredAssetIntent: 'USDC_ON_SUI' }).url,
    );
    expect(mainnetUrl.origin).toBe(PRODUCTION);
  });
});
