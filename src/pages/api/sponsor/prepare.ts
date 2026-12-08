// /api/sponsor/prepare — server half of the sponsored-transaction protocol.
//
// Takes a gas-less transaction kind built in the user's browser, applies the
// sponsorship policy, and asks Enoki to attach a sponsor-funded gas coin. It
// returns bytes for the CLIENT to sign. It never signs anything itself, and
// after the Phase 1 key relocation it holds no key that could.
//
// The caller is resolved from the session cookie only. Nothing in the request
// body identifies the user — otherwise sponsorship could be billed to, and
// attributed to, someone else's quota by simply claiming their address.

import type { NextApiRequest, NextApiResponse } from 'next';
import { EnokiClient } from '@mysten/enoki';
import { Transaction } from '@mysten/sui/transactions';
import { fromBase64, normalizeSuiObjectId } from '@mysten/sui/utils';
import { getZkLoginSessionAccount } from '@/lib/zklogin-session-registry';
import {
  allowedMoveCallTargets,
  reservePendingSponsorship,
  purgeExpiredSponsorships,
} from '@/lib/gas-sponsorship';
import { isPostgresConfigured } from '@/lib/pg-pool';
import { resolveEscrowSponsorship } from '@/lib/gas-sponsorship-eligibility';
import { judgeSponsorableKind, type SponsorableKindVerdict } from '@/lib/sponsorable-kind';
import { getCurrentNetwork, getNetworkConfig } from '@/services/network-config';
import { embargoErrorBody, isEmbargoedLocation, isGeoBlockEnabled } from '@/lib/embargo';
import { sanctionsErrorBody, screenAddress, type ScreenResult } from '@/lib/sanctions';

interface PrepareBody {
  action?: string;
  kindBytes?: string;
  context?: {
    escrowId?: string;
    circleId?: string;
    coinType?: string;
    usesGasCoinForValue?: boolean;
  };
}

// The same body join-requests/create sends. It is not a match: the screen
// could not run, so the member is told to retry, not that they were refused.
const SCREENING_UNAVAILABLE_BODY = {
  success: false,
  code: 'SCREENING_UNAVAILABLE',
  error: 'SCREENING_UNAVAILABLE',
  message: 'We could not complete a required compliance check. Please try again shortly.',
} as const;

/**
 * True when the request's region is embargoed OR cannot be read.
 *
 * isEmbargoedLocation() answers false for a missing country, and embargo.ts
 * is shared with middleware, so the stricter reading lives here. A missing,
 * repeated or malformed country header is an unknown region, and an unknown
 * region is refused. Ukraine without a readable subdivision is refused too,
 * because only the subdivision tells Crimea, Sevastopol, Donetsk and Luhansk
 * apart from the rest of the country.
 */
