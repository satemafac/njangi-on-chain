/**
 * POST /api/onramp/transak/session
 *
 * Returns a Transak hosted-widget URL the client can launch in a popup or
 * iframe. The URL embeds the public API key only; the partner secret stays
 * server-side and is used by the webhook handler to verify order events.
 */

import type { NextApiRequest, NextApiResponse } from 'next';
import {
  createTransakSession,
  isTransakEnabled,
  type CreateTransakSessionInput,
  type TransakAssetIntent,
} from '../../../../services/transak-service';
import { isSanctionedCountry } from '../../../../lib/ramp-geo';
import { screenRampWallet } from '@/lib/ramp-wallet-screen';
import { cardRampLocation } from '@/lib/ramp-location';
import { isRampRefusedForNetwork } from '@/config/feature-flags';
import { requireSignedInAddress, signedInFailureFields } from '@/lib/session-auth';
import {
  getDriftStatusForAddress,
  addressDriftErrorBody,
} from '@/lib/zklogin-address-bindings';

interface RequestBody {
  walletAddress?: string;
  preferredAssetIntent?: TransakAssetIntent;
  fiatCurrency?: string;
  fiatAmount?: number;
  countryCode?: string;
  email?: string;
  partnerOrderId?: string;
  redirectURL?: string;
}

const SUI_ADDRESS_PATTERN = /^0x[0-9a-fA-F]{1,64}$/;
const FIAT_CURRENCY_PATTERN = /^[A-Za-z]{3}$/;
const COUNTRY_CODE_PATTERN = /^[A-Za-z]{2}$/;

