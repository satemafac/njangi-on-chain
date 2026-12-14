/**
 * POST /api/onramp/moonpay/session
 *
 * Returns a signed MoonPay widget URL the client can launch in a popup or
 * iframe. We never expose MOONPAY_SECRET_KEY to the browser; the client
 * always asks the server to mint the URL.
 */

import type { NextApiRequest, NextApiResponse } from 'next';
import {
  createMoonPaySession,
  type CreateMoonPaySessionInput,
  type MoonPayAssetIntent,
  type MoonPayBaseCurrency,
} from '../../../../services/moonpay-service';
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
  preferredAssetIntent?: MoonPayAssetIntent;
  baseCurrency?: MoonPayBaseCurrency;
  baseCurrencyAmount?: number;
  email?: string;
  externalCustomerId?: string;
  redirectURL?: string;
  failureRedirectURL?: string;
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', ['POST']);
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const enabled = (process.env.NEXT_PUBLIC_MOONPAY_ENABLED || 'false').toLowerCase() === 'true';
  if (!enabled) {
    return res.status(503).json({
      provider: 'moonpay',
      error: 'MOONPAY_DISABLED',
      message: 'MoonPay onramp is not enabled in this environment.',
    });
  }

  // NJA-5392: no card ramp on a testnet deployment, flag or no flag. Refuse
  // before anything is minted, in the flag-off shape with a distinct code.
  if (isRampRefusedForNetwork()) {
    return res.status(503).json({
      provider: 'moonpay',
      error: 'RAMP_TESTNET',
      message: 'MoonPay onramp is not available on testnet.',
    });
  }

  const body = (req.body || {}) as RequestBody;
  // A non-string walletAddress is "missing" here: the wallet screen below
  // normalizes the string and must never be handed something else.
  if (
    typeof body.walletAddress !== 'string' ||
    !body.walletAddress.trim() ||
    !body.preferredAssetIntent
  ) {
    return res.status(400).json({
      provider: 'moonpay',
      error: 'INVALID_REQUEST',
      message: 'walletAddress and preferredAssetIntent are required.',
    });
  }

  // MoonPay lists no USDC on Sui, so only the SUI intent can mint a URL for a
  // currency MoonPay actually sells.
  if (body.preferredAssetIntent !== 'SUI') {
    return res.status(400).json({
      provider: 'moonpay',
      error: 'INVALID_REQUEST',
      message: 'preferredAssetIntent must be SUI: MoonPay does not offer USDC on Sui.',
    });
  }

  // Sanctions screen on the edge-detected IP country — and, for UA, the
  // region header, which is what makes the embargoed Ukrainian regions
  // matchable (embargo.ts). Refuse to mint ramp sessions for blocked
  // jurisdictions (coordinator-level block, ahead of the provider's own KYC).
  const ipCountry = (req.headers['x-vercel-ip-country'] as string | undefined)
    ?.trim()
    .toUpperCase();
  const ipRegion = (req.headers['x-vercel-ip-country-region'] as string | undefined)
    ?.trim()
    .toUpperCase();
  if (isSanctionedCountry(ipCountry, ipRegion)) {
    return res.status(403).json({
      provider: 'moonpay',
      error: 'BLOCKED_REGION',
      message: 'This service is not available in your region.',
    });
  }

  // Card purchases start only from a server-detected US location; a missing
  // location is refused (src/lib/ramp-location.ts).
  if (!cardRampLocation(req).allowed) {
    return res.status(403).json({
      provider: 'moonpay',
      error: 'UNSUPPORTED_REGION',
      message: 'This service is not available in your region.',
    });
  }

  // The purchase is only ever for the signed-in member's own wallet: the
  // body's walletAddress must be the session's address, and everything from
  // here on acts on the session's address. Before the wallet screen and the
  // drift lookup, so a signed-out caller reaches neither.
  const auth = await requireSignedInAddress(req, body.walletAddress);
  if (!auth.ok) {
    return res.status(auth.status).json({
      provider: 'moonpay',
      ...signedInFailureFields(auth),
    });
  }
  const walletAddress = auth.address;

  // Screen the DESTINATION WALLET, not just the country: a listed address
  // funding itself from a permitted jurisdiction is the case geo-blocking
  // misses. Fail CLOSED — a ramp session is a new commitment. Same
  // status/code/message as the Coinbase and Transak routes
  // (src/lib/ramp-wallet-screen.ts). Nothing is signed before this point.
  const walletScreen = await screenRampWallet(walletAddress);
  if (walletScreen.refused) {
    console.warn(`[moonpay/session] wallet screen refused (${walletScreen.reason})`);
    return res.status(walletScreen.status).json({
      provider: 'moonpay',
      error: walletScreen.error,
      message: walletScreen.message,
    });
  }

  // Address-drift gate: pause funding for either side of a drifted
  // identity (new address = commitment the buyer may not understand; old
  // address = unreachable). Fail-open on lookup errors — see
  // src/lib/zklogin-address-bindings.ts.
  const driftScreen = await getDriftStatusForAddress(walletAddress);
  if (driftScreen.drifted) {
    return res.status(409).json({
      provider: 'moonpay',
      ...addressDriftErrorBody(driftScreen.previousAddresses),
    });
  }

  try {
    const input: CreateMoonPaySessionInput = {
      walletAddress,
      preferredAssetIntent: body.preferredAssetIntent,
      baseCurrency: body.baseCurrency,
      baseCurrencyAmount: body.baseCurrencyAmount,
      email: body.email,
      externalCustomerId: body.externalCustomerId,
      redirectURL: body.redirectURL,
      failureRedirectURL: body.failureRedirectURL,
    };
    const session = createMoonPaySession(input);
    return res.status(200).json(session);
  } catch (error) {
    console.error('[moonpay/session] failed to mint URL', error);
    return res.status(500).json({
      provider: 'moonpay',
      error: 'MOONPAY_SESSION_FAILED',
      message: error instanceof Error ? error.message : 'Failed to create MoonPay session',
    });
  }
}