function regionRefused(req: NextApiRequest): boolean {
  if (!isGeoBlockEnabled()) return false;
  const headers: NextApiRequest['headers'] = req.headers ?? {};
  const rawCountry = headers['x-vercel-ip-country'];
  if (typeof rawCountry !== 'string') return true;
  const country = rawCountry.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(country)) return true;
  let region: string | null = null;
  if (country === 'UA') {
    const rawRegion = headers['x-vercel-ip-country-region'];
    if (typeof rawRegion !== 'string') return true;
    region = rawRegion.trim().toUpperCase();
    if (!/^[A-Z0-9]{1,3}$/.test(region)) return true;
  }
  return isEmbargoedLocation(country, region);
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { action, kindBytes, context = {} } = (req.body ?? {}) as PrepareBody;
  if (!action || typeof kindBytes !== 'string' || !kindBytes) {
    return res.status(400).json({ error: 'action and kindBytes are required' });
  }

  const sessionId = req.cookies['session-id'];
  const account = sessionId ? await getZkLoginSessionAccount(sessionId) : null;
  if (!account) {
    return res.status(401).json({ error: 'No active session', requireRelogin: true });
  }

  // Declining is always a valid, non-fatal answer: the client pays its own gas.
  // Only genuine faults should surface as non-200. Logged because a silent
  // decline is indistinguishable from "sponsorship is off" from the outside —
  // which is how a deterministic deposit failure went unnoticed. Action and
  // reason only; no sub, no address.
  const decline = (reason: string) => {
    console.info('[sponsor/prepare] declined', { action, reason });
    return res.status(200).json({ sponsored: false, reason });
  };

  // A compliance refusal is not a decline. Like join-requests/create, it
  // answers non-200 so the member is told why. It is logged like a decline:
  // action and reason only, no sub, no address.
  const refuse = (status: 403 | 503, reason: string, body: Record<string, unknown>) => {
    console.warn('[sponsor/prepare] refused', { action, reason });
    return res.status(status).json(body);
  };

  try {
    const network = getCurrentNetwork();
    const networkConfig = getNetworkConfig(network);
    const apiKey = networkConfig.enoki?.apiKey;
    if (!apiKey) return decline('enoki_not_configured');

    // Metering is a precondition, not an afterthought. Without Postgres the
    // reservation below silently no-ops and execute then 409s forever, so
    // every attempt would burn an Enoki gas coin and still self-pay. Check
    // before spending the call rather than after.
    if (!isPostgresConfigured()) return decline('metering_unavailable');

    const allowedTargets = allowedMoveCallTargets(networkConfig.packageId);
    if (allowedTargets.length === 0) return decline('no_package_id');

    // Judged from the kind itself (sponsorable-kind.ts): the commands it
    // runs, the targets it calls, whether it touches the gas coin, and which
    // sponsorship rule its Move calls fall under (money back, or a Premium
    // benefit). The client's `action` label is only logged, never trusted.
    let verdict: SponsorableKindVerdict;
    try {
      verdict = judgeSponsorableKind(
        Transaction.fromKind(fromBase64(kindBytes)).getData(),
        allowedTargets,
      );
    } catch (err) {
      console.warn('[sponsor/prepare] unreadable kind:', err);
      return decline('kind_unreadable');
    }
    if (!verdict.sponsorable) {
      console.warn('[sponsor/prepare] rejected non-sponsorable kind:', verdict.detail);
      return decline(verdict.reason);
    }
    const kindObjectIds = verdict.objectIds;

    // Bind the circle being BILLED to the transaction being sponsored.
    //
    // The session cookie proves who the caller is, but the circle whose
    // admin's benefit gets consumed came from the request body and was never
    // checked against the transaction. Any caller could name a premium
    // circle's id and draw on that admin's sponsored gas for a transaction
    // touching a different circle. Requiring the id to appear among the
    // kind's object inputs closes that without needing to understand the
    // call's shape.
    const billedId = context.circleId ?? context.escrowId;
    if (!billedId) return decline('no_circle_id');
    if (!kindObjectIds.has(normalizeSuiObjectId(billedId))) {
      return decline('circle_not_in_transaction');
    }

    const decision = await resolveEscrowSponsorship({
      sub: account.sub,
      // Keep these distinct. Passing a Circle id as `escrowId` sent the
      // resolver looking for a `circle_id` field that only CycleEscrow has,
      // so every security deposit resolved `no_circle_id` and could never be
      // sponsored — the flag looked on and did nothing.
      escrowId: context.escrowId ?? '',
      circleId: context.circleId ?? null,
      coinType: context.coinType ?? '',
      packageId: networkConfig.packageId,
      network,
      usesGasCoinForValue: context.usesGasCoinForValue ?? false,
      sponsorshipClass: verdict.sponsorshipClass,
    });
    if (!decision.sponsor) return decline(decision.reason);

    // Compliance gate, the last check before the spend (NJA-2833). A
    // sponsor-funded gas coin is a server-side spend made for one wallet, so
    // the region and the session's wallet are screened here. That is after
    // every decline above (those spend nothing and keep their 200) and
    // before Enoki is asked for anything.
    if (regionRefused(req)) {
      const body = embargoErrorBody();
      return refuse(403, 'embargoed_region', {
        success: false,
        error: body.error,
        code: body.code,
        message: body.message,
      });
    }

    // Fail CLOSED, even though the sponsorable targets include claims,
    // refunds and recovery, which sanctions.ts says fail open. What is
    // withheld here is the sponsor's gas coin, not the member's transaction.
    // A member who holds SUI can still pay their own gas. One who holds none
    // waits for the screen to come back, so a claim is paused, not stranded.
    let screen: ScreenResult | undefined;
    try {
      screen = await screenAddress(account.userAddr, 'gas_sponsorship', { failClosed: true });
    } catch (err) {
      console.error('[sponsor/prepare] wallet screen could not run:', err);
      return refuse(503, 'screening_unavailable', SCREENING_UNAVAILABLE_BODY);
    }
    if (screen?.blocked !== false) {
      // Only a clean pass goes on. A hit, or a block with a missing or
      // unknown reason, is a 403. 'unavailable', or a verdict that cannot be
      // read as one, is a retryable 503 and never a pass.
      if (screen?.blocked === true && screen.reason !== 'unavailable') {
        return refuse(403, 'sanctions_blocked', sanctionsErrorBody());
      }
      return refuse(503, 'screening_unavailable', SCREENING_UNAVAILABLE_BODY);
    }

    const enoki = new EnokiClient({ apiKey });
    const sponsored = await enoki.createSponsoredTransaction({
      network,
      transactionKindBytes: kindBytes,
      sender: account.userAddr,
      allowedMoveCallTargets: allowedTargets,
      allowedAddresses: [account.userAddr],
    });

    // Hold a slot so an abandoned prepare cannot burn quota invisibly, and so
    // execute can attribute usage from server state rather than the request.
    // Attributed to the RESOLVED circle — the column is named circle_id and
    // previously received an escrow id on the contribute path.
    const reserved = await reservePendingSponsorship({
      digest: sponsored.digest,
      sub: account.sub,
      userAddress: account.userAddr,
      circleId: decision.circleId,
      action,
    });
    if (!reserved) {
      // One Enoki call is already spent here — the digest does not exist until
      // Enoki responds, so reserving first is not possible. Declining at least
      // stops the client signing against a slot nothing is holding, which
      // execute would reject with 409 anyway.
      return decline('reservation_failed');
    }
    void purgeExpiredSponsorships();

    return res.status(200).json({
      sponsored: true,
      bytes: sponsored.bytes,
      digest: sponsored.digest,
    });
  } catch (err) {
    // Never fatal to the user's action — they simply pay their own gas.
    console.error('[sponsor/prepare] sponsorship unavailable:', err);
    return decline('sponsor_error');
  }
}