function invalidRequest(res: NextApiResponse, message: string) {
  return res.status(400).json({
    provider: 'transak',
    error: 'INVALID_REQUEST',
    message,
  });
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', ['POST']);
    return res.status(405).json({ error: 'Method not allowed' });
  }

  // isTransakEnabled() requires BOTH the public flag and TRANSAK_API_SECRET:
  // without the partner secret the webhook verifier rejects every order
  // event, so the provider must not be enable-able (fail closed).
  if (!isTransakEnabled()) {
    return res.status(503).json({
      provider: 'transak',
      error: 'TRANSAK_DISABLED',
      message: 'Transak onramp is not enabled in this environment.',
    });
  }

  // NJA-5392: no card ramp on a testnet deployment, flag or no flag. Refuse
  // before anything is minted, in the flag-off shape with a distinct code.
  if (isRampRefusedForNetwork()) {
    return res.status(503).json({
      provider: 'transak',
      error: 'RAMP_TESTNET',
      message: 'Transak onramp is not available on testnet.',
    });
  }

  const body = (req.body || {}) as RequestBody;
  if (!body.walletAddress || !body.preferredAssetIntent) {
    return invalidRequest(
      res,
      'walletAddress and preferredAssetIntent are required.',
    );
  }
  if (
    typeof body.walletAddress !== 'string' ||
    !SUI_ADDRESS_PATTERN.test(body.walletAddress.trim())
  ) {
    return invalidRequest(res, 'walletAddress must be a 0x-prefixed Sui address.');
  }
  if (body.preferredAssetIntent !== 'SUI' && body.preferredAssetIntent !== 'USDC_ON_SUI') {
    return invalidRequest(res, 'preferredAssetIntent must be SUI or USDC_ON_SUI.');
  }
  if (
    body.fiatAmount !== undefined &&
    (typeof body.fiatAmount !== 'number' ||
      !Number.isFinite(body.fiatAmount) ||
      body.fiatAmount <= 0)
  ) {
    return invalidRequest(res, 'fiatAmount must be a positive number.');
  }
  if (
    body.fiatCurrency !== undefined &&
    (typeof body.fiatCurrency !== 'string' ||
      !FIAT_CURRENCY_PATTERN.test(body.fiatCurrency.trim()))
  ) {
    return invalidRequest(res, 'fiatCurrency must be a 3-letter ISO code.');
  }
  if (
    body.countryCode !== undefined &&
    (typeof body.countryCode !== 'string' ||
      !COUNTRY_CODE_PATTERN.test(body.countryCode.trim()))
  ) {
    return invalidRequest(res, 'countryCode must be a 2-letter ISO code.');
  }
  // Sanctions screen (client-supplied country AND the edge-detected IP
  // country — with its region header, which is what makes the embargoed
  // Ukrainian regions matchable, embargo.ts): as the coordinator we refuse
  // to mint ramp sessions for blocked jurisdictions rather than deferring
  // entirely to the provider's own KYC.
  const ipCountry = (req.headers['x-vercel-ip-country'] as string | undefined)
    ?.trim()
    .toUpperCase();
  const ipRegion = (req.headers['x-vercel-ip-country-region'] as string | undefined)
    ?.trim()
    .toUpperCase();
  if (
    isSanctionedCountry(body.countryCode) ||
    isSanctionedCountry(ipCountry, ipRegion)
  ) {
    return res.status(403).json({
      error: 'This service is not available in your region.',
      code: 'BLOCKED_REGION',
    });
  }

  // Card purchases start only from a server-detected US location; a missing
  // location is refused (src/lib/ramp-location.ts). The body's countryCode
  // never counts.
  if (!cardRampLocation(req).allowed) {
    return res.status(403).json({
      error: 'This service is not available in your region.',
      code: 'UNSUPPORTED_REGION',
    });
  }

  // The purchase is only ever for the signed-in member's own wallet: the
  // body's walletAddress must be the session's address, and everything from
  // here on acts on the session's address. Before the wallet screen and the
  // drift lookup, so a signed-out caller reaches neither.
  const auth = await requireSignedInAddress(req, body.walletAddress.trim());
  if (!auth.ok) {
    return res.status(auth.status).json({
      provider: 'transak',
      ...signedInFailureFields(auth),
    });
  }
  const walletAddress = auth.address;

  // Screen the DESTINATION WALLET, not just the country: a listed address
  // funding itself from a permitted jurisdiction is the case geo-blocking
  // misses. Fail CLOSED — a ramp session is a new commitment. Same
  // status/code/message as the Coinbase and MoonPay routes
  // (src/lib/ramp-wallet-screen.ts). Nothing is signed before this point.
  const walletScreen = await screenRampWallet(walletAddress);
  if (walletScreen.refused) {
    console.warn(`[transak/session] wallet screen refused (${walletScreen.reason})`);
    return res.status(walletScreen.status).json({
      provider: 'transak',
      error: walletScreen.error,
      message: walletScreen.message,
    });
  }

  // Address-drift gate — same rationale and failure mode as the MoonPay
  // and Coinbase session routes.
  const driftScreen = await getDriftStatusForAddress(walletAddress);
  if (driftScreen.drifted) {
    return res.status(409).json({
      provider: 'transak',
      ...addressDriftErrorBody(driftScreen.previousAddresses),
    });
  }
  if (body.redirectURL !== undefined) {
    // The redirect lands the buyer back in the app after checkout; never
    // mint partner URLs that bounce through an attacker-chosen origin.
    let redirect: URL | null = null;
    try {
      redirect = new URL(String(body.redirectURL));
    } catch {
      redirect = null;
    }
    const isLocalhost =
      redirect !== null &&
      (redirect.hostname === 'localhost' || redirect.hostname === '127.0.0.1');
    if (
      !redirect ||
      (redirect.protocol !== 'https:' &&
        !(redirect.protocol === 'http:' && isLocalhost))
    ) {
      return invalidRequest(
        res,
        'redirectURL must be an https URL (http allowed for localhost only).',
      );
    }
  }

  try {
    const input: CreateTransakSessionInput = {
      walletAddress,
      preferredAssetIntent: body.preferredAssetIntent,
      fiatCurrency: body.fiatCurrency?.trim().toUpperCase(),
      fiatAmount: body.fiatAmount,
      countryCode: body.countryCode?.trim().toUpperCase(),
      email: body.email,
      partnerOrderId: body.partnerOrderId,
      redirectURL: body.redirectURL,
    };
    const session = createTransakSession(input);
    return res.status(200).json(session);
  } catch (error) {
    console.error('[transak/session] failed to mint URL', error);
    return res.status(500).json({
      provider: 'transak',
      error: 'TRANSAK_SESSION_FAILED',
      message: error instanceof Error ? error.message : 'Failed to create Transak session',
    });
  }
}
